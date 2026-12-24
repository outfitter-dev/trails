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
 * trail an export name calls. Packages from `compile()` use it.
 *
 * @example
 * const withSelection = deriveLibrarySelection(app, { include: ['user.*'] });
 * const lib = await surface(app, withSelection({ exclude: ['user.delete'] }));
 */
export const deriveLibrarySelection = (
  graph: Topo,
  selection: Pick<DeriveLibraryApiOptions, 'exclude' | 'include'>
): ((options?: SurfaceLibraryOptions) => SurfaceLibraryOptions) => {
  const compiledIds = deriveLibraryApi(graph, selection).exports.map(
    (entry) => entry.trailId
  );
  return (options = {}) => {
    const { exclude = [], include = [] } = options;
    const kept = compiledIds.filter(
      (id) =>
        (include.length === 0 || matchesAny(id, include)) &&
        !matchesAny(id, exclude)
    );
    return {
      ...options,
      // An empty include list selects every trail, so exclude them instead.
      exclude: kept.length === 0 ? ['**'] : [],
      include: kept,
    };
  };
};
