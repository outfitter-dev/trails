import { expect, test } from 'bun:test';

import {
  CancelledError,
  Result,
  createTrailContext,
  resource,
  topo,
  trail,
} from '@ontrails/core';
import { z } from 'zod';

import { runTui } from '../runtime.js';
import { createInMemoryTuiAdapter } from '../testing.js';

import type { TuiAdapter } from '../types.js';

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

test('a failed stop does not leave runTui waiting on the renderer loop', async () => {
  const loopStarted = Promise.withResolvers<null>();
  const releaseLoop = Promise.withResolvers<null>();
  let disposed = false;
  let unmounted = false;
  const owned = resource('failed-stop-owned', {
    create: () => Result.ok({ ready: true }),
    dispose: () => {
      disposed = true;
    },
  });
  const read = trail('failed-stop.read', {
    implementation: (_input, ctx) => Result.ok(owned.from(ctx).ready),
    input: z.object({}),
    resources: [owned],
  });
  const adapter: TuiAdapter = {
    mount: () => ({
      invalidate: () => {},
      runLoop: async () => {
        loopStarted.resolve(null);
        await releaseLoop.promise;
      },
      stop: () => {
        throw new Error('stop failed before ending the loop');
      },
      unmount: () => {
        unmounted = true;
      },
    }),
    name: 'failed-stop-pending-loop',
  };

  const running = runTui(adapter, topo('failed-stop', { owned, read }));
  await loopStarted.promise;
  process.emit('SIGINT');
  try {
    const result = await running;
    expect(result.isErr()).toBe(true);
  } finally {
    releaseLoop.resolve(null);
  }
  expect(unmounted).toBe(true);
  expect(disposed).toBe(true);
});

test('an interrupted context skips resource startup and removes signal listeners', async () => {
  const before = process.listenerCount('SIGTERM');
  const events: string[] = [];
  const store = resource('no-start', {
    create: () => {
      events.push('created');
      return Result.ok({});
    },
  });
  const read = trail('session.read', {
    implementation: () => Result.ok({}),
    input: z.object({}),
    resources: [store],
  });
  const result = await runTui(
    createInMemoryTuiAdapter(),
    topo('interrupted', { read, store }),
    {
      createContext: () => {
        process.emit('SIGTERM');
        return createTrailContext();
      },
    }
  );
  expect(result.isOk()).toBe(true);
  expect(events).toEqual([]);
  expect(process.listenerCount('SIGTERM')).toBe(before);
});

test('runTui handles a signal while resources are still starting', async () => {
  const secondStarted = Promise.withResolvers<null>();
  const finishSecond = Promise.withResolvers<null>();
  const events: string[] = [];
  let mounted = false;
  const first = resource('startup-first', {
    create: () => {
      events.push('first:create');
      return Result.ok({ ready: true });
    },
    dispose: () => {
      events.push('first:dispose');
    },
  });
  const second = resource('startup-second', {
    create: async () => {
      events.push('second:create');
      secondStarted.resolve(null);
      await finishSecond.promise;
      return Result.ok({ ready: true });
    },
    dispose: () => {
      events.push('second:dispose');
    },
  });
  const read = trail('startup.read', {
    implementation: (_input, ctx) =>
      Result.ok(first.from(ctx).ready && second.from(ctx).ready),
    input: z.object({}),
    resources: [first, second],
  });
  const adapter: TuiAdapter = {
    mount: () => {
      mounted = true;
      return {
        invalidate: () => {},
        runLoop: async () => {},
        stop: () => {},
        unmount: () => {},
      };
    },
    name: 'startup-signal',
  };

  const running = runTui(
    adapter,
    topo('startup-signal', { first, read, second })
  );
  await secondStarted.promise;
  process.emit('SIGTERM');
  finishSecond.resolve(null);
  const result = await running;

  expect(result.isOk()).toBe(true);
  expect(mounted).toBe(false);
  expect(events).toEqual([
    'first:create',
    'second:create',
    'second:dispose',
    'first:dispose',
  ]);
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

test('managed actions retain cancellation from the session context', async () => {
  const contextController = new AbortController();
  const actionStarted = Promise.withResolvers<null>();
  const actionAborted = Promise.withResolvers<null>();
  const read = trail('context-cancel.read', {
    implementation: async (_input, ctx) => {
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
      await actionAborted.promise;
      return Result.err(new CancelledError('context cancelled'));
    },
    input: z.object({}),
  });
  const adapter: TuiAdapter = {
    mount: (surface) => ({
      invalidate: () => {},
      runLoop: async () => {
        const work = surface.actions[0]?.invoke({});
        await actionStarted.promise;
        contextController.abort();
        await work;
      },
      stop: () => {},
      unmount: () => {},
    }),
    name: 'context-cancel',
  };

  const result = await runTui(adapter, topo('context-cancel', { read }), {
    context: { abortSignal: contextController.signal },
    handleSignals: false,
  });

  expect(result.isOk()).toBe(true);
  await actionAborted.promise;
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
