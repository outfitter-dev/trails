import { createTrailContext, TrailsError } from '@ontrails/core';
import type { ComposeFn, Result, TrailContext } from '@ontrails/core';
import { expectErr } from '@ontrails/testing';

/** Return a failed result's error with its `context`, or fail the test. */
export const expectTrailsError = <T>(result: Result<T, Error>): TrailsError => {
  const error = expectErr(result);
  if (!(error instanceof TrailsError)) {
    throw new TypeError(`Expected a TrailsError, received ${error.name}`);
  }
  return error;
};

/** Create a context whose composed trails are answered by one function. */
export const composeContext = (
  cwd: string,
  answer: (id: string, input: never) => Promise<Result<unknown, Error>>
): TrailContext =>
  createTrailContext({
    // Callers compose by ID, which is one of the overloads of `ComposeFn`.
    compose: ((id: string, input: unknown) =>
      answer(id, input as never)) as ComposeFn,
    cwd,
  });
