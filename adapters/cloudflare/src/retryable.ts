import {
  InternalError,
  isTrailsError,
  RetryExhaustedError,
} from '@ontrails/core';

/**
 * The error that makes a failed run worth repeating, or `undefined` when a
 * repeat would fail the same way.
 *
 * A run reports an error that a trail threw as an `InternalError` with the
 * thrown error as its cause. Store and binding methods throw, so the answer is
 * often in that cause. An error that is not a `TrailsError` says nothing about
 * itself: returned by a trail it is worth repeating, and thrown it is not. A
 * `RetryExhaustedError` ends the search, because its detour already repeated.
 */
export const findRetryableError = (error: Error): Error | undefined => {
  if (!isTrailsError(error) || error.retryable) {
    return error;
  }
  return error instanceof InternalError &&
    !(error instanceof RetryExhaustedError) &&
    isTrailsError(error.cause)
    ? findRetryableError(error.cause)
    : undefined;
};
