import type { z } from 'zod';

import type { AnySignal } from './signal.js';

/** Activation source kinds that Trails supports. */
export const activationSourceKinds = Object.freeze([
  'queue',
  'signal',
  'schedule',
  'webhook',
] as const);

/** One of the activation source kinds that Trails supports. */
export type BuiltinActivationSourceKind =
  (typeof activationSourceKinds)[number];

/**
 * Kind name on an activation source.
 *
 * Any string type-checks, but topo validation rejects kinds outside
 * `activationSourceKinds`.
 */
export type ActivationSourceKind = string;

/**
 * ID of a source that delivers work, such as a schedule, webhook or queue.
 *
 * The ID starts with the kind, because the delivery mechanism is part of what
 * the source is. A signal names something that happened, so its ID has no kind.
 *
 * @example
 * ```ts
 * import type { ActivationSourceId } from '@ontrails/core';
 *
 * const id: ActivationSourceId<'schedule'> = 'schedule.billing.reconcile';
 * ```
 */
export type ActivationSourceId<
  TKind extends Exclude<BuiltinActivationSourceKind, 'signal'>,
> = `${TKind}.${string}`;

/** Metadata an author attaches to an activation source or an `on` entry. */
export type ActivationSourceMeta = Readonly<Record<string, unknown>>;

export type ActivationSourceParse<TPayload = unknown> =
  | z.ZodType<TPayload>
  | {
      readonly output?: z.ZodType<TPayload> | undefined;
    };

/** Declaration of something that can activate a trail, such as a schedule. */
export interface ActivationSource {
  readonly id: string;
  readonly kind: ActivationSourceKind;
  readonly cron?: string | undefined;
  readonly input?: unknown;
  readonly meta?: ActivationSourceMeta | undefined;
  readonly method?: string | undefined;
  readonly parse?: ActivationSourceParse | undefined;
  readonly path?: string | undefined;
  readonly payload?: z.ZodType<unknown> | undefined;
  readonly queue?: string | undefined;
  readonly timezone?: string | undefined;
  readonly verify?: unknown;
}

/** Sample payload or input for a `where` filter, and whether it should pass. */
export interface ActivationWhereExample {
  readonly input?: unknown;
  readonly on: boolean;
  readonly payload?: unknown;
}

/* oxlint-disable no-explicit-any -- contextual predicate authoring needs source-specific payload inference; unknown would make inline predicates unusable until a helper API exists. */
/** Function that decides from the source payload whether to run the trail. */
export type ActivationWherePredicate<TPayload = any> = (
  payload: TPayload
) => boolean | Promise<boolean>;

/** Object form of a `where` filter, with a predicate and optional examples. */
export interface ActivationWhere<TPayload = any> {
  readonly examples?: readonly ActivationWhereExample[] | undefined;
  readonly predicate: ActivationWherePredicate<TPayload>;
}

/** A `where` filter, written as a predicate or as an object that holds one. */
export type ActivationWhereSpec<TPayload = any> =
  | ActivationWhere<TPayload>
  | ActivationWherePredicate<TPayload>;

/** Reference to a source in `on`: a signal ID, a signal or a source object. */
export type ActivationSourceRef = string | AnySignal | ActivationSource;

/** An `on` entry that adds metadata or a `where` filter to a source. */
export interface ActivationEntrySpec {
  readonly source: ActivationSourceRef;
  readonly meta?: ActivationSourceMeta | undefined;
  readonly where?: ActivationWhereSpec | undefined;
}

/** An `on` entry after `trail()` has resolved its source to an object. */
export interface ActivationEntry {
  readonly source: ActivationSource;
  readonly meta?: ActivationSourceMeta | undefined;
  readonly where?: ActivationWhereSpec | undefined;
}

/**
 * Return the predicate from either form of a `where` filter.
 *
 * Returns undefined when there is no filter.
 */
export const getActivationWherePredicate = (
  where: ActivationWhereSpec | undefined
): ActivationWherePredicate | undefined =>
  typeof where === 'function' ? where : where?.predicate;

/** Check whether Trails supports an activation source kind. */
export const isKnownActivationSourceKind = (
  kind: string
): kind is BuiltinActivationSourceKind =>
  (activationSourceKinds as readonly string[]).includes(kind);

/**
 * Check whether a value is an `on` entry that wraps a source.
 *
 * Only tests that the value is an object with a `source` key.
 */
export const isActivationEntrySpec = (
  value: unknown
): value is ActivationEntrySpec =>
  typeof value === 'object' && value !== null && 'source' in value;

/**
 * Check whether a value looks like an activation source.
 *
 * Only tests that the value is an object with `id` and `kind` keys.
 */
export const isActivationSource = (value: unknown): value is ActivationSource =>
  typeof value === 'object' &&
  value !== null &&
  'id' in value &&
  'kind' in value;
