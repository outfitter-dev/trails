import { ConflictError, Result } from '@ontrails/core';

/**
 * Write a row, and return the conflict when another write changed it first.
 *
 * The store throws that error. Returned as a result, it keeps its class, so the
 * caller gets a 409 and can send the change again.
 */
export const save = async <TRow>(
  write: () => Promise<TRow>
): Promise<Result<TRow, ConflictError>> => {
  try {
    return Result.ok(await write());
  } catch (error) {
    if (error instanceof ConflictError) {
      return Result.err(error);
    }
    throw error;
  }
};
