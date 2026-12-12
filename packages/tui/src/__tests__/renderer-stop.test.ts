import { expect, test } from 'bun:test';

import { Result, resource, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { runTui } from '../runtime.js';
import { createInMemoryTuiAdapter } from '../testing.js';
import type { TuiAdapter } from '../types.js';

test.each(['SIGINT', 'SIGTERM'] as const)(
  '%s waits for renderer exit before unmount and disposal, including late errors',
  async (signal) => {
    const events: string[] = [];
    const started = Promise.withResolvers<null>();
    const stopped = Promise.withResolvers<null>();
    const finish = Promise.withResolvers<null>();
    const owned = resource('loop-owned', {
      create: () => Result.ok({ ready: true }),
      dispose: () => {
        events.push('dispose');
      },
    });
    const read = trail('loop.read', {
      implementation: (_input, ctx) => Result.ok(owned.from(ctx).ready),
      input: z.object({}),
      resources: [owned],
    });
    const failure = new Error('late renderer failure');
    const adapter: TuiAdapter = {
      mount: () => ({
        invalidate: () => {},
        runLoop: async () => {
          started.resolve(null);
          await finish.promise;
          events.push('exit');
          if (signal === 'SIGTERM') {
            throw failure;
          }
        },
        stop: () => {
          events.push('stop');
          stopped.resolve(null);
        },
        unmount: () => {
          events.push('unmount');
        },
      }),
      name: 'delayed-loop',
    };

    const running = runTui(adapter, topo('delayed-loop', { owned, read }));
    await started.promise;
    process.emit(signal);
    await stopped.promise;
    finish.resolve(null);
    const result = await running;
    expect(events).toEqual(['stop', 'exit', 'unmount', 'dispose']);
    if (signal === 'SIGTERM') {
      expect(result.isErr() && result.error.cause).toBe(failure);
    } else {
      expect(result.isOk()).toBe(true);
    }
  }
);

test('the in-memory renderer stops reading without echoing late input', async () => {
  const input = Promise.withResolvers<string>();
  const read = Promise.withResolvers<null>();
  const writes: (string | Uint8Array)[] = [];
  const running = runTui(createInMemoryTuiAdapter(), topo('late-input', {}), {
    io: {
      input: {
        read: () => {
          read.resolve(null);
          return input.promise;
        },
      },
      output: {
        write: (chunk) => {
          writes.push(chunk);
        },
      },
    },
  });
  await read.promise;
  process.emit('SIGINT');
  try {
    const result = await running;
    expect(result.isOk()).toBe(true);
  } finally {
    input.resolve('stale');
  }
  await input.promise;
  expect(writes).toEqual([]);
});
