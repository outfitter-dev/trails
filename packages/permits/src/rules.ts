import type {
  DiagnosticSeverity,
  RuleDiagnosticBase,
  Trail,
} from '@ontrails/core';

import { composeScopeCoverage } from './compose-scopes.js';

// ---------------------------------------------------------------------------
// Diagnostic type
// ---------------------------------------------------------------------------

/** Severity levels for a permit governance finding. */
export type PermitDiagnosticSeverity = DiagnosticSeverity;

/** A single governance finding from a permit rule. */
export interface PermitDiagnostic extends RuleDiagnosticBase {
  readonly trailId: string;
  readonly rule: string;
  readonly severity: PermitDiagnosticSeverity;
  readonly message: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type AnyTrail = Trail<unknown, unknown, unknown>;
type Rule = (trails: readonly AnyTrail[]) => readonly PermitDiagnostic[];

/** Check whether a trail has any permit declaration (scopes object or 'public'). */
const hasPermit = (t: AnyTrail): boolean => t.permit !== undefined;

/** Extract scopes from a trail's permit declaration, or empty array. */
const getScopes = (t: AnyTrail): readonly string[] => {
  if (t.permit !== undefined && t.permit !== 'public') {
    return t.permit.scopes;
  }
  return [];
};

// ---------------------------------------------------------------------------
// Rule: destroyWithoutPermit
// ---------------------------------------------------------------------------

/**
 * Destructive trails without a real permit declaration are a governance failure.
 *
 * Reports an error for every trail with `intent: 'destroy'` that has no
 * `permit` field or explicitly opts out with `permit: 'public'`.
 */
export const destroyWithoutPermit: Rule = (trails) =>
  trails
    .filter(
      (t) => t.intent === 'destroy' && (!hasPermit(t) || t.permit === 'public')
    )
    .map((t) => ({
      message:
        t.permit === 'public'
          ? `Trail "${t.id}" has intent 'destroy' but declares permit: 'public', so anyone may run it. Require scopes instead`
          : `Trail "${t.id}" has intent 'destroy' but no permit declaration`,
      rule: 'destroyWithoutPermit',
      severity: 'error' as const,
      trailId: t.id,
    }));

// ---------------------------------------------------------------------------
// Rule: writeWithoutPermit
// ---------------------------------------------------------------------------

/**
 * Write trails without a permit declaration get a warning.
 *
 * Trails with `intent: 'write'` (or no intent, which defaults to write) that
 * lack a permit are flagged unless `permit: 'public'` is explicitly set.
 */
export const writeWithoutPermit: Rule = (trails) =>
  trails
    .filter(
      (t) => (t.intent === 'write' || t.intent === undefined) && !hasPermit(t)
    )
    .map((t) => ({
      message: `Trail "${t.id}" has write intent but no permit declaration`,
      rule: 'writeWithoutPermit',
      severity: 'warn' as const,
      trailId: t.id,
    }));

// ---------------------------------------------------------------------------
// Rule: scopeNamingConsistency
// ---------------------------------------------------------------------------

/** Returns true when a scope follows the `entity:action` convention. */
const isValidScopeFormat = (scope: string): boolean => {
  const parts = scope.split(':');
  return (
    parts.length === 2 &&
    (parts[0]?.length ?? 0) > 0 &&
    (parts[1]?.length ?? 0) > 0
  );
};

/**
 * Warns for scopes that don't follow the `entity:action` convention.
 *
 * A valid scope contains exactly one colon separating a non-empty entity
 * and a non-empty action.
 */
export const scopeNamingConsistency: Rule = (trails) =>
  trails.flatMap((t) =>
    getScopes(t)
      .filter((scope) => !isValidScopeFormat(scope))
      .map((scope) => ({
        message: `Scope "${scope}" on trail "${t.id}" does not follow entity:action convention`,
        rule: 'scopeNamingConsistency',
        severity: 'warn' as const,
        trailId: t.id,
      }))
  );

// ---------------------------------------------------------------------------
// Rule: orphanScopeDetection
// ---------------------------------------------------------------------------

/** Build a map of scope -> set of trail IDs that declare it. */
const buildScopeMap = (
  trails: readonly AnyTrail[]
): ReadonlyMap<string, ReadonlySet<string>> => {
  const map = new Map<string, Set<string>>();
  for (const t of trails) {
    for (const scope of getScopes(t)) {
      const existing = map.get(scope);
      if (existing) {
        existing.add(t.id);
      } else {
        map.set(scope, new Set([t.id]));
      }
    }
  }
  return map;
};

/**
 * Action words that scopes commonly end with. A misspelling of one is a likely
 * typo even when no trail in the topo spells it correctly.
 */
const COMMON_SCOPE_ACTIONS = [
  'admin',
  'create',
  'delete',
  'manage',
  'read',
  'remove',
  'update',
  'write',
] as const;

/** Shorter words differ by one letter too often for that to mean anything. */
const MIN_NEAR_MISS_LENGTH = 4;
/** `lint` and `list` are both words, so a changed letter needs a longer one. */
const MIN_SUBSTITUTION_LENGTH = 6;

const commonPrefixLength = (left: string, right: string): number => {
  let index = 0;
  while (index < left.length && left[index] === right[index]) {
    index += 1;
  }
  return index;
};

/** True when one added, missing, swapped or changed letter separates two words. */
const isNearMiss = (left: string, right: string): boolean => {
  const [short, long] =
    left.length <= right.length ? [left, right] : [right, left];
  if (short === long || short.length < MIN_NEAR_MISS_LENGTH) {
    return false;
  }
  const start = commonPrefixLength(short, long);
  if (long.length - short.length === 1) {
    return short.slice(start) === long.slice(start + 1);
  }
  if (long.length !== short.length) {
    return false;
  }
  if (short.slice(start + 1) === long.slice(start + 1)) {
    return short.length >= MIN_SUBSTITUTION_LENGTH;
  }
  return (
    short[start] === long[start + 1] &&
    short[start + 1] === long[start] &&
    short.slice(start + 2) === long.slice(start + 2)
  );
};

/** True when two scopes match except for a near miss in one `:` segment. */
const isNearMissScope = (left: string, right: string): boolean => {
  const leftParts = left.split(':');
  const rightParts = right.split(':');
  if (leftParts.length !== rightParts.length) {
    return false;
  }
  const different = leftParts.flatMap((part, index) => {
    const other = rightParts[index];
    return other === undefined || other === part
      ? []
      : [[part, other] as const];
  });
  const [only] = different;
  return (
    different.length === 1 && only !== undefined && isNearMiss(only[0], only[1])
  );
};

const scopeAction = (scope: string): string =>
  scope.slice(scope.lastIndexOf(':') + 1);

const hasCommonAction = (scope: string): boolean =>
  COMMON_SCOPE_ACTIONS.some((action) => action === scopeAction(scope));

/** The common spelling of a scope whose action looks misspelled. */
const deriveCommonSpelling = (scope: string): string | undefined => {
  const action = scopeAction(scope);
  if (action === scope || hasCommonAction(scope)) {
    return undefined;
  }
  const intended = COMMON_SCOPE_ACTIONS.find((candidate) =>
    isNearMiss(action, candidate)
  );
  return intended === undefined
    ? undefined
    : `${scope.slice(0, -action.length)}${intended}`;
};

/**
 * Warns for a scope that looks like a misspelling, such as `user:wirte`.
 *
 * Reports a scope that only one trail requires when it is one letter away from
 * another scope in the topo, or when its action is one letter away from a
 * common one such as `write`. When two such scopes resemble each other, the
 * one declared later is reported, unless only the earlier one has an uncommon
 * action.
 */
export const orphanScopeDetection: Rule = (trails) => {
  const scopes = [...buildScopeMap(trails)];
  return scopes.flatMap(([scope, ids], index) => {
    const [trailId] = ids;
    if (trailId === undefined || ids.size !== 1) {
      return [];
    }
    const resembled = scopes.find(([other, otherIds], otherIndex) => {
      if (!isNearMissScope(scope, other)) {
        return false;
      }
      if (otherIds.size > 1) {
        return true;
      }
      return hasCommonAction(scope) === hasCommonAction(other)
        ? otherIndex < index
        : hasCommonAction(other);
    });
    const intended = resembled?.[0] ?? deriveCommonSpelling(scope);
    return intended === undefined
      ? []
      : [
          {
            message: `Scope "${scope}" on trail "${trailId}" looks like a misspelling of "${intended}"`,
            rule: 'orphanScopeDetection',
            severity: 'warn' as const,
            trailId,
          },
        ];
  });
};

// ---------------------------------------------------------------------------
// Top-level validator
// ---------------------------------------------------------------------------

const allRules: readonly Rule[] = [
  destroyWithoutPermit,
  writeWithoutPermit,
  scopeNamingConsistency,
  orphanScopeDetection,
  composeScopeCoverage,
];

/**
 * Run all permit governance rules against a set of trails.
 *
 * Returns a flat array of diagnostics from every rule. An empty array
 * means the topo passes all permit governance checks.
 */
export const validatePermits = (
  trails: readonly Trail<unknown, unknown, unknown>[]
): readonly PermitDiagnostic[] => allRules.flatMap((rule) => rule(trails));
