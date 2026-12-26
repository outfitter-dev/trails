import { matchesTrailPattern } from '@ontrails/core';

import { deriveLibraryApi } from './derive.js';
import type { DeriveLibraryApiOptions } from './derive.js';
import type { Topo } from './kernel.js';
import type { SurfaceLibraryOptions } from './surface.js';

const matchesAny = (trailId: string, patterns: readonly string[]): boolean =>
  patterns.some((pattern) => matchesTrailPattern(trailId, pattern));

/**
 * Hold library options to the trails a package was compiled from. The returned
 * function applies the caller's own `include` and `exclude` within that set, so
 * a caller can narrow the package but cannot add a trail to it or change which
 * trail an export name calls. A trail that lost its export name to another one
 * stays callable by id while that other trail is selected. Packages from
 * `compile()` use it.
 *
 * @example
 * const withSelection = deriveLibrarySelection(app, { include: ['user.*'] });
 * const lib = await surface(app, withSelection({ exclude: ['user.delete'] }));
 */
export const deriveLibrarySelection = (
  graph: Topo,
  selection: Pick<DeriveLibraryApiOptions, 'exclude' | 'include'>
): ((options?: SurfaceLibraryOptions) => SurfaceLibraryOptions) => {
  const { collisions, exports } = deriveLibraryApi(graph, selection);
  // A trail that lost its export name can still be called by id. It maps to the
  // trail that holds the name, because on its own it would take the name over.
  const nameHolders = new Map<string, string | undefined>(
    collisions.flatMap(({ trailIds: [holder, ...others] }) =>
      others.map((id) => [id, holder] as const)
    )
  );
  const compiledIds = [
    ...exports.map((entry) => entry.trailId),
    ...nameHolders.keys(),
  ];
  return (options = {}) => {
    const { exclude = [], include = [] } = options;
    const isKept = (id: string): boolean =>
      (include.length === 0 || matchesAny(id, include)) &&
      !matchesAny(id, exclude);
    const kept = compiledIds.filter((id) => {
      const holder = nameHolders.get(id);
      return isKept(id) && (holder === undefined || isKept(holder));
    });
    return {
      ...options,
      // An empty include list selects every trail, so exclude them instead.
      exclude: kept.length === 0 ? ['**'] : [],
      include: kept,
    };
  };
};
