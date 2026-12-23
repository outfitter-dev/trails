/**
 * Shared dry-run derivation for lock entries, used by both in-memory
 * `deriveTopoGraph` and SQLite snapshot `topo-store` serialization.
 */

import type { AnyResource, AnyTrail, Topo } from '@ontrails/core';
import { deriveDryRunSupport } from '@ontrails/core';

/**
 * Record that a trail can be dry run.
 *
 * Read trails always can, which `intent` already says, so an entry carries the
 * fact only when the trail declares it or can change something.
 */
export const addDryRunCapability = (
  entry: Record<string, unknown>,
  trail: AnyTrail,
  trails: Pick<Topo, 'get'>
): void => {
  const { supported } = deriveDryRunSupport(trail, trails);
  if (supported && (trail.intent !== 'read' || trail.dryRun === true)) {
    entry['dryRunCapable'] = true;
  }
};

/** Record what a resource can do and whether it has a dry run. */
export const addResourceEffects = (
  entry: Record<string, unknown>,
  resource: AnyResource
): void => {
  if (resource.access !== undefined) {
    entry['access'] = resource.access;
  }
  if (resource.dryRun !== undefined) {
    entry['dryRunCapable'] = true;
  }
};
