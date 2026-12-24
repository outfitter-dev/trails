import type { AnySignal, Signal } from './signal.js';

/**
 * Token that links a store-derived signal to its final ID, known once a
 * resource binds the store.
 */
export interface LateBoundSignalRef {
  readonly kind: 'store-derived';
  readonly token: string;
}

/** Token and display ID read back from a late-bound signal marker string. */
export interface LateBoundSignalMarker {
  readonly displayId: string;
  readonly token: string;
}

const LATE_BOUND_SIGNAL_REF = Symbol('trails.late-bound-signal-ref');
const LATE_BOUND_SIGNAL_BOUND = Symbol('trails.late-bound-signal-bound');
const LATE_BOUND_SIGNAL_MARKER_PREFIX = '@@trails:late-bound-signal-ref:';

const defineLateBoundSignalRef = <T extends object>(
  value: T,
  ref: LateBoundSignalRef
): T => {
  Object.defineProperty(value, LATE_BOUND_SIGNAL_REF, {
    configurable: false,
    enumerable: false,
    value: ref,
    writable: false,
  });
  return value;
};

const defineLateBoundSignalBound = <T extends object>(value: T): T => {
  Object.defineProperty(value, LATE_BOUND_SIGNAL_BOUND, {
    configurable: false,
    enumerable: false,
    value: true,
    writable: false,
  });
  return value;
};

export const isBoundLateBoundSignal = (
  signal: Pick<AnySignal, 'id'> | undefined
): boolean =>
  signal !== undefined &&
  (signal as Record<PropertyKey, unknown>)[LATE_BOUND_SIGNAL_BOUND] === true;

/**
 * Return the late-bound reference a signal carries, or `undefined` when it has
 * none.
 */
export const getLateBoundSignalRef = (
  signal: Pick<AnySignal, 'id'> | undefined
): LateBoundSignalRef | undefined =>
  signal === undefined
    ? undefined
    : ((signal as Record<PropertyKey, unknown>)[LATE_BOUND_SIGNAL_REF] as
        | LateBoundSignalRef
        | undefined);

/** Return a frozen copy of a signal that carries a late-bound reference. */
export const attachLateBoundSignalRef = <T>(
  signal: Signal<T>,
  ref: LateBoundSignalRef
): Signal<T> =>
  Object.freeze(
    defineLateBoundSignalRef(
      {
        ...signal,
      },
      ref
    )
  ) as Signal<T>;

/**
 * Return a frozen copy of a signal under a new ID. A copy of a late-bound
 * signal keeps its reference and counts as bound, so trails use the new ID as
 * is.
 */
export const cloneSignalWithId = <T>(
  signal: Signal<T>,
  id: string
): Signal<T> => {
  const clone = {
    ...signal,
    id,
  };
  const ref = getLateBoundSignalRef(signal);
  return Object.freeze(
    ref
      ? defineLateBoundSignalBound(defineLateBoundSignalRef(clone, ref))
      : clone
  ) as Signal<T>;
};

/**
 * Build the placeholder string a trail holds until `topo()` finds the final
 * signal ID.
 */
export const createLateBoundSignalMarker = (
  ref: LateBoundSignalRef,
  displayId: string
): string =>
  `${LATE_BOUND_SIGNAL_MARKER_PREFIX}${encodeURIComponent(ref.token)}:${displayId}`;

/**
 * Read the token and display ID from a late-bound signal marker string. Returns
 * `null` for any other string.
 */
export const parseLateBoundSignalMarker = (
  value: string
): LateBoundSignalMarker | null => {
  if (!value.startsWith(LATE_BOUND_SIGNAL_MARKER_PREFIX)) {
    return null;
  }

  const remainder = value.slice(LATE_BOUND_SIGNAL_MARKER_PREFIX.length);
  const separator = remainder.indexOf(':');
  if (separator <= 0 || separator === remainder.length - 1) {
    return null;
  }

  try {
    const token = decodeURIComponent(remainder.slice(0, separator));
    return token.length === 0
      ? null
      : { displayId: remainder.slice(separator + 1), token };
  } catch {
    return null;
  }
};
