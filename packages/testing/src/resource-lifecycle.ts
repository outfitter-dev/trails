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

/** Config, context, leak check and time limit for `assertResourcesDrained`. */
export interface AssertResourcesDrainedOptions {
  readonly configValues?: ResourceConfigValues | undefined;
  readonly ctx?: Partial<TrailContext> | undefined;
  /** Application-owned census run after framework teardown; return active handle descriptions. */
  readonly leakProbe?:
    | (() => readonly string[] | Promise<readonly string[]>)
    | undefined;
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

const errorFromUnknown = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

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
  let releaseError: Error | undefined;
  try {
    await created.value.release();
  } catch (error) {
    releaseError = errorFromUnknown(error);
  }
  const drained = await drainResources(resources, ctx, options.configValues);
  if (releaseError !== undefined && drained.isErr()) {
    throw new AggregateError(
      [releaseError, drained.error],
      'Resource lifecycle release and drain both failed'
    );
  }
  if (releaseError !== undefined) {
    // oxlint-disable-next-line no-throw-literal -- The caught value was normalized to Error above; preserve that exact release failure.
    throw releaseError;
  }
  if (drained.isErr()) {
    throw drained.error;
  }
  if ((drained.value.missed?.length ?? 0) > 0) {
    throw new Error(
      `Resource lifecycle check missed cached instances: ${drained.value.missed?.join(', ')}`
    );
  }
  const leaks = await options.leakProbe?.();
  if (leaks !== undefined && leaks.length > 0) {
    throw new Error(
      `Resource lifecycle leak probe found active handles: ${leaks.join(', ')}`
    );
  }
  return drained.value;
};

/**
 * Prove that a resource graph can be created, released, and drained from the
 * framework cache.
 *
 * The timeout bounds hanging factories and teardown hooks. Disposal failures
 * reject through this call, so teardown rejections cannot become orphaned.
 * Without `leakProbe`, this assertion establishes framework lifecycle
 * cleanliness only; it does not inspect process handles. Supply `leakProbe`
 * to add an application-owned census for timers, sockets, or other handles
 * outside the resource cache. A passing probe confirms only the handles that
 * census reports.
 */
export const assertResourcesDrained = async (
  resources: readonly AnyResource[],
  options: AssertResourcesDrainedOptions = {}
): Promise<ResourceDrainReport> =>
  await withTimeout(
    runResourceLifecycle(resources, options),
    options.timeoutMs ?? 5000
  );
