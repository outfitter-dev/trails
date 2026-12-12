import { expect, test } from 'bun:test';

import { createTrailContext } from '../context.js';
import { createResources } from '../resource-config.js';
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
