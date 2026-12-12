import { expect, test } from 'bun:test';

import { Result } from '@ontrails/core';

import {
  createTuiReadController,
  createTuiTrailReadController,
} from '../read-controller.js';

const flush = async (): Promise<void> => {
  await Bun.sleep(0);
};

const failingUpdates =
  async function* failingUpdatesGenerator(): AsyncIterable<number> {
    yield 2;
    throw new Error('stream failed');
  };

test('read controller invalidates across load, stream updates, and errors', async () => {
  let invalidations = 0;
  const controller = createTuiReadController(
    { load: async () => 1, stream: failingUpdates },
    { invalidate: () => (invalidations += 1) }
  );

  controller.start();
  await flush();
  expect(controller.snapshot()).toMatchObject({
    error: new Error('stream failed'),
    stale: true,
    status: 'error',
  });
  expect(invalidations).toBeGreaterThanOrEqual(3);
  controller.stop();
  expect(controller.snapshot()).toMatchObject({ stale: true, status: 'idle' });
});

test('stop does not wait for a stream whose next promise never settles', async () => {
  let returned = false;
  const pending = Promise.withResolvers<IteratorResult<number>>();
  const stream: AsyncIterable<number> = {
    [Symbol.asyncIterator]: () => ({
      next: async () => await pending.promise,
      return: async () => {
        returned = true;
        return { done: true, value: undefined };
      },
    }),
  };
  const controller = createTuiReadController(
    { load: async () => 1, stream: () => stream },
    { invalidate: () => {} }
  );

  controller.start();
  await flush();
  controller.stop();
  await flush();
  expect(returned).toBe(true);
  expect(controller.snapshot().status).toBe('idle');
});

test('stop wins over an already-ready stream value', async () => {
  const pendingLoad = Promise.withResolvers<number>();
  const stream: AsyncIterable<number> = {
    [Symbol.asyncIterator]: () => ({
      next: () => Promise.resolve({ done: false, value: 2 }),
    }),
  };
  const controller = createTuiReadController(
    {
      load: async () => await pendingLoad.promise,
      stream: () => stream,
    },
    { invalidate: () => {} }
  );

  controller.start();
  controller.stop();
  await flush();

  expect(controller.snapshot()).toEqual({ stale: true, status: 'idle' });
});

test('trail read controller invokes through the typed action boundary', async () => {
  const controller = createTuiTrailReadController(
    {
      invoke: async (input: { readonly id: string }) =>
        Result.ok({ label: input.id.toUpperCase() }),
    },
    { id: 'trail' },
    { invalidate: () => {} }
  );

  controller.start();
  await flush();
  expect(controller.snapshot()).toEqual({
    data: { label: 'TRAIL' },
    stale: false,
    status: 'ready',
  });
  controller.stop();
});
