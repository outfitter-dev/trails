import { expect, test } from 'bun:test';

import {
  CancelledError,
  Result,
  createResources,
  createTrailContext,
  resource,
  topo,
  trail,
} from '@ontrails/core';
import { z } from 'zod';

import { runTui } from '../runtime.js';
import {
  createInMemoryTuiAdapter,
  createTuiAdapterConformanceCases,
  runConformance,
} from '../testing.js';
import type { TuiAdapterConformanceAdapter } from '../testing.js';
import type { TuiAdapter } from '../types.js';

runConformance(createInMemoryTuiAdapter());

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
      runLoop: async () => {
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

test('runTui handles a signal that arrives while the adapter is mounting', async () => {
  const mountStarted = Promise.withResolvers<null>();
  const finishMount = Promise.withResolvers<null>();
  let stopReason: string | undefined;
  let unmounted = false;
  const adapter: TuiAdapter = {
    mount: async () => {
      mountStarted.resolve(null);
      await finishMount.promise;
      return {
        invalidate: () => {},
        runLoop: async () => {
          throw new Error('run must not start after mount-time shutdown');
        },
        stop: (reason) => {
          stopReason = reason;
        },
        unmount: () => {
          unmounted = true;
        },
      };
    },
    name: 'mount-signal',
  };

  const running = runTui(adapter, topo('mount-signal', {}));
  await mountStarted.promise;
  process.emit('SIGTERM');
  finishMount.resolve(null);

  const result = await running;
  expect(result.isOk()).toBe(true);
  expect(stopReason).toBe('SIGTERM');
  expect(unmounted).toBe(true);
});

test('runTui cancels and awaits in-flight actions before draining resources', async () => {
  const actionStarted = Promise.withResolvers<null>();
  const actionAborted = Promise.withResolvers<null>();
  const releaseAction = Promise.withResolvers<null>();
  const runStopped = Promise.withResolvers<null>();
  let disposed = false;
  let managedSurface: Parameters<TuiAdapter['mount']>[0] | undefined;
  const owned = resource('inflight-owned', {
    create: () => Result.ok({ ready: true }),
    dispose: () => {
      disposed = true;
    },
  });
  const read = trail('inflight.read', {
    implementation: async (_input, ctx) => {
      owned.from(ctx);
      actionStarted.resolve(null);
      if (ctx.abortSignal.aborted) {
        actionAborted.resolve(null);
      } else {
        ctx.abortSignal.addEventListener(
          'abort',
          () => actionAborted.resolve(null),
          { once: true }
        );
      }
      await releaseAction.promise;
      return Result.ok('done');
    },
    input: z.object({}),
    resources: [owned],
  });
  const adapter: TuiAdapter = {
    mount: (surface) => {
      managedSurface = surface;
      return {
        invalidate: () => {},
        runLoop: async () => {
          void surface.actions[0]?.invoke({});
          await actionStarted.promise;
          queueMicrotask(() => process.emit('SIGINT'));
          await runStopped.promise;
        },
        stop: () => runStopped.resolve(null),
        unmount: () => {},
      };
    },
    name: 'inflight-signal',
  };

  const running = runTui(adapter, topo('inflight', { owned, read }));
  await actionAborted.promise;
  expect(disposed).toBe(false);
  const late = await managedSurface?.actions[0]?.invoke({});
  expect(late?.isErr() && late.error).toBeInstanceOf(CancelledError);
  releaseAction.resolve(null);
  const result = await running;
  expect(result.isOk()).toBe(true);
  expect(disposed).toBe(true);
});

test('runTui resolves createContext once for the session and its actions', async () => {
  let contextCreations = 0;
  let invocation: Result<unknown, Error> | undefined;
  const read = trail('context.read', {
    implementation: (_input, ctx) => Result.ok(ctx.requestId),
    input: z.object({}),
  });
  const adapter: TuiAdapter = {
    mount: (surface) => ({
      invalidate: () => {},
      runLoop: async () => {
        invocation = await surface.actions[0]?.invoke({});
      },
      stop: () => {},
      unmount: () => {},
    }),
    name: 'context-once',
  };

  const result = await runTui(adapter, topo('context-once', { read }), {
    createContext: () => {
      contextCreations += 1;
      return createTrailContext({ requestId: 'session-context' });
    },
    handleSignals: false,
  });

  expect(result.isOk()).toBe(true);
  expect(invocation).toEqual(Result.ok('session-context'));
  expect(contextCreations).toBe(1);
});

test('adapter conformance rejects a no-op implementation', async () => {
  const noop: TuiAdapterConformanceAdapter = {
    conformance: {
      headless: {
        input: 'headless-input',
        ready: () => {},
        verify: () => {},
      },
    },
    mount: () => ({
      invalidate: () => {},
      runLoop: async () => {},
      stop: () => {},
      unmount: () => {},
    }),
    name: 'noop',
  };

  const results = await Promise.allSettled(
    createTuiAdapterConformanceCases().map(({ check }) => check(noop))
  );
  expect(results.some(({ status }) => status === 'rejected')).toBe(true);
});

test('headless conformance accepts a renderer without agent hooks', async () => {
  const adapter: TuiAdapterConformanceAdapter = {
    conformance: {
      headless: {
        input: 'headless-input',
        ready: async ({ inputRead, outputWritten }) => {
          await Promise.all([inputRead, outputWritten]);
        },
        verify: ({ output }) => {
          expect(output).toEqual(['headless-input']);
        },
      },
    },
    mount: (_surface, options) => ({
      invalidate: () => {},
      runLoop: async () => {
        const input = await options?.input?.read();
        if (input !== undefined && input !== null) {
          await options?.output?.write(input);
        }
      },
      stop: () => {},
      unmount: () => {},
    }),
    name: 'headless-no-agent',
  };

  for (const { check } of createTuiAdapterConformanceCases()) {
    await check(adapter);
  }
});

test('agent conformance passes structured actions without string coercion', async () => {
  interface Snapshot {
    readonly selected: string | null;
  }
  interface SelectAction {
    readonly id: string;
    readonly type: 'select';
  }
  const adapter: TuiAdapterConformanceAdapter<Snapshot, SelectAction> = {
    conformance: {
      agent: {
        action: { id: 'echo', type: 'select' },
        verify: ({ after, before, output }) => {
          expect(before).toEqual({ selected: null });
          expect(after).toEqual({ selected: 'echo' });
          expect(output).toContain('{"id":"echo","type":"select"}');
        },
      },
      headless: {
        input: 'structured-input',
        ready: async ({ inputRead, outputWritten }) => {
          await Promise.all([inputRead, outputWritten]);
        },
        verify: ({ output }) => {
          expect(output).toContain('structured-input');
        },
      },
    },
    mount: (_surface, options) => {
      let selected: string | null = null;
      return {
        agent: {
          act: async (action) => {
            selected = action.id;
            await options?.output?.write(JSON.stringify(action));
          },
          inspect: () => ({ selected }),
        },
        invalidate: () => {},
        runLoop: async () => {
          const input = await options?.input?.read();
          if (input !== undefined && input !== null) {
            await options?.output?.write(input);
          }
        },
        stop: () => {},
        unmount: () => {},
      };
    },
    name: 'structured-agent',
  };

  for (const { check } of createTuiAdapterConformanceCases<
    Snapshot,
    SelectAction
  >()) {
    await check(adapter);
  }
});
