/**
 * Change one stored row without losing a write that landed first.
 *
 * The sweep, the API and a second sweep can touch the same check at once, so
 * each change is written with the version it was read at. When another write
 * got there first the store throws `ConflictError`, which `amend` returns. A
 * trail that amends a row lists `amendAgain` in its detours, which works the
 * change out again from the new row.
 *
 * A detour runs its trail again, so a trail that does more than the write
 * composes a small one for it. `probe.run` composes `probe.settle`: a conflict
 * repeats the write and not the probe.
 */

import { ConflictError, NotFoundError, Result } from '@ontrails/core';
import type { Detour, TrailContext, TrailsError } from '@ontrails/core';

interface AmendableTable<TRow> {
  get(id: string): Promise<TRow | null>;
  upsert(row: NoInfer<TRow>): Promise<TRow>;
}

export interface Amended<TRow> {
  /** The row the change was worked out from. */
  readonly previous: TRow;
  readonly row: TRow;
}

/** `kind` names the row in the error for an ID that has none. */
export const amend = async <TRow>(
  table: AmendableTable<TRow>,
  { id, kind }: { readonly id: string; readonly kind: string },
  change: (current: TRow) => NoInfer<Partial<TRow>>
): Promise<Result<Amended<TRow>, TrailsError>> => {
  const previous = await table.get(id);
  if (previous === null) {
    return Result.err(new NotFoundError(`${kind} "${id}" not found`));
  }
  try {
    const row = await table.upsert({ ...previous, ...change(previous) });
    return Result.ok({ previous, row });
  } catch (error) {
    if (error instanceof ConflictError) {
      return Result.err(error);
    }
    throw error;
  }
};

/** Run the trail again, up to five times, when another write got there first. */
export const amendAgain = <TInput, TOutput>(
  implementation: (
    input: TInput,
    ctx: TrailContext
  ) => Promise<Result<TOutput, TrailsError>>
): Detour<TInput, TOutput, TrailsError> => ({
  maxAttempts: 5,
  on: ConflictError,
  recover: async (attempt, ctx) => await implementation(attempt.input, ctx),
});
