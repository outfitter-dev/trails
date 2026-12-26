import { statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import { canonicalBoundaryPath, isWithinBoundary } from './path-boundary.js';

import { ValidationError } from '@ontrails/core';

/** Accepted filenames for a Trails config in TypeScript or JavaScript. */
export const trailsConfigModuleCandidates = [
  'trails.config.ts',
  'trails.config.mts',
  'trails.config.js',
  'trails.config.mjs',
] as const;

/** Accepted filenames for a Trails config in JSON, JSONC, YAML or TOML. */
export const trailsConfigDataCandidates = [
  'trails.config.json',
  'trails.config.jsonc',
  'trails.config.yaml',
  'trails.config.toml',
] as const;

/** Accepted Trails config filenames, in lookup order. */
export const trailsConfigFileCandidates = [
  ...trailsConfigModuleCandidates,
  ...trailsConfigDataCandidates,
] as const;

/**
 * Accepted filenames for a local override config in TypeScript or JavaScript.
 */
export const trailsLocalConfigModuleCandidates = [
  'trails.config.local.ts',
  'trails.config.local.mts',
  'trails.config.local.js',
  'trails.config.local.mjs',
] as const;

/**
 * Accepted filenames for a local override config in JSON, JSONC, YAML or TOML.
 */
export const trailsLocalConfigDataCandidates = [
  'trails.config.local.json',
  'trails.config.local.jsonc',
  'trails.config.local.yaml',
  'trails.config.local.toml',
] as const;

/** Accepted filenames for a local override config, in lookup order. */
export const trailsLocalConfigFileCandidates = [
  ...trailsLocalConfigModuleCandidates,
  ...trailsLocalConfigDataCandidates,
] as const;

/** Filename of the lock at an app root. */
export const trailsLockFileName = 'trails.lock' as const;

/** Conventional app entry relative to a configured app root. */
export const trailsAppEntryRelativePath = 'src/app.ts' as const;

/** Trail source folders that mark an app root when it has no config or lock. */
export const trailsSourceRootCandidates = ['src/trails', 'trails'] as const;

/**
 * Directory names pruned during workspace config and lock discovery.
 *
 * @example
 * ```ts
 * const ignored = new Set(workspaceIgnoredDirectoryNames);
 * ignored.has('.cache');
 * ```
 */
export const workspaceIgnoredDirectoryNames = Object.freeze([
  '.cache',
  '.turbo',
  'coverage',
  'dist',
  'node_modules',
]);

/**
 * What identified a Trails root: a config, lock, source folder or fallback.
 *
 * `explicit` means the caller supplied the root.
 */
export type TrailsProjectRootMarker =
  | 'config'
  | 'explicit'
  | 'fallback'
  | 'lock'
  | 'source';

/** A resolved Trails root directory and the evidence that identified it. */
export interface TrailsProjectRootResolution {
  readonly marker: TrailsProjectRootMarker;
  readonly markerPath?: string | undefined;
  readonly rootDir: string;
}

export interface FindTrailsProjectRootOptions {
  /** Inclusive discovery ceiling owned by the current collection. */
  readonly boundaryDir?: string | undefined;
  readonly startDir?: string | undefined;
}

export interface ResolveTrailsProjectRootOptions extends FindTrailsProjectRootOptions {
  readonly explicitRootDir?: string | undefined;
}

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

const isDirectory = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

const firstExistingCandidate = (
  rootDir: string,
  candidates: readonly string[]
): string | undefined =>
  candidates.map((entry) => resolve(rootDir, entry)).find(isFile);

const existingCandidates = (
  rootDir: string,
  candidates: readonly string[]
): readonly string[] =>
  candidates.map((entry) => resolve(rootDir, entry)).filter(isFile);

/** Return the path of every Trails config file directly inside a directory. */
export const findTrailsConfigPaths = (rootDir: string): readonly string[] =>
  existingCandidates(rootDir, trailsConfigFileCandidates);

/**
 * Return the path of every local override config file directly inside a
 * directory.
 */
export const findTrailsLocalConfigPaths = (
  rootDir: string
): readonly string[] =>
  existingCandidates(rootDir, trailsLocalConfigFileCandidates);

/**
 * Find the root `trails.config.*` module, or resolve an explicit config path.
 */
export const findTrailsConfigModulePath = ({
  configPath,
  rootDir,
}: {
  readonly configPath?: string | undefined;
  readonly rootDir: string;
}): string | undefined => {
  if (configPath !== undefined) {
    return resolve(rootDir, configPath);
  }
  return firstExistingCandidate(rootDir, trailsConfigFileCandidates);
};

/** Find the root `trails.config.local.*` module. */
export const findTrailsLocalConfigModulePath = (
  rootDir: string
): string | undefined =>
  firstExistingCandidate(rootDir, trailsLocalConfigFileCandidates);

const firstExistingSourceRoot = (rootDir: string): string | undefined =>
  trailsSourceRootCandidates
    .map((entry) => join(rootDir, entry))
    .find(isDirectory);

const findProjectRootMarkerIn = (
  rootDir: string
): Omit<TrailsProjectRootResolution, 'rootDir'> | undefined => {
  const configPath = findTrailsConfigModulePath({ rootDir });
  if (configPath !== undefined) {
    return { marker: 'config', markerPath: configPath };
  }

  const lockPath = join(rootDir, trailsLockFileName);
  if (isFile(lockPath)) {
    return { marker: 'lock', markerPath: lockPath };
  }

  return undefined;
};

const findSourceRootMarkerIn = (
  rootDir: string
): Omit<TrailsProjectRootResolution, 'rootDir'> | undefined => {
  const sourcePath = firstExistingSourceRoot(rootDir);
  if (sourcePath !== undefined) {
    return { marker: 'source', markerPath: sourcePath };
  }

  return undefined;
};

const isIncidentalNestedSourceRoot = (
  fallback: TrailsProjectRootResolution,
  ancestorRoot: string,
  ancestorMarkerPath: string
): boolean => {
  if (
    (ancestorMarkerPath !== join(ancestorRoot, 'src', 'trails') &&
      ancestorMarkerPath !== join(ancestorRoot, 'trails')) ||
    fallback.markerPath !== join(fallback.rootDir, 'trails') ||
    !isWithinBoundary(join(ancestorRoot, 'src'), fallback.rootDir)
  ) {
    return false;
  }

  return (
    !isFile(join(fallback.rootDir, 'package.json')) &&
    !isFile(join(fallback.rootDir, trailsAppEntryRelativePath)) &&
    !isFile(join(fallback.rootDir, '.git')) &&
    !isDirectory(join(fallback.rootDir, '.git'))
  );
};

const shouldPreferSourceRoot = (
  fallback: TrailsProjectRootResolution | undefined,
  marker: Omit<TrailsProjectRootResolution, 'rootDir'> | undefined,
  rootDir: string
): boolean =>
  marker !== undefined &&
  (fallback === undefined ||
    fallback.markerPath === marker.markerPath ||
    (marker.markerPath !== undefined &&
      isIncidentalNestedSourceRoot(fallback, rootDir, marker.markerPath)));

/**
 * Walk up from a directory to the nearest Trails config or lock file, falling
 * back to a directory that only has Trails source.
 */
export const findTrailsProjectRoot = ({
  boundaryDir,
  startDir = process.cwd(),
}: FindTrailsProjectRootOptions = {}):
  | TrailsProjectRootResolution
  | undefined => {
  let current = resolve(startDir);
  const boundary = boundaryDir === undefined ? undefined : resolve(boundaryDir);
  const lexicalBoundary = boundary ?? current;
  const canonicalBoundary =
    boundary === undefined ? undefined : canonicalBoundaryPath(boundary);
  let canonicalCurrent =
    canonicalBoundary === undefined
      ? undefined
      : canonicalBoundaryPath(current);
  if (canonicalBoundary !== undefined && canonicalCurrent !== undefined) {
    if (!isWithinBoundary(canonicalBoundary, canonicalCurrent)) {
      throw new ValidationError(
        `Trails project-root discovery start directory "${current}" is outside collection boundary "${boundary}".`,
        { context: { boundaryDir: boundary, startDir: current } }
      );
    }
    current = resolve(
      lexicalBoundary,
      relative(canonicalBoundary, canonicalCurrent)
    );
  }
  let sourceFallback: TrailsProjectRootResolution | undefined;

  while (true) {
    const marker = findProjectRootMarkerIn(current);
    if (marker !== undefined) {
      return { ...marker, rootDir: current };
    }

    const sourceMarker = findSourceRootMarkerIn(current);
    if (
      sourceMarker !== undefined &&
      shouldPreferSourceRoot(sourceFallback, sourceMarker, current)
    ) {
      // src/trails also looks like a trails root from src; keep the outer owner
      // when both markers point there or the inner marker is incidental.
      sourceFallback = { ...sourceMarker, rootDir: current };
    }

    if (
      canonicalBoundary !== undefined &&
      canonicalCurrent === canonicalBoundary
    ) {
      return sourceFallback;
    }
    const currentForParent = canonicalCurrent ?? current;
    const parent = dirname(currentForParent);
    if (parent === currentForParent) {
      return sourceFallback;
    }
    if (canonicalBoundary === undefined) {
      current = parent;
    } else {
      canonicalCurrent = parent;
      current = resolve(lexicalBoundary, relative(canonicalBoundary, parent));
    }
  }
};

/**
 * Resolve the Trails root: an explicit directory, else a discovered one, else
 * the start directory.
 */
export const resolveTrailsProjectRoot = ({
  boundaryDir,
  explicitRootDir,
  startDir = process.cwd(),
}: ResolveTrailsProjectRootOptions = {}): TrailsProjectRootResolution => {
  if (explicitRootDir !== undefined) {
    return {
      marker: 'explicit',
      rootDir: resolve(startDir, explicitRootDir),
    };
  }

  return (
    findTrailsProjectRoot({ boundaryDir, startDir }) ?? {
      marker: 'fallback',
      rootDir: resolve(startDir),
    }
  );
};
