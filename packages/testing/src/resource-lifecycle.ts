import { setTimeout as delay } from 'node:timers/promises';

import {
  createResources,
  createTrailContext,
  drainResources,
} from '@ontrails/core';
import type {
  AnyResource,
  ResourceConfigValues,
  ResourceDrainReport,
  TrailContext,
} from '@ontrails/core';

export interface AssertResourcesDrainedOptions {
  readonly configValues?: ResourceConfigValues | undefined;
  readonly ctx?: Partial<TrailContext> | undefined;
  /** Maximum time allowed for creation, release, and drain. */
  readonly timeoutMs?: number | undefined;
}

const withTimeout = async <T>(
  operation: Promise<T>,
  timeoutMs: number
): Promise<T> => {
  const controller = new AbortController();
  try {
    return await Promise.race([
      operation,
      delay(timeoutMs, undefined, { signal: controller.signal }).then(() => {
        throw new Error(
          `Resource lifecycle check timed out after ${timeoutMs}ms`
        );
      }),
    ]);
  } finally {
    controller.abort();
  }
};

const runResourceLifecycle = async (
  resources: readonly AnyResource[],
  options: AssertResourcesDrainedOptions
): Promise<ResourceDrainReport> => {
  const ctx = createTrailContext(options.ctx);
  const created = await createResources(
    { resources },
    ctx,
    undefined,
    options.configValues
  );
  if (created.isErr()) {
    throw created.error;
  }
  await created.value.release();
  const drained = await drainResources(resources, ctx, options.configValues);
  if (drained.isErr()) {
    throw drained.error;
  }
  if ((drained.value.missed?.length ?? 0) > 0) {
    throw new Error(
      `Resource lifecycle check missed cached instances: ${drained.value.missed?.join(', ')}`
    );
  }
  return drained.value;
};

/**
 * Prove that a resource graph can be created, released, and fully drained.
 *
 * The timeout bounds hanging factories and teardown hooks. Disposal failures
 * reject through this call, so teardown rejections cannot become orphaned.
 */
export const assertResourcesDrained = async (
  resources: readonly AnyResource[],
  options: AssertResourcesDrainedOptions = {}
): Promise<ResourceDrainReport> =>
  await withTimeout(
    runResourceLifecycle(resources, options),
    options.timeoutMs ?? 5000
  );
