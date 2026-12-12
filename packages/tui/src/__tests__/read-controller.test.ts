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

const singleUpdate =
  async function* singleUpdateGenerator(): AsyncIterable<string> {
    yield 'stream-new';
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

test('a synchronous stream failure wins over the pending initial load', async () => {
  const controller = createTuiReadController(
    {
      load: async () => 1,
      stream: () => {
        throw new Error('subscription failed');
      },
    },
    { invalidate: () => {} }
  );
  controller.start();
  await flush();
  expect(controller.snapshot()).toMatchObject({
    error: new Error('subscription failed'),
    stale: true,
    status: 'error',
  });
  controller.stop();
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

test('stop cancels a pending poll timer so the process can exit', async () => {
  const child = Bun.spawn(
    [
      'bun',
      '-e',
      `import { createTuiReadController } from './src/read-controller.ts';
const controller = createTuiReadController(
  { load: async () => 1, pollIntervalMs: 60_000 },
  { invalidate: () => {} }
);
controller.start();
await Bun.sleep(0);
controller.stop();`,
    ],
    {
      cwd: import.meta.dir.replace('/src/__tests__', ''),
      stderr: 'pipe',
      stdout: 'pipe',
    }
  );
  const outcome = await Promise.race([
    child.exited,
    Bun.sleep(2000).then(() => 'timeout' as const),
  ]);
  if (outcome === 'timeout') {
    child.kill('SIGKILL');
    await child.exited;
  }

  expect(outcome).toBe(0);
});

test('a stale load cannot overwrite a newer stream value', async () => {
  const pendingLoad = Promise.withResolvers<string>();
  const controller = createTuiReadController(
    { load: () => pendingLoad.promise, stream: singleUpdate },
    { invalidate: () => {} }
  );

  controller.start();
  await flush();
  expect(controller.snapshot().data).toBe('stream-new');

  pendingLoad.resolve('load-old');
  await flush();
  expect(controller.snapshot().data).toBe('stream-new');
  controller.stop();
});

test('an older refresh cannot overwrite a newer refresh', async () => {
  const loads = [
    Promise.withResolvers<string>(),
    Promise.withResolvers<string>(),
  ];
  let loadIndex = 0;
  const controller = createTuiReadController(
    {
      load: () => {
        const load = loads[loadIndex];
        loadIndex += 1;
        if (load === undefined) {
          throw new Error('Unexpected read-controller load');
        }
        return load.promise;
      },
    },
    { invalidate: () => {} }
  );

  controller.start();
  const newerRefresh = controller.refresh();
  loads[1]?.resolve('new');
  await newerRefresh;
  expect(controller.snapshot().data).toBe('new');

  loads[0]?.resolve('old');
  await flush();
  expect(controller.snapshot().data).toBe('new');
  controller.stop();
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
