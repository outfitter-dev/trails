/* oxlint-disable max-classes-per-file -- package-facing error taxonomy stays co-located */
import {
  createSurfaceErrorMapper,
  isTrailsError,
  renderPublicError,
} from '@ontrails/core';
import type { ErrorCategory } from '@ontrails/core';

/** Details of the original error to keep on a library error. */
export interface LibraryErrorOptions {
  readonly cause?: Error | undefined;
  readonly originalName?: string | undefined;
}

/** Base class for package-facing errors thrown or returned by the library surface. */
export class LibraryError extends Error {
  readonly category: ErrorCategory;
  readonly originalName: string;
  readonly retryable: boolean;

  constructor(
    message: string,
    options: LibraryErrorOptions & {
      readonly category: ErrorCategory;
      readonly name: string;
      readonly retryable: boolean;
    }
  ) {
    super(message, { cause: options.cause });
    this.name = options.name;
    this.category = options.category;
    this.originalName = options.originalName ?? options.cause?.name ?? 'Error';
    this.retryable = options.retryable;
  }
}

/** Library error for a call that failed validation. */
export class LibraryValidationError extends LibraryError {
  constructor(message: string, options?: LibraryErrorOptions) {
    super(message, {
      ...options,
      category: 'validation',
      name: 'LibraryValidationError',
      retryable: false,
    });
  }
}

/**
 * Library error for a trail or entity that does not exist or is unavailable.
 */
export class LibraryNotFoundError extends LibraryError {
  constructor(message: string, options?: LibraryErrorOptions) {
    super(message, {
      ...options,
      category: 'not_found',
      name: 'LibraryNotFoundError',
      retryable: false,
    });
  }
}

/** Library error for a call that conflicts with existing state. */
export class LibraryConflictError extends LibraryError {
  constructor(message: string, options?: LibraryErrorOptions) {
    super(message, {
      ...options,
      category: 'conflict',
      name: 'LibraryConflictError',
      retryable: false,
    });
  }
}

/** Library error for a call its permit does not allow. */
export class LibraryPermissionError extends LibraryError {
  constructor(message: string, options?: LibraryErrorOptions) {
    super(message, {
      ...options,
      category: 'permission',
      name: 'LibraryPermissionError',
      retryable: false,
    });
  }
}

/** Library error for a call that ran out of time. Marked retryable. */
export class LibraryTimeoutError extends LibraryError {
  constructor(message: string, options?: LibraryErrorOptions) {
    super(message, {
      ...options,
      category: 'timeout',
      name: 'LibraryTimeoutError',
      retryable: true,
    });
  }
}

/** Library error for a call that exceeded a rate limit. Marked retryable. */
export class LibraryRateLimitError extends LibraryError {
  constructor(message: string, options?: LibraryErrorOptions) {
    super(message, {
      ...options,
      category: 'rate_limit',
      name: 'LibraryRateLimitError',
      retryable: true,
    });
  }
}

/** Library error for a network failure. Marked retryable. */
export class LibraryNetworkError extends LibraryError {
  constructor(message: string, options?: LibraryErrorOptions) {
    super(message, {
      ...options,
      category: 'network',
      name: 'LibraryNetworkError',
      retryable: true,
    });
  }
}

/**
 * Library error for a workspace that changed during the call.
 *
 * Marked retryable.
 */
export class LibraryShiftError extends LibraryError {
  constructor(message: string, options?: LibraryErrorOptions) {
    super(message, {
      ...options,
      category: 'shift',
      name: 'LibraryShiftError',
      retryable: true,
    });
  }
}

/** Library error for an internal or unrecognized failure. */
export class LibraryInternalError extends LibraryError {
  constructor(message: string, options?: LibraryErrorOptions) {
    super(message, {
      ...options,
      category: 'internal',
      name: 'LibraryInternalError',
      retryable: false,
    });
  }
}

/** Library error for a call with missing or invalid credentials. */
export class LibraryAuthError extends LibraryError {
  constructor(message: string, options?: LibraryErrorOptions) {
    super(message, {
      ...options,
      category: 'auth',
      name: 'LibraryAuthError',
      retryable: false,
    });
  }
}

/** Library error for a call that was cancelled before it finished. */
export class LibraryCancelledError extends LibraryError {
  constructor(message: string, options?: LibraryErrorOptions) {
    super(message, {
      ...options,
      category: 'cancelled',
      name: 'LibraryCancelledError',
      retryable: false,
    });
  }
}

const libraryErrorClasses = {
  auth: LibraryAuthError,
  cancelled: LibraryCancelledError,
  conflict: LibraryConflictError,
  internal: LibraryInternalError,
  network: LibraryNetworkError,
  not_found: LibraryNotFoundError,
  permission: LibraryPermissionError,
  rate_limit: LibraryRateLimitError,
  shift: LibraryShiftError,
  timeout: LibraryTimeoutError,
  validation: LibraryValidationError,
} as const;

const mapLibraryErrorClass = createSurfaceErrorMapper(libraryErrorClasses);

/**
 * Convert any error to the library error class for its category.
 *
 * Returns a `LibraryError` unchanged and wraps errors from outside the Trails
 * taxonomy in `LibraryInternalError`.
 */
export const toLibraryError = (error: Error): LibraryError => {
  if (error instanceof LibraryError) {
    return error;
  }

  const rendering = renderPublicError(error);
  if (!isTrailsError(error)) {
    return new LibraryInternalError(rendering.message, {
      cause: error,
      originalName: error.name || 'Error',
    });
  }

  const ErrorClass = mapLibraryErrorClass(error);
  return new ErrorClass(rendering.message, {
    cause: error,
    originalName: error.name,
  });
};
