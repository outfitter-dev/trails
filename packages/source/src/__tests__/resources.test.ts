import { describe, expect, test } from 'bun:test';

import {
  extractResourceDefinition,
  findResourceDefinitions,
  parse,
} from '@ontrails/source';

describe('resource definition extraction', () => {
  test('extracts bare and namespaced resource() calls with declared dependencies', () => {
    const ast = parse(
      'resources.ts',
      `
      import * as core from '@ontrails/core';
      import { externalStore } from './external.js';

      export const db = core.resource('db', {
        create: () => ({}),
      });

      export const identityStore = resource('identity-store', {
        resources: { db },
        create: ({ resources }) => resources.db,
      });

      export const inboxStore = resource('inbox-store', {
        resources: {
          identity: identityStore,
          external: externalStore,
          inline: resource('inline-cache', { create: () => ({}) }),
        },
        create: ({ resources }) => resources,
      });
      `
    );
    expect(ast).not.toBeNull();
    if (!ast) {
      return;
    }

    const definitions = findResourceDefinitions(ast);
    expect(definitions.map((item) => item.id)).toEqual([
      'db',
      'identity-store',
      'inbox-store',
      'inline-cache',
    ]);

    const identity = definitions.find((item) => item.id === 'identity-store');
    expect(identity?.bindingName).toBe('identityStore');
    expect(identity?.resources).toEqual([
      expect.objectContaining({
        bindingName: 'db',
        id: 'db',
        key: 'db',
      }),
    ]);

    const inbox = definitions.find((item) => item.id === 'inbox-store');
    expect(inbox?.bindingName).toBe('inboxStore');
    expect(inbox?.resources).toEqual([
      expect.objectContaining({
        bindingName: 'identityStore',
        id: 'identity-store',
        key: 'identity',
      }),
      expect.objectContaining({
        bindingName: 'externalStore',
        key: 'external',
      }),
      expect.objectContaining({
        id: 'inline-cache',
        key: 'inline',
      }),
    ]);
    expect(inbox?.resources[1]?.id).toBeUndefined();
  });

  test('ignores unrelated namespaced resource() calls and shadowed framework bindings', () => {
    const ast = parse(
      'shadowed.ts',
      `
      import * as core from '@ontrails/core';
      import * as other from 'other-pkg';

      const ignored = other.resource('not-trails', { create: () => ({}) });

      function scoped(core: { resource: (id: string, spec: object) => unknown }) {
        return core.resource('shadowed', { create: () => ({}) });
      }

      export const real = core.resource('real-store', { create: () => ({}) });
      `
    );
    expect(ast).not.toBeNull();
    if (!ast) {
      return;
    }

    const definitions = findResourceDefinitions(ast);
    expect(definitions.map((item) => item.id)).toEqual(['real-store']);
    const [real] = definitions;
    expect(real).toBeDefined();
    if (real !== undefined) {
      expect(extractResourceDefinition(real.call)).toBeNull();
    }
  });

  test('resolves dependency bindings via lexical scope and skips computed keys', () => {
    const ast = parse(
      'lexical.ts',
      `
      const dynamicKey = 'dyn';
      const db = resource('db.main', { create: () => ({}) });

      export const inbox = resource('inbox.store', {
        resources: { db, [dynamicKey]: db },
        create: ({ resources }) => resources.db,
      });

      function makeParamShadow(db: unknown) {
        return resource('param.consumer', {
          resources: { db },
          create: ({ resources }) => resources.db,
        });
      }

      function makeInnerShadow() {
        const db = resource('db.preview', { create: () => ({}) });
        return resource('inner.consumer', {
          resources: { db },
          create: ({ resources }) => resources.db,
        });
      }
      `
    );
    expect(ast).not.toBeNull();
    if (!ast) {
      return;
    }

    const definitions = findResourceDefinitions(ast);
    const inbox = definitions.find((item) => item.id === 'inbox.store');
    const paramConsumer = definitions.find(
      (item) => item.id === 'param.consumer'
    );
    const innerConsumer = definitions.find(
      (item) => item.id === 'inner.consumer'
    );

    // Computed key [dynamicKey] is skipped; module-level db resolves to db.main despite later inner db.preview.
    expect(inbox?.resources).toHaveLength(1);
    expect(inbox?.resources[0]).toEqual(
      expect.objectContaining({
        bindingName: 'db',
        id: 'db.main',
        key: 'db',
      })
    );

    // Parameter shadows module-level db, so id stays undefined.
    expect(paramConsumer?.resources).toHaveLength(1);
    expect(paramConsumer?.resources[0]?.bindingName).toBe('db');
    expect(paramConsumer?.resources[0]?.id).toBeUndefined();

    // Inner scope resolves its own db.preview binding.
    expect(innerConsumer?.resources).toHaveLength(1);
    expect(innerConsumer?.resources[0]).toEqual(
      expect.objectContaining({
        bindingName: 'db',
        id: 'db.preview',
        key: 'db',
      })
    );
  });
});
