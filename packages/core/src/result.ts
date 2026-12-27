// oxlint-disable max-classes-per-file -- Ok and Err are the two halves of Result.

/**
 * A type-safe Result monad for representing success/failure without exceptions.
 */

import { InternalError, ValidationError } from './errors.js';

/**
 * Names of the accessors found on `Ok` or `Err`. Warden reads this list.
 */
export const resultAccessorNames = [
  'error',
  'flatMap',
  'isErr',
  'isOk',
  'map',
  'mapErr',
  'match',
  'unwrap',
  'unwrapOr',
  'value',
] as const satisfies readonly (
  | keyof Ok<unknown, unknown>
  | keyof Err<unknown>
)[];

/** Name of a property or method found on a `Result`. */
export type ResultAccessorName = (typeof resultAccessorNames)[number];

class Ok<T, E> {
  readonly value: T;

  constructor(value: T) {
    this.value = value;
  }

  // oxlint-disable-next-line class-methods-use-this -- type guard for Result discriminated union
  isOk(): this is Ok<T, E> {
    return true;
  }

  // oxlint-disable-next-line class-methods-use-this -- type guard for Result discriminated union
  isErr(): this is Err<E> {
    return false;
  }

  map<U>(fn: (value: T) => U): Result<U, E> {
    return new Ok(fn(this.value));
  }

  flatMap<U, F = E>(fn: (value: T) => Result<U, F>): Result<U, E | F> {
    return fn(this.value);
  }

  mapErr<F>(_fn: (error: E) => F): Result<T, F> {
    return new Ok(this.value);
  }

  match<U>(handlers: { ok: (value: T) => U; err: (error: E) => U }): U {
    return handlers.ok(this.value);
  }

  unwrap(): T {
    return this.value;
  }

  unwrapOr(_fallback: T): T {
    return this.value;
  }
}

// oxlint-disable-next-line max-classes-per-file -- Result monad requires paired Ok/Err classes
class Err<E> {
  readonly error: E;

  constructor(error: E) {
    this.error = error;
  }

  // oxlint-disable-next-line class-methods-use-this -- type guard for Result discriminated union
  isOk(): this is Ok<never, E> {
    return false;
  }

  // oxlint-disable-next-line class-methods-use-this -- type guard for Result discriminated union
  isErr(): this is Err<E> {
    return true;
  }

  map<U>(_fn: (value: never) => U): Result<U, E> {
    return new Err(this.error);
  }

  flatMap<U, F = E>(_fn: (value: never) => Result<U, F>): Result<U, E | F> {
    return new Err(this.error);
  }

  mapErr<F>(fn: (error: E) => F): Result<never, F> {
    return new Err(fn(this.error));
  }

  match<U>(handlers: { ok: (value: never) => U; err: (error: E) => U }): U {
    return handlers.err(this.error);
  }

  unwrap(): never {
    throw this.error instanceof Error
      ? this.error
      : new Error(String(this.error));
  }

  // oxlint-disable-next-line class-methods-use-this -- symmetric API with Ok.unwrapOr
  unwrapOr<T>(fallback: T): T {
    return fallback;
  }
}

/** Outcome of an operation, either a success value or an error. */
// oxlint-disable-next-line no-redeclare -- Result is a type and its constructors under one name.
export type Result<T, E = Error> = Ok<T, E> | Err<E>;

type ResultValue<R> = R extends Ok<infer T, unknown> ? T : never;
type ResultError<R> =
  R extends Ok<unknown, infer E> ? E : R extends Err<infer E> ? E : never;
type CombinedValues<
  T extends readonly Result<unknown, unknown>[],
  Value = ResultValue<T[number]>,
> = T extends readonly Result<unknown, unknown>[]
  ? T[number][] extends T
    ? Value[]
    : { [K in keyof T]: ResultValue<T[K]> }
  : never;

/**
 * Collect all success values, or return the first error in input order.
 *
 * Tuple positions and readonly/mutable tuple modifiers are preserved; ordinary
 * arrays produce mutable value arrays. Error types are unioned across inputs.
 * This synchronous aggregation does not execute trails or await promises.
 * Await batch `ctx.compose()` first: it owns execution and settles every branch
 * before combination, even when a branch fails.
 *
 * @example
 * ```ts
 * const results = await ctx.compose([[loadProfile, { userId }], [loadOrders, { userId }]] as const);
 * const combined = Result.combine(results);
 * // Result<readonly [Profile, Order[]], Error>
 * ```
 */
function combine<T extends readonly Result<unknown, unknown>[]>(
  results: T
): Result<CombinedValues<T>, ResultError<T[number]>>;
function combine<T, E>(results: readonly Result<T, E>[]): Result<T[], E>;
function combine(
  results: readonly Result<unknown, unknown>[]
): Result<unknown[], unknown> {
  const values: unknown[] = [];
  for (const result of results) {
    if (result.isErr()) {
      return new Err(result.error);
    }
    values.push(result.value);
  }
  return new Ok(values);
}

/** Constructors and helpers that produce a `Result`. */
export const Result = {
  combine,

  err<E>(error: E): Err<E> {
    return new Err(error);
  },

  /**
   * Wrap a fetch call in a Result, mapping failures to TrailsError subclasses.
   *
   * Network errors become NetworkError. Abort signals become CancelledError.
   * HTTP error status codes map to the appropriate error category. The ones
   * that ask the caller to try again (408, 429, 502, 503 and 504) map to a
   * retryable class.
   */
  async fromFetch(
    input: string | URL | Request,
    init?: RequestInit
  ): Promise<Result<Response, Error>> {
    // Lazy import avoids a circular dependency (fetch.ts imports Result)
    const { fromFetch: fetchImpl } = await import('./fetch.js');
    return fetchImpl(input, init);
  },

  /**
   * Parse a JSON string, returning a Result instead of throwing.
   */
  fromJson(json: string): Result<unknown, ValidationError> {
    try {
      return new Ok(JSON.parse(json) as unknown);
    } catch (error) {
      return new Err(
        new ValidationError('Invalid JSON', {
          cause: error instanceof Error ? error : new Error(String(error)),
          context: { input: json.slice(0, 200) },
        })
      );
    }
  },

  ok<T = void>(value?: T): Result<T, never> {
    return new Ok(value as T);
  },

  /**
   * Stringify a value to JSON, returning a Result. Handles circular references.
   */
  toJson(value: unknown): Result<string, InternalError> {
    try {
      // Track the current ancestor chain, not every object ever visited.
      // This allows shared references in a DAG while still detecting cycles.
      const stack: unknown[] = [];
      const keys: string[] = [];

      const json = JSON.stringify(value, function json(key, val: unknown) {
        if (stack.length > 0) {
          // `this` is the object that contains `key`. Trim the stack back
          // to `this` so we only track the current ancestor path.
          const thisIndex = stack.lastIndexOf(this as unknown);
          stack.splice(thisIndex + 1);
          keys.splice(thisIndex);
        }

        if (typeof val === 'object' && val !== null) {
          if (stack.includes(val)) {
            return '[Circular]';
          }
          stack.push(val);
          keys.push(key);
        }
        return val;
      });

      if (json === undefined) {
        return new Err(
          new InternalError('Value is not JSON-serializable', {
            context: { type: typeof value },
          })
        );
      }
      return new Ok(json);
    } catch (error) {
      return new Err(
        new InternalError('Failed to stringify value', {
          cause: error instanceof Error ? error : new Error(String(error)),
        })
      );
    }
  },
} as const;
