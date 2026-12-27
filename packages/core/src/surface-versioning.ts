import type { AnyTrail, TrailVersionStatus } from './trail.js';
import {
  deriveSupportedTrailVersions,
  isDeprecatedTrailVersionEntry,
} from './trail.js';
import { deriveTrailVersionMarkers } from './version-marker.js';
import { resolveTrailVersion } from './version-resolution.js';
import type { TrailVersionReference } from './version-resolution.js';

/**
 * A supported trail version as a surface lists it, with its marker and
 * lifecycle status.
 */
export interface SurfaceTrailVersionRendering {
  readonly current: boolean;
  readonly deprecated: boolean;
  readonly marker?: string | undefined;
  readonly status?: TrailVersionStatus | undefined;
  readonly version: number;
}

/**
 * Derive the list of supported versions a surface shows for a trail. Returns
 * `undefined` when the trail is unversioned.
 */
export const deriveSurfaceTrailVersionRenderings = (
  trail: AnyTrail
): readonly SurfaceTrailVersionRendering[] | undefined => {
  if (trail.version === undefined) {
    return undefined;
  }

  const markers = new Map(
    deriveTrailVersionMarkers(trail).map((record) => [
      record.version,
      record.marker,
    ])
  );

  return deriveSupportedTrailVersions(trail).map((version) => {
    const entry = trail.versions?.[version];
    const marker = markers.get(version);
    return {
      current: version === trail.version,
      deprecated:
        entry === undefined ? false : isDeprecatedTrailVersionEntry(entry),
      ...(marker === undefined ? {} : { marker }),
      ...(entry?.status === undefined ? {} : { status: entry.status }),
      version,
    };
  });
};

/**
 * What a surface tells a caller that ran a deprecated trail version: which
 * version ran, and the guidance its author recorded.
 */
export interface SurfaceTrailVersionDeprecation {
  readonly migration?: readonly string[] | undefined;
  readonly note?: string | undefined;
  readonly successor?: number | undefined;
  readonly version: number;
}

const deprecationOf = (
  trail: AnyTrail,
  version: number
): SurfaceTrailVersionDeprecation | undefined => {
  const status = trail.versions?.[version]?.status;
  if (status?.state !== 'deprecated') {
    return undefined;
  }
  // The status may carry fields of the author's own, so copy only these.
  const { migration, note, successor } = status;
  // An archived successor no longer runs, so it is not a replacement.
  const replacement =
    successor !== undefined &&
    deriveSupportedTrailVersions(trail).includes(successor)
      ? successor
      : undefined;
  return {
    ...(migration === undefined ? {} : { migration }),
    ...(note === undefined ? {} : { note }),
    ...(replacement === undefined ? {} : { successor: replacement }),
    version,
  };
};

/**
 * Derive the deprecation a surface reports for the version a call selects.
 * Returns `undefined` when that version is not deprecated or does not resolve.
 */
export const deriveSurfaceTrailVersionDeprecation = (
  trail: AnyTrail,
  reference: TrailVersionReference | undefined
): SurfaceTrailVersionDeprecation | undefined => {
  if (trail.version === undefined || reference === undefined) {
    return undefined;
  }
  const resolved = resolveTrailVersion(trail, reference);
  return resolved.isErr() || resolved.value.version === undefined
    ? undefined
    : deprecationOf(trail, resolved.value.version);
};

const describeVersion = (trail: AnyTrail, version: number): string => {
  if (version === trail.version) {
    return `${version} (current, used when omitted)`;
  }
  const deprecation = deprecationOf(trail, version);
  if (deprecation === undefined) {
    return String(version);
  }
  const { note, successor } = deprecation;
  if (successor !== undefined) {
    return `${version} (deprecated, use ${successor})`;
  }
  return note === undefined
    ? `${version} (deprecated)`
    : `${version} (deprecated: ${note})`;
};

/**
 * Describe the version field of a versioned trail: the live versions, newest
 * first, and what replaces a deprecated one. Returns `undefined` when the trail
 * is unversioned.
 */
export const deriveSurfaceTrailVersionDescription = (
  trail: AnyTrail
): string | undefined => {
  if (trail.version === undefined) {
    return undefined;
  }
  const versions = deriveSupportedTrailVersions(trail)
    .toReversed()
    .map((version) => describeVersion(trail, version));
  return `Trail version to run, as a number or marker prefix. Live versions: ${versions.join(', ')}.`;
};
