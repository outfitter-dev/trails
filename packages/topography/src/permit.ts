import type { AnyTrail, PermitRequirement } from '@ontrails/core';

import type { TopoGraph, TopoGraphEntry } from './types.js';

export type DerivedPermitRequirement =
  | 'public'
  | { readonly scopes: readonly string[] };

export const derivePermitRequirement = (
  permit: PermitRequirement
): DerivedPermitRequirement =>
  permit === 'public'
    ? 'public'
    : { scopes: [...new Set(permit.scopes)].toSorted() };

export const addPermitRequirement = (
  entry: Record<string, unknown>,
  trail: AnyTrail
): void => {
  if (trail.permit !== undefined) {
    entry['permit'] = derivePermitRequirement(trail.permit);
  }
};

/**
 * Derive the sorted, deduplicated challenge scopes for one trail from its lock-entry permit fact.
 *
 * Returns an empty array when the trail is `public`, undeclared, or requires an authenticated
 * permit with no specific scopes.
 *
 * @example
 * ```ts
 * import { deriveTrailChallengeScopes } from '@ontrails/topography';
 *
 * deriveTrailChallengeScopes({ scopes: ['record:write', 'record:read'] });
 * // => ['record:read', 'record:write']
 * ```
 */
export const deriveTrailChallengeScopes = (
  permit: TopoGraphEntry['permit']
): readonly string[] =>
  permit === undefined || permit === 'public'
    ? []
    : [...new Set(permit.scopes)].toSorted();

const trailExposedOnSurface = (
  graph: TopoGraph,
  entry: TopoGraphEntry,
  surface: string
): boolean => {
  if (entry.surfaces.includes(surface)) {
    return true;
  }
  return (graph.trailheads ?? []).some(
    (trailhead) =>
      trailhead.surfaces.includes(surface) &&
      trailhead.memberIds.includes(entry.id)
  );
};

/**
 * Options for deriving `scopes_supported` from per-trail lock facts.
 */
export interface DeriveTopoGraphScopesSupportedOptions {
  readonly surface?: string | undefined;
  readonly trailIds?: ReadonlySet<string> | undefined;
}

/**
 * Derive `scopes_supported` from each trail's own lock-entry permit fact without storing an
 * aggregate scope list in `trails.lock`.
 *
 * When filtered by `surface`, includes trails recorded for that surface via `entry.surfaces`
 * or `graph.trailheads` membership in the saved graph.
 *
 * @example
 * ```ts
 * import { deriveTopoGraphScopesSupported } from '@ontrails/topography';
 *
 * const scopes = deriveTopoGraphScopesSupported(graph, { surface: 'mcp' });
 * ```
 */
export const deriveTopoGraphScopesSupported = (
  graph: TopoGraph,
  options?: DeriveTopoGraphScopesSupportedOptions
): readonly string[] => {
  const scopes = new Set<string>();
  for (const entry of graph.entries) {
    if (entry.kind !== 'trail') {
      continue;
    }
    if (options?.trailIds !== undefined && !options.trailIds.has(entry.id)) {
      continue;
    }
    if (
      options?.surface !== undefined &&
      !trailExposedOnSurface(graph, entry, options.surface)
    ) {
      continue;
    }
    for (const scope of deriveTrailChallengeScopes(entry.permit)) {
      scopes.add(scope);
    }
  }
  return [...scopes].toSorted();
};
