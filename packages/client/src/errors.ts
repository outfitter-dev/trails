import {
  codesByCategory,
  deserializeError,
  errorCategories,
  errorClasses,
  InternalError,
  retryableMap,
  ValidationError,
} from '@ontrails/core';
import type { ErrorCategory, TrailsError } from '@ontrails/core';

export interface RemoteErrorInput {
  readonly category: unknown;
  readonly code: unknown;
  readonly message: unknown;
  readonly name: unknown;
  readonly retryable?: unknown;
  readonly surface: 'http' | 'jsonRpc';
}

const isErrorCategory = (value: unknown): value is ErrorCategory =>
  typeof value === 'string' &&
  errorCategories.some((category) => category === value);

const invalidRemoteError = (input: RemoteErrorInput): ValidationError =>
  new ValidationError('Remote response carried invalid Trails error data', {
    context: {
      reason: 'invalid_remote_error',
      remote: {
        category:
          typeof input.category === 'string'
            ? input.category
            : typeof input.category,
        code: typeof input.code === 'number' ? input.code : typeof input.code,
        name: typeof input.name === 'string' ? input.name : typeof input.name,
        surface: input.surface,
      },
    },
  });

// The HTTP host uses 413 for its JSON body limit before trail dispatch.
const isOversizedHttpBody = (input: RemoteErrorInput): boolean =>
  input.surface === 'http' &&
  input.code === 413 &&
  input.category === 'validation' &&
  input.name === 'ValidationError';

/** Decode one public wire error without inventing private server state. */
export const decodeRemoteError = (input: RemoteErrorInput): TrailsError => {
  if (
    !isErrorCategory(input.category) ||
    typeof input.code !== 'number' ||
    !Number.isFinite(input.code) ||
    typeof input.message !== 'string' ||
    typeof input.name !== 'string' ||
    (input.retryable !== undefined && typeof input.retryable !== 'boolean')
  ) {
    return invalidRemoteError(input);
  }

  const expectedCode = codesByCategory[input.category][input.surface];
  if (input.code !== expectedCode && !isOversizedHttpBody(input)) {
    return new ValidationError(
      'Remote Trails error code disagrees with its category',
      {
        context: {
          expectedCode,
          reason: 'remote_error_code_mismatch',
          remoteCode: input.code,
          surface: input.surface,
        },
      }
    );
  }

  const retryable = input.retryable ?? retryableMap[input.category];
  const context = {
    remote: {
      category: input.category,
      code: input.code,
      name: input.name,
      retryable,
      retryableEvidence:
        input.retryable === undefined ? 'category-default' : 'wire',
      surface: input.surface,
    },
  } as const;

  if (input.name === 'RetryExhaustedError') {
    return new InternalError(input.message, { context });
  }

  const fixed = errorClasses.find((entry) => entry.name === input.name);
  if (fixed && fixed.category !== input.category) {
    return invalidRemoteError(input);
  }
  // Use only registered names for constructor lookup. Unknown remote names
  // remain diagnostic data, including keys inherited from Object.prototype.
  const error = deserializeError({
    category: input.category,
    context,
    message: input.message,
    name: fixed?.name ?? '',
    retryable,
  });
  return error.retryable === retryable ? error : invalidRemoteError(input);
};
