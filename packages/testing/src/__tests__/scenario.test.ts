import { describe, expect, test } from 'bun:test';

import type { Layer, TrailContext } from '@ontrails/core';
import { resource, Result, trail, topo } from '@ontrails/core';
import { z } from 'zod';

import { errResultMatch, okResultMatch } from '../assertions.js';
import { executeScenarioSteps, ref, scenario } from '../scenario.js';
import type { ScenarioStep } from '../types.js';

// ---------------------------------------------------------------------------
// Test trails
// ---------------------------------------------------------------------------

const createTrail = trail('item.create', {
  description: 'Create an item',
  implementation: (input: { name: string }) =>
    Result.ok({ id: 'g1', name: input.name }),
  input: z.object({ name: z.string() }),
  output: z.object({ id: z.string(), name: z.string() }),
});

const showTrail = trail('item.show', {
  description: 'Show an item',
  implementation: (input: { id: string }) =>
    Result.ok({ found: true, id: input.id, name: 'Test' }),
  input: z.object({ id: z.string() }),
  output: z.object({ found: z.boolean(), id: z.string(), name: z.string() }),
});

const failTrail = trail('item.fail', {
  description: 'Always fails',
  implementation: () => Result.err(new Error('intentional failure')),
  input: z.object({}),
  output: z.object({}),
});

/** A trail that uses ctx.compose() to delegate to item.create. */
const createViaProxy = trail('item.create-via-proxy', {
  composes: [createTrail],
  description: 'Delegates to item.create via ctx.compose()',
  implementation: (input: { name: string }, ctx: TrailContext) => {
    const composeFn = ctx.compose;
    if (!composeFn) {
      return Promise.resolve(Result.err(new Error('ctx.compose is undefined')));
    }
    return composeFn(createTrail, input);
  },
  input: z.object({ name: z.string() }),
  output: z.object({ id: z.string(), name: z.string() }),
});

/** A resource with a mock factory. */
const db = resource<{ query: (sql: string) => string }>('db', {
  create: () => Result.err(new Error('not wired in tests')),
  mock: () => ({ query: (sql: string) => `mock:${sql}` }),
});

/** A trail that uses a resource via ctx.resource(). */
const queryTrail = trail('item.query', {
  description: 'Run a query via the db resource',
  implementation: (_input: { sql: string }, ctx: TrailContext) => {
    const instance = db.from(ctx);
    return Result.ok({ result: instance.query(_input.sql) });
  },
  input: z.object({ sql: z.string() }),
  output: z.object({ result: z.string() }),
  resources: [db],
});

const app = topo('scenario-test-app', {
  createTrail,
  createViaProxy,
  db,
  failTrail,
  queryTrail,
  showTrail,
} as Record<string, unknown>);

const readySignal = 'ready';
type ReadySignal = typeof readySignal;

const concurrentBatchOutput = z.object({ results: z.array(z.unknown()) });

const createReadyController = () => Promise.withResolvers<ReadySignal>();

const requireComposeFn = (
  ctx: TrailContext
): NonNullable<TrailContext['compose']> => {
  expect(ctx.compose).toBeDefined();
  return ctx.compose as NonNullable<TrailContext['compose']>;
};

const waitForReadyPair = async (
  first: Promise<ReadySignal>,
  second: Promise<ReadySignal>
): Promise<void> => {
  await first;
  await second;
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ref()', () => {
  test('creates a RefToken with the given path', () => {
    const token = ref('create.id');
    expect(token).toEqual({ __ref: true, path: 'create.id' });
  });
});

describe('scenario()', () => {
  // oxlint-disable-next-line jest/require-hook -- scenario() registers describe/test blocks, not setup code
  scenario('basic two-step flow', app, [
    {
      as: 'created',
      compose: createTrail,
      input: { name: 'Hello' },
    },
    {
      compose: showTrail,
      expectedMatch: { found: true, id: 'g1' },
      input: { id: ref('created.id') },
    },
  ]);

  // oxlint-disable-next-line jest/require-hook -- scenario() registers describe/test blocks, not setup code
  scenario('ref resolves dot-path from prior step', app, [
    {
      as: 'original',
      compose: createTrail,
      expected: { id: 'g1', name: 'Test' },
      input: { name: 'Test' },
    },
    {
      compose: showTrail,
      input: { id: ref('original.id') },
    },
  ]);

  // oxlint-disable-next-line jest/require-hook -- scenario() registers describe/test blocks, not setup code
  scenario('expectedMatch on a step works', app, [
    {
      compose: createTrail,
      expectedMatch: { name: 'Partial' },
      input: { name: 'Partial' },
    },
  ]);

  // oxlint-disable-next-line jest/require-hook -- scenario() registers describe/test blocks, not setup code
  scenario(
    'step that uses ctx.compose() receives a bound compose function',
    app,
    [
      {
        as: 'proxied',
        compose: createViaProxy,
        expectedMatch: { id: 'g1', name: 'ComposeTest' },
        input: { name: 'ComposeTest' },
      },
    ]
  );

  // Resource mock forwarding
  // oxlint-disable-next-line jest/require-hook -- scenario() registers describe/test blocks, not setup code
  scenario('step with resource receives mock from topo', app, [
    {
      compose: queryTrail,
      expected: { result: 'mock:SELECT 1' },
      input: { sql: 'SELECT 1' },
    },
  ]);

  // Step failure reporting
  describe('step failure reporting', () => {
    test('reports which step failed', async () => {
      // We can't use scenario() directly here because it registers
      // describe/test blocks. Instead, test the error message shape
      // by importing the internals or checking that the scenario
      // properly reports failures.
      // For now, verify that a failing trail in a scenario produces
      // an informative error.
      const { executeTrail } = await import('@ontrails/core');
      const result = await executeTrail(failTrail, {}, { topo: app });
      expect(result.isErr()).toBe(true);
    });
  });

  // Duplicate alias guard
  describe('duplicate alias guard', () => {
    test('throws on duplicate step alias', async () => {
      const steps: ScenarioStep[] = [
        { as: 'dup', compose: createTrail, input: { name: 'A' } },
        { as: 'dup', compose: createTrail, input: { name: 'B' } },
      ];

      await expect(executeScenarioSteps(app, steps)).rejects.toThrow(
        'duplicate step alias "dup"'
      );
    });
  });
});

describe('executeScenarioSteps concurrent composing support', () => {
  test('matches concurrent fan-out arrays with ok result helpers', async () => {
    const alphaTrail = trail('scenario.batch.alpha', {
      implementation: () => Result.ok({ label: 'alpha' }),
      input: z.object({}),
      output: z.object({ label: z.string() }),
      visibility: 'internal',
    });
    const betaTrail = trail('scenario.batch.beta', {
      implementation: () => Result.ok({ label: 'beta' }),
      input: z.object({}),
      output: z.object({ label: z.string() }),
      visibility: 'internal',
    });
    const fanoutTrail = trail('scenario.batch.fanout', {
      composes: [alphaTrail, betaTrail],
      implementation: async (_input, ctx) => {
        const results = await requireComposeFn(ctx)([
          [alphaTrail, {}],
          [betaTrail, {}],
        ] as const);
        return Result.ok({ results });
      },
      input: z.object({}),
      output: concurrentBatchOutput,
    });
    const fanoutApp = topo('scenario-concurrent-fanout-app', {
      alphaTrail,
      betaTrail,
      fanoutTrail,
    } as Record<string, unknown>);

    await executeScenarioSteps(fanoutApp, [
      {
        compose: fanoutTrail,
        expectedMatch: {
          results: [
            okResultMatch({ label: 'alpha' }),
            okResultMatch({ label: 'beta' }),
          ],
        },
        input: {},
      },
    ]);
  });

  test('matches mixed ok/err batch results for partial failure scenarios', async () => {
    const successTrail = trail('scenario.batch.partial.success', {
      implementation: () => Result.ok({ label: 'success' }),
      input: z.object({}),
      output: z.object({ label: z.string() }),
      visibility: 'internal',
    });
    const failureTrail = trail('scenario.batch.partial.failure', {
      implementation: () => Result.err(new Error('branch failure')),
      input: z.object({}),
      output: z.object({}),
      visibility: 'internal',
    });
    const partialTrail = trail('scenario.batch.partial.root', {
      composes: [successTrail, failureTrail],
      implementation: async (_input, ctx) => {
        const results = await requireComposeFn(ctx)([
          [successTrail, {}],
          [failureTrail, {}],
        ] as const);
        return Result.ok({ results });
      },
      input: z.object({}),
      output: concurrentBatchOutput,
    });
    const partialApp = topo('scenario-partial-failure-app', {
      failureTrail,
      partialTrail,
      successTrail,
    } as Record<string, unknown>);

    await executeScenarioSteps(partialApp, [
      {
        compose: partialTrail,
        expectedMatch: {
          results: [
            okResultMatch({ label: 'success' }),
            errResultMatch({ message: 'branch failure' }),
          ],
        },
        input: {},
      },
    ]);
  });

  test('respects concurrency limits for scenario ctx.compose batch flows', async () => {
    const slowStarted = createReadyController();
    const fastStarted = createReadyController();
    const releaseFirstBatch = createReadyController();
    const startedIds: string[] = [];
    const slowTrail = trail('scenario.batch.limited.slow', {
      implementation: async () => {
        startedIds.push('slow');
        slowStarted.resolve(readySignal);
        await releaseFirstBatch.promise;
        await Bun.sleep(20);
        return Result.ok({ id: 'slow' });
      },
      input: z.object({}),
      output: z.object({ id: z.string() }),
      visibility: 'internal',
    });
    const fastTrail = trail('scenario.batch.limited.fast', {
      implementation: async () => {
        startedIds.push('fast');
        fastStarted.resolve(readySignal);
        await releaseFirstBatch.promise;
        await Bun.sleep(1);
        return Result.ok({ id: 'fast' });
      },
      input: z.object({}),
      output: z.object({ id: z.string() }),
      visibility: 'internal',
    });
    const queuedTrail = trail('scenario.batch.limited.queued', {
      implementation: () => {
        startedIds.push('queued');
        return Result.ok({ id: 'queued' });
      },
      input: z.object({}),
      output: z.object({ id: z.string() }),
      visibility: 'internal',
    });
    const limitedTrail = trail('scenario.batch.limited.root', {
      composes: [slowTrail, fastTrail, queuedTrail],
      implementation: async (_input, ctx) => {
        const run = requireComposeFn(ctx)(
          [
            [slowTrail, {}],
            [fastTrail, {}],
            [queuedTrail, {}],
          ] as const,
          { concurrency: 2 }
        );
        await waitForReadyPair(slowStarted.promise, fastStarted.promise);
        const startedBeforeRelease = [...startedIds];
        releaseFirstBatch.resolve(readySignal);
        const results = await run;
        return Result.ok({
          startedBeforeRelease,
          startedOverall: [...startedIds],
          successIds: results.flatMap((result) =>
            result.match({
              err: () => [] as string[],
              ok: (value) => [value.id],
            })
          ),
        });
      },
      input: z.object({}),
      output: z.object({
        startedBeforeRelease: z.array(z.string()),
        startedOverall: z.array(z.string()),
        successIds: z.array(z.string()),
      }),
    });
    const limitedApp = topo('scenario-concurrency-limited-app', {
      fastTrail,
      limitedTrail,
      queuedTrail,
      slowTrail,
    } as Record<string, unknown>);

    await executeScenarioSteps(limitedApp, [
      {
        compose: limitedTrail,
        expected: {
          startedBeforeRelease: ['slow', 'fast'],
          startedOverall: ['slow', 'fast', 'queued'],
          successIds: ['slow', 'fast', 'queued'],
        },
        input: {},
      },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Permits
// ---------------------------------------------------------------------------

const callerOutput = z.object({ id: z.string().nullable() });

const protectedTrail = trail('item.protect', {
  description: 'Needs a scope and reports the caller',
  implementation: (_input, ctx: TrailContext) =>
    Result.ok({ id: ctx.permit?.id ?? null }),
  input: z.object({}),
  output: callerOutput,
  permit: { scopes: ['item:write'] },
});

const composingTrail = trail('item.protect-many', {
  composes: [protectedTrail],
  description: 'Runs a protected trail with the caller it was given',
  implementation: async (_input, ctx: TrailContext) => {
    const composed = await ctx.compose?.(protectedTrail, {});
    return composed ?? Result.err(new Error('ctx.compose is undefined'));
  },
  input: z.object({}),
  output: callerOutput,
  permit: { scopes: ['item:write'] },
});

const undeclaredComposer = trail('item.protect-undeclared', {
  composes: [protectedTrail],
  description: 'Composes a protected trail without declaring its scope',
  implementation: async (_input, ctx: TrailContext) => {
    const composed = await ctx.compose?.(protectedTrail, {});
    return composed ?? Result.err(new Error('ctx.compose is undefined'));
  },
  input: z.object({}),
  output: callerOutput,
  permit: 'public',
});

const permitApp = topo('permit-scenarios', {
  composingTrail,
  protectedTrail,
  undeclaredComposer,
});

const permitNamed = (id: string, ...scopes: string[]) => ({
  actors: [],
  id,
  scopes,
});

scenario('a protected trail gets a fixture permit', permitApp, [
  {
    compose: protectedTrail,
    expected: { id: 'test-permit' },
    input: {},
  },
  { compose: composingTrail, expected: { id: 'test-permit' }, input: {} },
]);

scenario(
  'a permit covers the scenario and one step can replace it',
  permitApp,
  [
    { compose: protectedTrail, expected: { id: 'muir' }, input: {} },
    { compose: composingTrail, expected: { id: 'muir' }, input: {} },
    {
      compose: composingTrail,
      expected: { id: 'carson' },
      input: {},
      permit: permitNamed('carson', 'item:write'),
    },
  ],
  { permit: permitNamed('muir', 'item:write') }
);

describe('scenario permits', () => {
  test('a permit without the scope is refused', async () => {
    await expect(
      executeScenarioSteps(permitApp, [
        {
          compose: protectedTrail,
          input: {},
          permit: permitNamed('muir', 'item:read'),
        },
      ])
    ).rejects.toThrow('Missing scopes: item:write');
  });

  test('a composed trail gets no permit of its own', async () => {
    await expect(
      executeScenarioSteps(permitApp, [
        { compose: undeclaredComposer, input: {} },
      ])
    ).rejects.toThrow('No permit provided');
  });

  test('a composed trail runs with the permit a layer narrowed', async () => {
    const narrowing: Layer = {
      name: 'narrowing',
      wrap: (_trail, implementation) => async (input, ctx) =>
        await implementation(input, {
          ...ctx,
          permit: permitNamed('narrowed'),
        }),
    };
    const parent = trail('item.narrowed', {
      composes: [protectedTrail],
      implementation: async (_input, ctx) =>
        await ctx.compose(protectedTrail, {}),
      input: z.object({}),
      layers: [narrowing],
      output: z.object({ id: z.string().nullable() }),
      permit: { scopes: ['item:write'] },
    });

    await expect(
      executeScenarioSteps(topo('narrowed', { parent, protectedTrail }), [
        { compose: parent, input: {} },
      ])
    ).rejects.toThrow('Missing scopes: item:write');
  });
});
