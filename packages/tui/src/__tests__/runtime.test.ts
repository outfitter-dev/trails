import { expect, test } from 'bun:test';

import {
  Result,
  createResources,
  createTrailContext,
  resource,
  topo,
  trail,
} from '@ontrails/core';
import { z } from 'zod';

import { runTui } from '../runtime.js';
import { createInMemoryTuiAdapter, runConformance } from '../testing.js';
import type { TuiAdapter } from '../types.js';

runConformance(createInMemoryTuiAdapter());

test('runTui creates and drains only resources owned by its session', async () => {
  const events: string[] = [];
  const store = resource('store', {
    create: () => {
      events.push('create');
      return Result.ok({ ready: true });
    },
    dispose: () => events.push('dispose'),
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

test('SIGINT still unmounts and drains when adapter stop fails', async () => {
  const stopped = Promise.withResolvers<null>();
  let disposed = false;
  let unmounted = false;
  const owned = resource('signal-owned', {
    create: () => Result.ok({ ready: true }),
    dispose: () => {
      disposed = true;
    },
  });
  const read = trail('signal.read', {
    implementation: (_input, ctx) => Result.ok(owned.from(ctx).ready),
    input: z.object({}),
    resources: [owned],
  });
  const adapter: TuiAdapter = {
    mount: () => ({
      invalidate: () => {},
      run: async () => {
        queueMicrotask(() => process.emit('SIGINT'));
        await stopped.promise;
      },
      stop: () => {
        stopped.resolve(null);
        throw new Error('stop failed');
      },
      unmount: () => {
        unmounted = true;
      },
    }),
    name: 'signal-failure',
  };

  const result = await runTui(
    adapter,
    topo('signal-shutdown', { owned, read })
  );
  expect(result.isErr()).toBe(true);
  expect(unmounted).toBe(true);
  expect(disposed).toBe(true);
});
