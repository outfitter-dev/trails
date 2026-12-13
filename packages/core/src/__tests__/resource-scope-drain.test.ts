import { expect, test } from 'bun:test';

import { createTrailContext } from '../context.js';
import { createResources, drainResources } from '../resource-config.js';
import { resource } from '../resource.js';
import { Result } from '../result.js';

test('scope drain waits for other leases and only the creating scope can evict', async () => {
  let disposed = 0;
  const shared = resource('shared', {
    create: () => Result.ok({ connected: true }),
    dispose: () => {
      disposed += 1;
    },
  });
  const declaration = { resources: [shared] };
  const context = createTrailContext();
  const firstResult = await createResources(declaration, context);
  const secondResult = await createResources(declaration, context);
  const first = firstResult.unwrap();
  const second = secondResult.unwrap();

  const blocked = await first.drain();
  expect(blocked.isErr()).toBe(true);
  expect(disposed).toBe(0);
  await second.release();
  const drained = await first.drain();
  expect(drained.isOk()).toBe(true);
  expect(disposed).toBe(1);
  const nonOwnerDrain = await second.drain();
  expect(nonOwnerDrain.isOk()).toBe(true);
  expect(disposed).toBe(1);
});

test('retries an owned drain after another scope evicts its cached dependent', async () => {
  const disposed: string[] = [];
  const pool = resource('pool', {
    create: () => Result.ok({ connected: true }),
    dispose: () => {
      disposed.push('pool');
    },
  });
  const client = resource('client', {
    create: ({ resources }) => Result.ok({ pool: resources.pool }),
    dispose: () => {
      disposed.push('client');
    },
    resources: { pool },
  });
  const ctx = createTrailContext();
  const ownerResult = await createResources({ resources: [pool] }, ctx);
  const owner = ownerResult.unwrap();
  const userResult = await createResources({ resources: [client] }, ctx);
  const user = userResult.unwrap();

  await user.release();
  const blocked = await owner.drain();
  expect(disposed).toEqual([]);
  const first = await user.drain();
  expect(first.unwrap().disposed).toEqual(['client']);
  const retry = await owner.drain();
  expect(retry.unwrap().disposed).toEqual(['pool']);
  expect(blocked.isErr()).toBe(true);
  await owner.drain();
  expect(disposed).toEqual(['client', 'pool']);
});

test('retrying a scope drain cannot evict a replacement with the same value', async () => {
  let disposed = 0;
  const shared = resource('shared-value', {
    create: () => Result.ok('constant'),
    dispose: () => {
      disposed += 1;
    },
  });
  const declaration = { resources: [shared] };
  const ctx = createTrailContext();
  const ownerResult = await createResources(declaration, ctx);
  const owner = ownerResult.unwrap();
  const readerResult = await createResources(declaration, ctx);
  const reader = readerResult.unwrap();
  const blocked = await owner.drain();
  expect(blocked.isErr()).toBe(true);
  await reader.release();
  const cleared = await drainResources([shared], ctx);
  expect(cleared.unwrap().disposed).toEqual(['shared-value']);

  const nextResult = await createResources(declaration, ctx);
  const next = nextResult.unwrap();
  await next.release();
  const retry = await owner.drain();
  expect(retry.unwrap().evicted).toEqual([]);
  expect(disposed).toBe(1);
  const finished = await next.drain();
  expect(finished.unwrap().disposed).toEqual(['shared-value']);
  expect(disposed).toBe(2);
});

test('scope drain evicts an owned singleton even when disposal reports an error', async () => {
  let created = 0;
  const failing = resource('failing-dispose', {
    create: () => {
      created += 1;
      return Result.ok({ connected: true });
    },
    dispose: () => {
      throw new Error('dispose failed');
    },
  });
  const declaration = { resources: [failing] };
  const context = createTrailContext();
  const firstResult = await createResources(declaration, context);
  const first = firstResult.unwrap();
  const failedFirstDrain = await first.drain();
  expect(failedFirstDrain.isErr()).toBe(true);

  const secondResult = await createResources(declaration, context);
  const second = secondResult.unwrap();
  expect(created).toBe(2);
  const failedSecondDrain = await second.drain();
  expect(failedSecondDrain.isErr()).toBe(true);
});
