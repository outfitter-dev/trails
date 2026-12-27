import {
  NotFoundError,
  Result,
  schedule,
  topo,
  trail,
  ValidationError,
} from '@ontrails/core';
import type { Overlay } from '@ontrails/core';
import { kv } from '@ontrails/kv';
import { describe, expect, test } from 'bun:test';
import { z } from 'zod';

import {
  checkDeployTriggers,
  deployOverlay,
  resolveDeployProvider,
} from '../index.js';
import type { DeployFinding, DeployProviderOverlay } from '../index.js';

const app = topo('provider-app', { flags: kv('flags') });

const createProviderOverlay = (id: string): DeployProviderOverlay => ({
  deployProvider: {
    checkFacts: () => Result.ok([]),
    engine: {
      bin: 'ship',
      build: () => ['build'],
      deploy: () => ['deploy'],
      installSpec: 'ship@1',
      outputDirectory: 'dist',
      outputFile: 'dist/output.json',
      signIn: ['login'],
    },
    id,
    verifyOutput: () => Promise.resolve(Result.ok({ status: 'absent' })),
  },
  derive: () => ({ region: id }),
  namespace: `deploy.${id}`,
  schema: z.object({ region: z.string() }),
});
const acme = createProviderOverlay('acme');
const other = createProviderOverlay('other');

const errorFrom = (overlays: readonly Overlay[], id?: string): Error => {
  const resolved = resolveDeployProvider(app, overlays, id);
  if (resolved.isOk()) {
    throw new Error('Expected no provider');
  }
  return resolved.error;
};

describe('resolveDeployProvider', () => {
  test('uses the only provider, with both sets of facts', () => {
    const resolved = resolveDeployProvider(app, [deployOverlay, acme]).unwrap();

    expect(resolved.provider.id).toBe('acme');
    expect(resolved.facts.resources).toEqual([
      { resourceId: 'flags', role: 'kv' },
    ]);
    expect(resolved.providerFacts).toEqual({ region: 'acme' });
  });

  test('asks for a name when there are several, and lists them', () => {
    const overlays = [deployOverlay, acme, other];

    expect(errorFrom(overlays)).toBeInstanceOf(ValidationError);
    expect(errorFrom(overlays).message).toContain('acme, other');
    expect(
      resolveDeployProvider(app, overlays, 'other').unwrap().provider.id
    ).toBe('other');
  });

  test('lists what is available when the name does not match', () => {
    const error = errorFrom([deployOverlay, acme], 'fly');

    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).toContain('Available: acme.');
    expect(errorFrom([deployOverlay])).toBeInstanceOf(NotFoundError);
  });

  test('ignores a provider whose name does not match its namespace', () => {
    expect(
      errorFrom([deployOverlay, { ...acme, namespace: 'deploy.other' }])
    ).toBeInstanceOf(NotFoundError);
  });

  test('reports missing deploy facts and facts that cannot be derived', () => {
    const broken = {
      ...acme,
      derive: () => {
        throw new Error('no region');
      },
    };

    expect(errorFrom([acme]).message).toContain('createDeployOverlay');
    expect(errorFrom([deployOverlay, broken]).message).toContain('no region');
  });
});

describe('checkDeployTriggers', () => {
  const nightly = trail('nightly', {
    implementation: () => Result.ok({}),
    input: z.object({}),
    on: [schedule('schedule.nightly', { cron: '0 3 * * *' })],
    output: z.object({}),
  });
  const scheduled = topo('trigger-app', { nightly });
  const finding = (family: DeployFinding['fact']['family']): DeployFinding => ({
    code: 'refused',
    fact: { family, id: 'nightly' },
    message: 'No.',
    severity: 'error',
  });
  const refusing = (id: string): DeployProviderOverlay => {
    const overlay = createProviderOverlay(id);
    return {
      ...overlay,
      deployProvider: {
        ...overlay.deployProvider,
        checkFacts: ({ facts }) =>
          Result.ok(
            facts.triggers.schedules.length === 0
              ? []
              : [finding('trigger'), finding('host')]
          ),
      },
    };
  };

  test('asks each provider, and keeps only what it says about triggers', () => {
    // No neutral deploy overlay: the topo alone says which triggers exist.
    expect(
      checkDeployTriggers(scheduled, [
        acme,
        refusing('one'),
        refusing('two'),
      ]).unwrap()
    ).toEqual([
      { finding: finding('trigger'), provider: 'one' },
      { finding: finding('trigger'), provider: 'two' },
    ]);
    expect(checkDeployTriggers(app, [refusing('one')]).unwrap()).toEqual([]);
  });

  test('fails when a provider cannot check its facts', () => {
    const broken = createProviderOverlay('broken');
    const checked = checkDeployTriggers(scheduled, [
      {
        ...broken,
        derive: () => {
          throw new Error('no facts');
        },
      },
    ]);

    expect(checked.isErr() && checked.error.message).toContain('no facts');
  });
});
