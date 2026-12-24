import { isDeepStrictEqual } from 'node:util';

import type { Resource } from '@ontrails/core';

/** How `assertDryRunIsolated` reads and changes the resource under test. */
export interface AssertDryRunIsolatedOptions<T> {
  /**
   * Instance that must not change. Defaults to the resource's `mock()`.
   */
  readonly live?: T | undefined;
  /** Read the state to compare, as plain data. */
  readonly snapshot: (instance: T) => unknown;
  /** Make one change that `snapshot` can see. */
  readonly write: (instance: T) => unknown;
}

const resolveLive = async <T>(
  resource: Resource<T>,
  live: T | undefined
): Promise<T> => {
  if (live !== undefined) {
    return live;
  }
  if (resource.mock === undefined) {
    throw new Error(
      `Resource "${resource.id}" has no mock. Pass \`live\` to check its dry run.`
    );
  }
  return await resource.mock();
};

/**
 * Check that a resource's `dryRun` keeps writes away from the live instance.
 *
 * Rejects when a write made through the dry-run instance reaches the live one,
 * when the dry-run instance cannot see its own write, or when disposing it
 * changes the live instance.
 *
 * @example
 * ```typescript
 * await assertDryRunIsolated(notesResource, {
 *   snapshot: (notes) => notes.list(),
 *   write: (notes) => notes.add('hello'),
 * });
 * ```
 */
export const assertDryRunIsolated = async <T>(
  resource: Resource<T>,
  options: AssertDryRunIsolatedOptions<T>
): Promise<void> => {
  const { snapshot, write } = options;
  if (resource.dryRun === undefined) {
    throw new Error(`Resource "${resource.id}" does not declare dryRun.`);
  }
  const live = await resolveLive(resource, options.live);
  // Cloned, because a snapshot may hand back state the instance still changes.
  const readSnapshot = async (instance: T): Promise<unknown> =>
    structuredClone(await snapshot(instance));
  const original = await readSnapshot(live);
  const assertLiveUnchanged = async (moment: string): Promise<void> => {
    if (!isDeepStrictEqual(await readSnapshot(live), original)) {
      throw new Error(
        `Resource "${resource.id}" changed its live instance ${moment}.`
      );
    }
  };

  const dryRun = await resource.dryRun(live);
  if (dryRun.isErr()) {
    throw dryRun.error;
  }
  const { dispose, instance } = dryRun.value;
  try {
    await assertLiveUnchanged('while starting a dry run');
    // The dry run may start from other state than the live instance.
    const beforeWrite = await readSnapshot(instance);
    await write(instance);
    await assertLiveUnchanged('during a dry run');
    if (isDeepStrictEqual(await readSnapshot(instance), beforeWrite)) {
      throw new Error(
        `Resource "${resource.id}" does not show a dry run its own write. Later reads in the same dry run would miss it.`
      );
    }
  } finally {
    await dispose?.();
  }
  await assertLiveUnchanged('when its dry run was disposed');
};
