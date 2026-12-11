/**
 * Shared derivation for `kind: 'resource'` entries used by both in-memory
 * `deriveTopoGraph` and SQLite snapshot `topo-store` serialization.
 */

import type { AnyResource } from '@ontrails/core';
import { getResourceDependencies } from '@ontrails/core';

/** Return sorted, deduplicated upstream resource IDs declared on a resource. */
export const deriveResourceDependencyIds = (
  resource: AnyResource
): readonly string[] =>
  [
    ...new Set(getResourceDependencies(resource).map((dep) => dep.id)),
  ].toSorted();
