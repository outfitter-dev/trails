import type { Intent, Trail, TrailSurfaceName } from './trail.js';
import { matchesAnyTrailIdGlob, matchesTrailIdGlob } from './trail-id-glob.js';
import type { SurfaceSelectionOptions } from './surface-derivation.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Trail selection filters plus the surface they apply to. */
export interface SurfaceFilterOptions extends SurfaceSelectionOptions {
  /** Surface performing derivation. Omit for a surface-independent catalog. */
  readonly surface?: TrailSurfaceName | undefined;
}

/**
 * Check whether a trail ID matches a dotted glob pattern such as `entity.*`.
 */
export const matchesTrailPattern = (
  trailId: string,
  pattern: string
): boolean => matchesTrailIdGlob(trailId, pattern);

// ---------------------------------------------------------------------------
// Surface filtering
// ---------------------------------------------------------------------------

const matchesAnyPattern = (
  trailId: string,
  patterns: readonly string[] | undefined
): boolean => matchesAnyTrailIdGlob(trailId, patterns);

const isExplicitInternalInclude = (
  trailId: string,
  include: readonly string[] | undefined
): boolean => include !== undefined && include.includes(trailId);

/**
 * Check whether a trail stays off surfaces unless one names it.
 *
 * True when the `visibility` field is `'internal'` or the legacy
 * `meta.internal === true` convention is set.
 * Honoring the legacy flag keeps trails authored before the visibility
 * field was introduced (e.g. `meta: { internal: true }`) off surfaces.
 *
 * The runtime always fills in `visibility: 'public'` when the spec did not
 * declare it, so we cannot distinguish explicit `'public'` from the default.
 * This means a trail that sets both `meta.internal = true` and
 * `visibility: 'public'` will still be treated as internal — that
 * combination has never been a documented override and, if the author
 * really means "public", they should remove the legacy flag.
 */
export const isInternalTrail = (
  trail: Pick<Trail<unknown, unknown, unknown>, 'meta' | 'visibility'>
): boolean =>
  trail.visibility === 'internal' || trail.meta?.['internal'] === true;

const isVisibleToSurfaces = (
  trail: Trail<unknown, unknown, unknown>,
  include: readonly string[] | undefined
): boolean =>
  !isInternalTrail(trail) || isExplicitInternalInclude(trail.id, include);

const passesIncludeFilter = (
  trailId: string,
  include: readonly string[] | undefined
): boolean =>
  include === undefined ||
  include.length === 0 ||
  matchesAnyPattern(trailId, include);

const passesIntentFilter = (
  trail: Trail<unknown, unknown, unknown>,
  intent: readonly Intent[] | undefined
): boolean =>
  intent === undefined || intent.length === 0 || intent.includes(trail.intent);

/**
 * Check a trail against the `exclude`, `include` and `intent` a caller chose,
 * and nothing else. Hosts that run activated trails use it directly, because a
 * schedule or a queue also runs trails that no surface shows.
 */
export const matchesTrailSelection = (
  trail: Trail<unknown, unknown, unknown>,
  { exclude, include, intent }: SurfaceSelectionOptions
): boolean =>
  !matchesAnyPattern(trail.id, exclude) &&
  passesIncludeFilter(trail.id, include) &&
  passesIntentFilter(trail, intent);

/** Check the trail's contract restriction before applying surface selections. */
export const isTrailAvailableForSurface = (
  trail: Pick<Trail<unknown, unknown, unknown>, 'allowedSurfaces'>,
  surface: TrailSurfaceName | undefined
): boolean =>
  surface === undefined ||
  trail.allowedSurfaces === undefined ||
  trail.allowedSurfaces.length === 0 ||
  trail.allowedSurfaces.includes(surface);

/**
 * Check whether a surface should expose a trail under the given filters. Trails
 * with activation sources never match, and internal trails match only when
 * `include` lists their exact ID.
 */
export const shouldIncludeTrailForSurface = (
  trail: Trail<unknown, unknown, unknown>,
  options: SurfaceFilterOptions = {}
): boolean => {
  if (!isTrailAvailableForSurface(trail, options.surface)) {
    return false;
  }
  if (trail.activationSources.length > 0) {
    return false;
  }

  return (
    isVisibleToSurfaces(trail, options.include) &&
    matchesTrailSelection(trail, options)
  );
};

/**
 * Check whether an HTTP host should serve the webhooks of a trail. A webhook
 * is open to outside callers, so an internal trail needs its exact ID in
 * `include`, the same as on any surface.
 */
export const shouldIncludeWebhookTrail = (
  trail: Trail<unknown, unknown, unknown>,
  options: SurfaceSelectionOptions = {}
): boolean =>
  trail.activationSources.some(({ source }) => source.kind === 'webhook') &&
  isTrailAvailableForSurface(trail, 'http') &&
  isVisibleToSurfaces(trail, options.include) &&
  matchesTrailSelection(trail, options);

/** Return the trails that a surface should expose under the given filters. */
export const filterSurfaceTrails = (
  trails: readonly Trail<unknown, unknown, unknown>[],
  options: SurfaceFilterOptions = {}
): Trail<unknown, unknown, unknown>[] =>
  trails.filter((trail) => shouldIncludeTrailForSurface(trail, options));
