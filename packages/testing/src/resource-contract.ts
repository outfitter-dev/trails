import { Result } from '@ontrails/core';
import type { AnyResource } from '@ontrails/core';

import { assertFullMatch, assertPartialMatch, expectOk } from './assertions.js';

type InstanceOf<R extends AnyResource> = ReturnType<R['from']>;

// `never[]` accepts every parameter list, so this matches any method.
type Method = (...args: never[]) => unknown;

type MethodName<T> = {
  [K in keyof T]-?: T[K] extends Method ? K : never;
}[keyof T] &
  string;

type MethodArgs<F> = F extends (...args: infer A) => unknown ? A : never;

type CallTo<T, K extends keyof T> =
  [] extends MethodArgs<T[K]>
    ? { readonly args?: MethodArgs<T[K]> | undefined; readonly method: K }
    : { readonly args: MethodArgs<T[K]>; readonly method: K };

/** One method call on a resource instance: its name and its arguments. */
export type ResourceContractCall<T> = {
  [K in MethodName<T>]: CallTo<T, K>;
}[MethodName<T>];

/**
 * One authored case: a method call and what must come of it, as data.
 *
 * A method may return its value, a promise or a `Result`, and may fail by
 * throwing or with `Result.err()`. The case reads the same for all of them.
 * With none of `error`, `expected` and `expectedMatch`, the call must succeed.
 */
export type ResourceContractExample<T> = ResourceContractCall<T> & {
  /** Calls that set the instance up first. Each must succeed. */
  readonly before?: readonly ResourceContractCall<T>[] | undefined;
  /** Name of the error class that the call must fail with. */
  readonly error?: string | undefined;
  /** The whole value the call must return. */
  readonly expected?: unknown;
  /** Part of the value the call must return. */
  readonly expectedMatch?: unknown;
  /**
   * Paths to leave out when comparing with `expected`, for values that differ
   * on every run: `id`, `owner.createdAt`. `*` stands for every array item, map
   * entry or object key, as in `*.id`.
   */
  readonly ignore?: readonly string[] | undefined;
  readonly name: string;
};

/** An instance for one case, and how to clean up after it. */
export interface ResourceContractSubject<T> {
  readonly dispose?: (() => void | Promise<void>) | undefined;
  readonly instance: T;
}

/** What `createResourceContractCases` runs its cases against. */
export interface ResourceContractOptions<T> {
  /**
   * Build the instance for each case. Without it, each case gets a new
   * `mock()`. The real `create` never runs unless this calls it.
   */
  readonly createSubject?:
    | (() => ResourceContractSubject<T> | Promise<ResourceContractSubject<T>>)
    | undefined;
}

/** A case for the caller's test runner and timeout policy. */
export interface ResourceContractCase {
  readonly check: () => Promise<void>;
  readonly name: string;
}

interface AnyCall {
  readonly args?: readonly unknown[] | undefined;
  readonly method: string;
}

const isResult = (value: unknown): value is Result<unknown, Error> =>
  typeof value === 'object' &&
  value !== null &&
  'isOk' in value &&
  typeof value.isOk === 'function' &&
  'isErr' in value &&
  typeof value.isErr === 'function';

const errorFromUnknown = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

/** Make one call, and read its outcome the same way however it is reported. */
const callMethod = async (
  instance: unknown,
  call: AnyCall
): Promise<Result<unknown, Error>> => {
  const method = (instance as Record<string, unknown>)[call.method];
  if (typeof method !== 'function') {
    throw new TypeError(`The instance has no method "${call.method}".`);
  }
  try {
    const value: unknown = await method.apply(instance, [...(call.args ?? [])]);
    return isResult(value) ? value : Result.ok(value);
  } catch (error) {
    return Result.err(errorFromUnknown(error));
  }
};

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

/**
 * Copy a value without what the paths name. All paths apply to the original
 * value, so leaving out one array item does not renumber the others. Values
 * other than arrays, maps and plain objects stay whole, so a path can never
 * empty one out by accident.
 */
const omitPaths = (
  value: unknown,
  paths: readonly (readonly string[])[]
): unknown => {
  if (paths.length === 0) {
    return value;
  }
  const omitEntries = <K>(entries: Iterable<[K, unknown]>): [K, unknown][] =>
    [...entries].flatMap(([key, item]): [K, unknown][] => {
      const below = paths
        .filter(([segment]) => segment === '*' || segment === String(key))
        .map(([, ...rest]) => rest);
      return below.some((rest) => rest.length === 0)
        ? []
        : [[key, omitPaths(item, below)]];
    });
  if (Array.isArray(value)) {
    return omitEntries(value.entries()).map(([, item]) => item);
  }
  if (value instanceof Map) {
    return new Map(omitEntries(value));
  }
  return isPlainObject(value)
    ? Object.fromEntries(omitEntries(Object.entries(value)))
    : value;
};

const assertFailedWith = (
  outcome: Result<unknown, Error>,
  expected: string
): void => {
  if (outcome.isOk()) {
    throw new Error(`Expected ${expected}, but the call succeeded.`);
  }
  const { error } = outcome;
  if (error.name !== expected && error.constructor.name !== expected) {
    throw new Error(`Expected ${expected}, received ${error.name}.`, {
      cause: error,
    });
  }
};

const assertOutcome = <T>(
  outcome: Result<unknown, Error>,
  example: ResourceContractExample<T>
): void => {
  if (example.error !== undefined) {
    assertFailedWith(outcome, example.error);
    return;
  }
  const value = expectOk(outcome);
  // Present counts, so that a case can expect `undefined`.
  if ('expected' in example) {
    const ignore = (example.ignore ?? []).map((path) => path.split('.'));
    assertFullMatch(
      Result.ok(omitPaths(value, ignore)),
      omitPaths(example.expected, ignore)
    );
  }
  if (example.expectedMatch !== undefined) {
    assertPartialMatch(outcome, example.expectedMatch);
  }
};

const mockSubject = async <R extends AnyResource>(
  resource: R
): Promise<ResourceContractSubject<InstanceOf<R>>> => {
  if (resource.mock === undefined) {
    throw new Error(
      `Resource "${resource.id}" has no mock. Pass \`createSubject\` to say what its contract cases run against.`
    );
  }
  return { instance: (await resource.mock()) as InstanceOf<R> };
};

/**
 * Turn authored examples of a resource's behavior into cases that run
 * unchanged against its mock and its real instance. A mock that passes the
 * cases the real resource passes can stand in for it.
 *
 * Cases run against `mock()` unless `createSubject` supplies another instance.
 *
 * @example
 * ```typescript
 * const examples: readonly ResourceContractExample<NoteStore>[] = [
 *   { expected: [], method: 'list', name: 'starts empty' },
 *   {
 *     before: [{ args: ['hello'], method: 'add' }],
 *     expected: [{ text: 'hello' }],
 *     ignore: ['*.id'],
 *     method: 'list',
 *     name: 'lists what was added',
 *   },
 * ];
 *
 * for (const { check, name } of createResourceContractCases(notes, examples)) {
 *   test(name, check);
 * }
 * ```
 */
export const createResourceContractCases = <R extends AnyResource>(
  resource: R,
  examples: readonly ResourceContractExample<InstanceOf<R>>[],
  options: ResourceContractOptions<InstanceOf<R>> = {}
): readonly ResourceContractCase[] => {
  const createSubject = options.createSubject ?? (() => mockSubject(resource));
  return examples.map((example) => ({
    check: async () => {
      const { dispose, instance } = await createSubject();
      try {
        for (const call of example.before ?? []) {
          expectOk(await callMethod(instance, call));
        }
        assertOutcome(await callMethod(instance, example), example);
      } finally {
        await dispose?.();
      }
    },
    name: `${resource.id}: ${example.name}`,
  }));
};
