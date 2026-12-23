/**
 * Whether a trail supports dry run, derived from what it touches.
 */

import { createForkTrailVersion } from './fork-trail-version.js';
import type { Topo } from './topo.js';
import type { AnyTrail } from './trail.js';
import {
  parseTrailIdVersionReference,
  resolveTrailVersion,
} from './version-resolution.js';
import type { TrailVersionReference } from './version-resolution.js';

/** Trace attribute that marks a root span as a dry run. */
export const DRY_RUN_TRACE_ATTR = 'trails.dry_run';

/** One reason a trail does not support dry run. */
export type DryRunBlocker =
  /** The trail declares `dryRun: false`. */
  | { readonly kind: 'declined' }
  /** The trail writes, and declares no resource or composed trail that could stand in. */
  | { readonly kind: 'no-resources' }
  /** The resource can write and has no `dryRun`. */
  | { readonly kind: 'resource'; readonly resourceId: string }
  /** A composed trail does not support dry run. */
  | {
      readonly blockers: readonly DryRunBlocker[];
      readonly kind: 'compose';
      readonly trailId: string;
    }
  /** A composed trail could not be found, so its support is unknown. */
  | { readonly kind: 'unresolved-compose'; readonly trailId: string };

/** Whether a trail supports dry run, and where the answer came from. */
export type DryRunSupport =
  | { readonly source: 'declared' | 'derived'; readonly supported: true }
  | { readonly blockers: readonly DryRunBlocker[]; readonly supported: false };

type TrailLookup = Pick<Topo, 'get'>;

const DERIVED: DryRunSupport = { source: 'derived', supported: true };

const refuse = (...blockers: DryRunBlocker[]): DryRunSupport => ({
  blockers,
  supported: false,
});

/** The contract a version of a trail runs: its fork, or the trail itself. */
const resolveVersionContract = (
  trail: AnyTrail,
  version: TrailVersionReference
): AnyTrail | undefined => {
  const resolved = resolveTrailVersion(trail, version);
  if (resolved.isErr()) {
    return undefined;
  }
  return !resolved.value.current && resolved.value.kind === 'fork'
    ? createForkTrailVersion(trail, resolved.value.entry)
    : trail;
};

/** Find the exact contract a `composes` entry runs, including fork versions. */
const resolveComposedTrail = (
  reference: string,
  topo: TrailLookup | undefined
): AnyTrail | undefined => {
  const parsed = parseTrailIdVersionReference(reference);
  const target = parsed.isOk() ? topo?.get(parsed.value.id) : undefined;
  if (parsed.isErr() || target === undefined) {
    return undefined;
  }
  return parsed.value.version === undefined
    ? target
    : resolveVersionContract(target, parsed.value.version);
};

const deriveSupport = (
  trail: AnyTrail,
  topo: TrailLookup | undefined,
  known: Map<string, DryRunSupport>
): DryRunSupport => {
  if (trail.dryRun === false) {
    return refuse({ kind: 'declined' });
  }
  if (trail.dryRun === true) {
    return { source: 'declared', supported: true };
  }
  if (trail.intent === 'read') {
    return DERIVED;
  }
  if (trail.resources.length === 0 && trail.composes.length === 0) {
    return refuse({ kind: 'no-resources' });
  }

  const blockers: DryRunBlocker[] = [];
  for (const resource of trail.resources) {
    if (resource.access !== 'readonly' && resource.dryRun === undefined) {
      blockers.push({ kind: 'resource', resourceId: resource.id });
    }
  }
  for (const reference of trail.composes) {
    const composed = resolveComposedTrail(reference, topo);
    if (composed === undefined) {
      blockers.push({ kind: 'unresolved-compose', trailId: reference });
      continue;
    }
    let support = known.get(reference);
    if (support === undefined) {
      // A trail reached again through its own composes adds no new blocker.
      known.set(reference, DERIVED);
      support = deriveSupport(composed, topo, known);
      known.set(reference, support);
    }
    if (!support.supported) {
      blockers.push({
        blockers: support.blockers,
        kind: 'compose',
        trailId: reference,
      });
    }
  }
  return blockers.length === 0 ? DERIVED : refuse(...blockers);
};

/**
 * Derive whether a trail supports dry run.
 *
 * An authored `dryRun` wins. Otherwise read trails do, and a trail that writes
 * does when every resource it declares is readonly or has a dry run, and every
 * trail it composes does too. A trail that writes and declares neither has
 * nothing to derive from, so the answer is no.
 *
 * @example
 * ```ts
 * const support = deriveDryRunSupport(createGist, app);
 * if (!support.supported) {
 *   console.error(describeDryRunBlockers(support.blockers));
 * }
 * ```
 */
export const deriveDryRunSupport = (
  trail: AnyTrail,
  topo?: TrailLookup | undefined
): DryRunSupport => deriveSupport(trail, topo, new Map([[trail.id, DERIVED]]));

/**
 * Whether a surface offers callers a dry run of this trail.
 *
 * A read changes nothing, so offering it a dry run would only mislead.
 * Surfaces declare their options once per trail, before a caller picks a
 * version, so they offer dry run when some version supports it. A request that
 * asks where it isn't offered still goes to the executor, which refuses it.
 *
 * @example
 * ```ts
 * if (offersDryRun(createGist, app)) {
 *   flags.push(...dryRunPreset());
 * }
 * ```
 */
export const offersDryRun = (
  trail: AnyTrail,
  topo?: TrailLookup | undefined
): boolean =>
  trail.intent !== 'read' &&
  (deriveDryRunSupport(trail, topo).supported ||
    Object.keys(trail.versions ?? {}).some((version) => {
      const contract = resolveVersionContract(trail, Number(version));
      return (
        contract !== undefined && deriveDryRunSupport(contract, topo).supported
      );
    }));

const describeBlocker = (blocker: DryRunBlocker): string => {
  switch (blocker.kind) {
    case 'declined': {
      return 'it declares dryRun: false';
    }
    case 'no-resources': {
      return 'it declares no resources that could stand in for its writes';
    }
    case 'resource': {
      return `resource "${blocker.resourceId}" has no dry run`;
    }
    case 'compose': {
      return `it composes "${blocker.trailId}", which does not support dry run`;
    }
    case 'unresolved-compose': {
      return `it composes "${blocker.trailId}", which was not found`;
    }
    default: {
      const unhandled: never = blocker;
      return unhandled;
    }
  }
};

/**
 * Say in one line why a trail does not support dry run.
 *
 * @example
 * ```ts
 * describeDryRunBlockers([{ kind: 'resource', resourceId: 'db.main' }]);
 * // 'resource "db.main" has no dry run'
 * ```
 */
export const describeDryRunBlockers = (
  blockers: readonly DryRunBlocker[]
): string => blockers.map(describeBlocker).join('; ');
