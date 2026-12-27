import { describe, expect, test } from 'bun:test';

import { composesDeclarations } from '../rules/composes-declarations.js';
import { deadInternalTrail } from '../rules/dead-internal-trail.js';
import { firesDeclarations } from '../rules/fires-declarations.js';
import { implementationReturnsResult } from '../rules/implementation-returns-result.js';
import { intentPropagation } from '../rules/intent-propagation.js';
import { noThrowInDetourRecover } from '../rules/no-throw-in-detour-recover.js';
import { noThrowInImplementation } from '../rules/no-throw-in-implementation.js';
import { resourceDeclarations } from '../rules/resource-declarations.js';
import type { WardenRule } from '../rules/types.js';

const HEADER = `
import { Result, resource, signal, trail } from '@ontrails/core';
const db = resource('db.main', { create: () => Result.ok({}) });
const created = signal('invite.sent', { payload: z.object({}) });
const audit = trail('audit.record', {
  implementation: () => Result.ok({}),
  visibility: 'internal',
});
const purge = trail('audit.purge', {
  implementation: () => Result.ok({}),
  intent: 'destroy',
});
`;

const versioned = (fork: string, trailFields = ''): string => `${HEADER}
const invite = trail('invite.create', {
  implementation: () => Result.ok({}),
  ${trailFields}
  version: 2,
  versions: {
    1: {
      ${fork}
    },
  },
});
`;

const check = (rule: WardenRule, source: string) =>
  rule
    .check(source, 'src/invite.ts')
    .filter(({ message }) => message.includes('invite.create'));

describe('Warden on a fork version', () => {
  test('reports a compose that the fork does not declare', () => {
    const body = `implementation: (input, ctx) => ctx.compose('audit.record', input),`;
    const found = check(composesDeclarations, versioned(body));
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain('Trail "invite.create@1"');
    expect(found[0]?.line).toBe(
      versioned(body).slice(0, versioned(body).indexOf('1: {')).split('\n')
        .length
    );
    expect(
      check(
        composesDeclarations,
        versioned(`composes: ['audit.record'], ${body}`)
      )
    ).toEqual([]);
  });

  test("does not count the trail's composes for the fork", () => {
    const found = check(
      composesDeclarations,
      versioned(
        `implementation: (input, ctx) => ctx.compose('audit.record', input),`,
        `composes: ['audit.record'],`
      )
    );
    expect(found.map(({ message }) => message)).toEqual([
      expect.stringContaining('"invite.create"'),
      expect.stringContaining('"invite.create@1"'),
    ]);
  });

  test('reports a resource that the fork does not declare', () => {
    const body = `implementation: (input, ctx) => Result.ok(db.from(ctx)),`;
    const found = check(resourceDeclarations, versioned(body));
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain('invite.create@1');
    expect(
      check(resourceDeclarations, versioned(`resources: [db], ${body}`))
    ).toEqual([]);
  });

  test('accepts a call that pins the version of a declared trail', () => {
    const body = `implementation: (input, ctx) => ctx.compose('audit.record@1', input),`;
    expect(
      check(
        composesDeclarations,
        versioned(`composes: ['audit.record'], ${body}`)
      )
    ).toEqual([]);
    expect(check(composesDeclarations, versioned(body))).toHaveLength(1);
  });

  test("leaves a resource that the trail's layers may use alone", () => {
    const fork = `resources: [db], implementation: () => Result.ok({}),`;
    expect(check(resourceDeclarations, versioned(fork))).toHaveLength(1);
    expect(
      check(resourceDeclarations, versioned(fork, 'layers: [rateLimit],'))
    ).toEqual([]);
  });

  test('reads an entry written with forkVersion()', () => {
    const source = `${HEADER}
const invite = trail('invite.create', {
  implementation: () => Result.ok({}),
  version: 2,
  versions: {
    1: forkVersion({ implementation: () => { throw new Error('no'); } }),
  },
});
`;
    expect(noThrowInImplementation.check(source, 'src/invite.ts')).toHaveLength(
      1
    );
  });

  test("checks signals against the trail's fires, which the fork inherits", () => {
    const body = `implementation: async (input, ctx) => {
      await ctx.fire(created, {});
      return Result.ok({});
    },`;
    const undeclared = check(firesDeclarations, versioned(body));
    expect(undeclared).toHaveLength(1);
    expect(undeclared[0]?.message).toContain('invite.create@1');
    expect(
      check(firesDeclarations, versioned(body, 'fires: [created],'))
    ).toEqual([]);
  });

  test("applies the trail's read intent to what the fork composes", () => {
    const fork = `composes: ['audit.purge'],
      implementation: (input, ctx) => ctx.compose('audit.purge', input),`;
    const found = check(intentPropagation, versioned(fork, `intent: 'read',`));
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain('invite.create@1');
    expect(check(intentPropagation, versioned(fork))).toEqual([]);
  });

  test('reports a raw return value and a throw', () => {
    const raw = versioned('implementation: () => ({ id: 1 }),');
    expect(check(implementationReturnsResult, raw)[0]?.message).toContain(
      'invite.create@1'
    );
    const throws = versioned(
      `implementation: () => { throw new Error('no'); },`
    );
    expect(noThrowInImplementation.check(throws, 'src/invite.ts')).toHaveLength(
      1
    );
  });

  test('reports a throw in a detour of the fork', () => {
    const found = check(
      noThrowInDetourRecover,
      versioned(`implementation: () => Result.ok({}),
      detours: [{ on: ConflictError, recover: () => { throw new Error('no'); } }],`)
    );
    expect(found).toHaveLength(1);
  });

  test('ignores an archived version, which cannot run', () => {
    const fork = `status: { state: 'archived' },
      implementation: (input, ctx) => ctx.compose('audit.record', input),`;
    expect(check(composesDeclarations, versioned(fork))).toEqual([]);
  });

  test('an internal trail that only a fork composes is not dead', () => {
    const fork = `composes: ['audit.record'],
      implementation: (input, ctx) => ctx.compose('audit.record', input),`;
    expect(deadInternalTrail.check(versioned(fork), 'src/invite.ts')).toEqual(
      []
    );
  });
});
