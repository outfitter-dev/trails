/**
 * Signal — a named payload schema with optional provenance meta.
 */

import type { z } from 'zod';

const formatExampleIssues = (issues: readonly z.core.$ZodIssue[]): string =>
  issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '<root>';
      return `${path}: ${issue.message}`;
    })
    .join('; ');

const assertSignalExamples = <T>(
  id: string,
  payload: z.ZodType<T>,
  examples: readonly T[]
): void => {
  for (const [index, example] of examples.entries()) {
    const parsed = payload.safeParse(example);
    if (!parsed.success) {
      throw new TypeError(
        `signal("${id}") example ${index} is invalid: ${formatExampleIssues(parsed.error.issues)}`
      );
    }
  }
};

// ---------------------------------------------------------------------------
// Spec (input to the factory)
// ---------------------------------------------------------------------------

/** Payload schema and descriptive fields passed to `signal()`. */
export interface SignalSpec<T> {
  readonly payload: z.ZodType<T>;
  readonly description?: string | undefined;
  /** Example payloads validated against the signal payload schema. */
  readonly examples?: readonly T[] | undefined;
  readonly meta?: Readonly<Record<string, unknown>> | undefined;
  /** Trail IDs that produce this signal (e.g. the trails it originates from). */
  readonly from?: readonly string[] | undefined;
  /** Reserved for future signal-specific design; trail versioning is trail-only. */
  readonly version?: never;
}

// ---------------------------------------------------------------------------
// Shape (output of the factory)
// ---------------------------------------------------------------------------

/** A named event payload schema that trails can fire and activate on. */
export interface Signal<T> {
  readonly id: string;
  readonly kind: 'signal';
  readonly payload: z.ZodType<T>;
  readonly description?: string | undefined;
  /** Example payloads validated against the signal payload schema. */
  readonly examples?: readonly T[] | undefined;
  readonly meta?: Readonly<Record<string, unknown>> | undefined;
  /** Trail IDs that produce this signal (e.g. the trails it originates from). */
  readonly from?: readonly string[] | undefined;
}

/** Rejects a `signal.` prefix. The other branch is the text of the type error. */
type DomainEventId<TId extends string> = TId extends `signal.${string}`
  ? 'Name the event, without a signal. prefix'
  : TId;

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Create a signal definition.
 *
 * A signal is a named payload schema describing something that happened.
 * Returns a frozen object with `kind: "signal"` and all spec fields.
 *
 * The ID names the event, without a `signal.` prefix. The compiler rejects the
 * prefix when it infers the payload type. In `signal<Payload>('signal.x', ...)`
 * it does not check the ID, and Warden reports the prefix instead.
 *
 * @example
 * ```ts
 * import { signal } from '@ontrails/core';
 * import { z } from 'zod';
 *
 * const bookingConfirmed = signal('booking.confirmed', {
 *   payload: z.object({ bookingId: z.string() }),
 * });
 * ```
 */
export function signal<T, TId extends string = string>(
  id: DomainEventId<TId>,
  spec: SignalSpec<T>
): Signal<T>;
export function signal<T, TId extends string = string>(
  spec: SignalSpec<T> & { readonly id: DomainEventId<TId> }
): Signal<T>;
export function signal<T>(
  idOrSpec: string | (SignalSpec<T> & { readonly id: string }),
  maybeSpec?: SignalSpec<T>
): Signal<T> {
  const resolvedId = typeof idOrSpec === 'string' ? idOrSpec : idOrSpec.id;
  // oxlint-disable-next-line no-non-null-assertion -- overload guarantees maybeSpec when idOrSpec is string
  const resolvedSpec = typeof idOrSpec === 'string' ? maybeSpec! : idOrSpec;
  if (resolvedSpec.examples !== undefined) {
    assertSignalExamples(
      resolvedId,
      resolvedSpec.payload,
      resolvedSpec.examples
    );
  }
  return Object.freeze({
    description: resolvedSpec.description,
    examples: resolvedSpec.examples
      ? Object.freeze([...resolvedSpec.examples])
      : undefined,
    from: resolvedSpec.from ? Object.freeze([...resolvedSpec.from]) : undefined,
    id: resolvedId,
    kind: 'signal' as const,
    meta: resolvedSpec.meta,
    payload: resolvedSpec.payload,
  });
}

/** Existential type for heterogeneous signal collections */
export type AnySignal = Signal<unknown>;
