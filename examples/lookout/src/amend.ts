/**
 * Change one stored row without losing a write that landed first.
 *
 * The sweep, the API and a second sweep can touch the same check at once, so
 * each change is written with the version it was read at. When another write
 * got there first the store throws `ConflictError`, and the change is worked
 * out again from the new row. A row deleted in between stays deleted.
 *
 * This is a loop and not a detour because a detour runs its trail again. For
 * `probe.run` that would mean a second probe, when only the write has to be
 * repeated.
 */

import { ConflictError } from '@ontrails/core';

const MAX_ATTEMPTS = 5;

interface AmendableTable<TRow> {
  get(id: string): Promise<TRow | null>;
  upsert(row: NoInfer<TRow>): Promise<TRow>;
}

export interface Amended<TRow> {
  /** The row the change was worked out from. */
  readonly previous: TRow;
  readonly row: TRow;
}

const amendOnce = async <TRow>(
  table: AmendableTable<TRow>,
  id: string,
  change: (current: TRow) => NoInfer<Partial<TRow>>
): Promise<Amended<TRow> | null> => {
  const previous = await table.get(id);
  if (previous === null) {
    return null;
  }
  const row = await table.upsert({ ...previous, ...change(previous) });
  return { previous, row };
};

/** Returns null when there is no row with this ID. */
export const amend = async <TRow>(
  table: AmendableTable<TRow>,
  id: string,
  change: (current: TRow) => NoInfer<Partial<TRow>>
): Promise<Amended<TRow> | null> => {
  for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt += 1) {
    try {
      return await amendOnce(table, id, change);
    } catch (error) {
      if (!(error instanceof ConflictError)) {
        throw error;
      }
    }
  }
  return await amendOnce(table, id, change);
};
