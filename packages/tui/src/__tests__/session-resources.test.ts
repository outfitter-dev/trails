import { expect, test } from 'bun:test';

import {
  Result,
  createResources,
  createTrailContext,
  forkVersion,
  resource,
  signal,
  topo,
  trail,
} from '@ontrails/core';
import { z } from 'zod';

import { runTui } from '../runtime.js';
import { createInMemoryTuiAdapter } from '../testing.js';

import type { TuiAdapter } from '../types.js';

test('runTui creates and drains only resources owned by its session', async () => {
  const events: string[] = [];
  const store = resource('store', {
    create: () => {
      events.push('create');
      return Result.ok({ ready: true });
    },
    dispose: () => {
      events.push('dispose');
    },
  });
  const read = trail('store.read', {
    implementation: (_input, ctx) => Result.ok(store.from(ctx).ready),
    input: z.object({}),
    resources: [store],
  });

  const result = await runTui(
    createInMemoryTuiAdapter(),
    topo('resources', { read, store }),
    { handleSignals: false }
  );
  expect(result.isOk()).toBe(true);
  expect(events).toEqual(['create', 'dispose']);
});

test('runTui owns resources reached through internal composed trails', async () => {
  const events: string[] = [];
  const store = resource('nested-store', {
    create: () => {
      events.push('create');
      return Result.ok({ ready: true });
    },
    dispose: () => {
      events.push('dispose');
    },
  });
  const inner = trail('store.inner', {
    implementation: (_input, ctx) => {
      events.push('read');
      return Result.ok(store.from(ctx).ready);
    },
    input: z.object({}),
    resources: [store],
    visibility: 'internal',
  });
  const middle = trail('store.middle', {
    composes: [inner],
    implementation: (_input, ctx) => ctx.compose(inner, {}),
    input: z.object({}),
    visibility: 'internal',
  });
  const outer = trail('store.outer', {
    composes: [middle],
    implementation: (_input, ctx) => ctx.compose(middle, {}),
    input: z.object({}),
  });
  const adapter: TuiAdapter = {
    mount: (surface) => ({
      invalidate: () => {},
      runLoop: async () => {
        expect(surface.actions.map(({ id }) => id)).toEqual([outer.id]);
        const result = await surface.actions[0]?.invoke({});
        expect(result?.unwrap()).toBe(true);
      },
      stop: () => {},
      unmount: () => {},
    }),
    name: 'composed-resources',
  };

  const result = await runTui(
    adapter,
    topo('nested', { inner, middle, outer, store }),
    { handleSignals: false }
  );
  expect(result.isOk()).toBe(true);
  expect(events).toEqual(['create', 'read', 'dispose']);
});

test('runTui owns resources reached through signal consumers', async () => {
  const events: string[] = [];
  const changed = signal('record.changed', {
    payload: z.object({ id: z.string() }),
  });
  const consumerStore = resource('consumer-store', {
    create: () => {
      events.push('create');
      return Result.ok({ ready: true });
    },
    dispose: () => {
      events.push('dispose');
    },
  });
  const consumer = trail('record.consume', {
    implementation: (_input, ctx) => {
      events.push('consume');
      return Result.ok(consumerStore.from(ctx).ready);
    },
    input: z.object({ id: z.string() }),
    on: [changed],
    resources: [consumerStore],
  });
  const producer = trail('record.update', {
    fires: [changed],
    implementation: async (input, ctx) => {
      await ctx.fire?.(changed, input);
      return Result.ok(input);
    },
    input: z.object({ id: z.string() }),
  });
  const adapter: TuiAdapter = {
    mount: (surface) => ({
      invalidate: () => {},
      runLoop: async () => {
        await surface.actions[0]?.invoke({ id: 'one' });
      },
      stop: () => {},
      unmount: () => {},
    }),
    name: 'signal-consumer-resources',
  };

  const result = await runTui(
    adapter,
    topo('signal-consumer-resources', {
      changed,
      consumer,
      consumerStore,
      producer,
    }),
    { handleSignals: false }
  );

  expect(result.isOk()).toBe(true);
  expect(events).toEqual(['create', 'consume', 'dispose']);
});

test('runTui owns resources declared by reachable historical forks', async () => {
  const events: string[] = [];
  const historicalStore = resource('historical-store', {
    create: () => {
      events.push('create');
      return Result.ok({ value: 'legacy' });
    },
    dispose: () => {
      events.push('dispose');
    },
  });
  const helper = trail('record.helper', {
    implementation: () => Result.ok('current'),
    input: z.object({}),
    output: z.string(),
    version: 2,
    versions: {
      1: forkVersion({
        implementation: (_input, ctx) =>
          Result.ok(historicalStore.from(ctx).value),
        input: z.object({}),
        output: z.string(),
        resources: [historicalStore],
      }),
    },
  });
  const outer = trail('record.outer', {
    composes: [helper],
    implementation: async (_input, ctx) =>
      await ctx.compose(helper, {}, { version: 1 }),
    input: z.object({}),
  });
  const adapter: TuiAdapter = {
    mount: (surface) => ({
      invalidate: () => {},
      runLoop: async () => {
        const result = await surface.actions
          .find(({ id }) => id === outer.id)
          ?.invoke({});
        expect(result?.unwrap()).toBe('legacy');
      },
      stop: () => {},
      unmount: () => {},
    }),
    name: 'historical-resource',
  };

  const result = await runTui(
    adapter,
    topo('historical-resource', { helper, historicalStore, outer }),
    { handleSignals: false }
  );

  expect(result.isOk()).toBe(true);
  expect(events).toEqual(['create', 'dispose']);
});

test('a current-only action does not initialize an unreachable historical resource', async () => {
  let created = false;
  const legacy = resource('legacy-cache', {
    create: () => {
      created = true;
      return Result.ok({});
    },
  });
  const read = trail('record.current', {
    implementation: () => Result.ok('current'),
    input: z.object({}),
    output: z.string(),
    version: 2,
    versions: {
      1: forkVersion({
        implementation: () => Result.ok('legacy'),
        input: z.object({}),
        output: z.string(),
        resources: [legacy],
      }),
    },
  });
  const result = await runTui(
    createInMemoryTuiAdapter(),
    topo('current', { legacy, read }),
    { handleSignals: false }
  );
  expect(result.isOk()).toBe(true);
  expect(created).toBe(false);
});

test('runTui does not drain unrelated cached resources', async () => {
  let unrelatedDisposals = 0;
  const unrelated = resource('unrelated', {
    create: () => Result.ok({ ready: true }),
    dispose: () => {
      unrelatedDisposals += 1;
    },
  });
  const used = resource('used', {
    create: () => Result.ok({ ready: true }),
    dispose: () => {},
  });
  const read = trail('used.read', {
    implementation: (_input, ctx) => Result.ok(used.from(ctx).ready),
    input: z.object({}),
    resources: [used],
  });
  const outsideResult = await createResources(
    { resources: [unrelated] },
    createTrailContext()
  );
  const outside = outsideResult.unwrap();

  const result = await runTui(
    createInMemoryTuiAdapter(),
    topo('unrelated-cache', { read, unrelated, used }),
    { handleSignals: false }
  );
  expect(result.isOk()).toBe(true);
  expect(unrelatedDisposals).toBe(0);
  const drained = await outside.drain();
  expect(drained.isOk()).toBe(true);
  expect(unrelatedDisposals).toBe(1);
});
