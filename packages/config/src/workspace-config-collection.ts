import { lstatSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

import { ValidationError } from '@ontrails/core';
import { collectSourceTree } from '@ontrails/source';
import type {
  CollectSourceTreeOptions,
  SourceCollectionBoundaryReason,
  SourceCollectionDecision,
  SourceTreeCollection,
} from '@ontrails/source';

import {
  findTrailsConfigPaths,
  trailsConfigFileCandidates,
} from './trails-conventions.js';
import { canonicalBoundaryPath, isWithinBoundary } from './path-boundary.js';

/**
 * Default pruned directory names for workspace config and lock discovery.
 * Ancestors of, or directories equal to, configured app roots remain traversable;
 * ignored descendants do not. Git collection boundaries remain source-owned.
 *
 * @example
 * ```ts
 * const ignored = new Set<string>(workspaceIgnoredDirectoryNames);
 * ignored.has('.cache'); // true
 * ```
 */
export const workspaceIgnoredDirectoryNames = Object.freeze([
  '.cache',
  '.turbo',
  'coverage',
  'dist',
  'node_modules',
]);

const ignoredCollectionDirectories = new Set(workspaceIgnoredDirectoryNames);

const configCandidateNames = new Set<string>(trailsConfigFileCandidates);

type ConfigCollectionBoundaryReason =
  | SourceCollectionBoundaryReason
  | 'unreadable-git-boundary';

interface ConfigCollectionBoundary {
  readonly canonicalPath: string;
  readonly path: string;
  readonly reason: ConfigCollectionBoundaryReason;
}

const configCollectionBoundaryReasons = new Set<string>([
  'nested-repository',
  'nested-worktree',
  'submodule-boundary',
  'unreadable-git-boundary',
]);

const isConfigCollectionBoundaryReason = (
  reason: string
): reason is ConfigCollectionBoundaryReason =>
  configCollectionBoundaryReasons.has(reason);

const isPermissionError = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error.code === 'EACCES' || error.code === 'EPERM');

const normalizedPathSegments = (value: string): readonly string[] => {
  if (value === '' || value === '.') {
    return [];
  }
  return value
    .split(/[\\/]+/)
    .filter(Boolean)
    .map((segment) => segment.normalize('NFC').toLowerCase());
};

const targetAncestorSegmentLists = (
  canonicalBoundary: string,
  canonicalTargets: readonly string[]
): readonly (readonly string[])[] =>
  canonicalTargets.flatMap((target) =>
    isWithinBoundary(canonicalBoundary, target)
      ? [normalizedPathSegments(relative(canonicalBoundary, target))]
      : []
  );

const couldBeTargetAncestor = (
  entryPath: string,
  targetSegmentLists: readonly (readonly string[])[]
): boolean => {
  if (process.platform === 'win32' && entryPath.includes('~')) {
    return true;
  }
  const entrySegments = normalizedPathSegments(entryPath);
  return (
    entrySegments.length > 0 &&
    targetSegmentLists.some(
      (targetSegments) =>
        entrySegments.length <= targetSegments.length &&
        entrySegments.every(
          (segment, index) => segment === targetSegments[index]
        )
    )
  );
};

const containsAnyTarget = (
  boundary: string,
  canonicalTargets: readonly string[]
): boolean =>
  canonicalTargets.some((target) => isWithinBoundary(boundary, target));

const resolveBoundaryCanonicalPath = (
  canonicalBoundary: string,
  entryPath: string,
  ancestorSegmentLists: readonly (readonly string[])[],
  canonicalTargets: readonly string[],
  canonicalizePath: (path: string) => string
): string => {
  const fullPath = resolve(canonicalBoundary, entryPath);
  try {
    return canonicalizePath(fullPath);
  } catch (error) {
    const segments = entryPath.split(/[\\/]+/).filter(Boolean);
    let prefix = canonicalBoundary;
    for (const [index, segment] of segments.entries()) {
      const candidate = resolve(prefix, segment);
      try {
        prefix = canonicalizePath(candidate);
      } catch {
        let candidateIsDirectory = false;
        let blockedByParentPermission = false;
        try {
          const stats = lstatSync(candidate);
          candidateIsDirectory = stats.isDirectory() && !stats.isSymbolicLink();
        } catch (lstatError) {
          blockedByParentPermission = isPermissionError(lstatError);
        }
        const prefixDisjoint = !containsAnyTarget(prefix, canonicalTargets);
        if (blockedByParentPermission && index > 0 && prefixDisjoint) {
          return resolve(prefix, ...segments.slice(index));
        }
        const candidateRelative = relative(canonicalBoundary, candidate);
        if (
          candidateIsDirectory &&
          isWithinBoundary(canonicalBoundary, candidate) &&
          !containsAnyTarget(candidate, canonicalTargets) &&
          !couldBeTargetAncestor(candidateRelative, ancestorSegmentLists)
        ) {
          return resolve(prefix, ...segments.slice(index));
        }
        throw error;
      }
    }
    throw error;
  }
};

const collectionBoundaries = (
  rootDir: string,
  skipped: readonly { readonly path: string; readonly reason: string }[],
  ancestorSegmentLists: readonly (readonly string[])[],
  canonicalTargets: readonly string[],
  canonicalizePath: (path: string) => string = canonicalBoundaryPath
): readonly ConfigCollectionBoundary[] =>
  skipped
    .filter(
      (
        entry
      ): entry is typeof entry & {
        readonly reason: ConfigCollectionBoundaryReason;
      } => isConfigCollectionBoundaryReason(entry.reason)
    )
    .map((entry) => {
      const path = resolve(rootDir, entry.path);
      return {
        canonicalPath: resolveBoundaryCanonicalPath(
          rootDir,
          entry.path,
          ancestorSegmentLists,
          canonicalTargets,
          canonicalizePath
        ),
        path,
        reason: entry.reason,
      };
    });

const maxCollectionAttempts = 3;

const hasVanishedDirectory = (
  collection: SourceTreeCollection | null
): boolean =>
  collection?.skipped.some((entry) => entry.reason === 'vanished-directory') ??
  false;

/**
 * Rescan while directories vanish mid-walk. A removed directory drops out of
 * the next listing and a renamed one appears under its new path, so a clean
 * rescan observes a consistent tree. Churn that outlasts the retries stays
 * visible to {@link assertReadableCollectionEvidence}, which rejects it.
 */
export const collectStableSourceTree = (
  root: string,
  createClassify: () => NonNullable<CollectSourceTreeOptions['classify']>
): SourceTreeCollection | null => {
  let collection = collectSourceTree(root, { classify: createClassify() });
  for (
    let attempt = 1;
    attempt < maxCollectionAttempts && hasVanishedDirectory(collection);
    attempt += 1
  ) {
    collection = collectSourceTree(root, { classify: createClassify() });
  }
  return collection;
};

const assertReadableCollectionEvidence = (
  boundaryDir: string,
  skipped: readonly { readonly path: string; readonly reason: string }[]
): void => {
  const uncertain = skipped.filter(
    (entry) =>
      (entry.reason.startsWith('unreadable-') &&
        entry.reason !== 'unreadable-git-boundary') ||
      entry.reason === 'vanished-directory'
  );
  if (uncertain.length > 0) {
    throw new ValidationError(
      `Unable to prove static project identity inside "${boundaryDir}" because collection evidence is unreadable or kept changing during collection.`,
      { context: { boundaryDir: resolve(boundaryDir), skipped: uncertain } }
    );
  }
};

const validateOneConfigPerDirectory = (
  configPaths: readonly string[]
): void => {
  const pathsByLexicalDirectory = new Map<string, string[]>();
  const pathsByCanonicalDirectory = new Map<string, string[]>();
  for (const configPath of configPaths) {
    for (const [directory, pathsByDirectory] of [
      [dirname(resolve(configPath)), pathsByLexicalDirectory],
      [dirname(canonicalBoundaryPath(configPath)), pathsByCanonicalDirectory],
    ] as const) {
      const paths = pathsByDirectory.get(directory) ?? [];
      paths.push(configPath);
      pathsByDirectory.set(directory, paths);
    }
  }
  for (const pathsByDirectory of [
    pathsByLexicalDirectory,
    pathsByCanonicalDirectory,
  ]) {
    for (const paths of pathsByDirectory.values()) {
      if (paths.length > 1) {
        throw new ValidationError(
          `Multiple Trails config files found: ${paths.join(', ')}. Keep one config file per project root.`
        );
      }
    }
  }
};

const dedupeConfigPaths = (
  configPaths: readonly string[]
): readonly string[] => {
  const pathsByCanonicalIdentity = new Map<string, string>();
  for (const configPath of configPaths) {
    pathsByCanonicalIdentity.set(canonicalBoundaryPath(configPath), configPath);
  }
  return [...pathsByCanonicalIdentity.values()];
};

/** Options for internal workspace config collection seams. */
export interface WorkspaceConfigCollectionOptions {
  readonly canonicalizePath?: (path: string) => string;
}

export const collectConfigBoundariesThroughPaths = (
  boundaryDir: string,
  targetPaths: readonly string[],
  options?: WorkspaceConfigCollectionOptions
): readonly ConfigCollectionBoundary[] => {
  const canonicalizePath = options?.canonicalizePath ?? canonicalBoundaryPath;
  const canonicalBoundary = canonicalizePath(boundaryDir);
  const canonicalTargets = targetPaths.map((targetPath) =>
    canonicalizePath(targetPath)
  );
  const ancestorSegmentLists = targetAncestorSegmentLists(
    canonicalBoundary,
    canonicalTargets
  );
  const collection = collectStableSourceTree(
    canonicalBoundary,
    () => (entry) => {
      if (
        entry.kind !== 'directory' ||
        !couldBeTargetAncestor(entry.path, ancestorSegmentLists)
      ) {
        return { action: 'skip', reason: 'not-target-ancestor' };
      }
      const canonicalEntry = canonicalizePath(
        resolve(canonicalBoundary, entry.path)
      );
      return canonicalTargets.some((target) =>
        isWithinBoundary(canonicalEntry, target)
      )
        ? { action: 'recurse' }
        : { action: 'skip', reason: 'not-target-ancestor' };
    }
  );
  if (collection === null) {
    throw new ValidationError(
      `Unable to read static project identity discovery boundary "${boundaryDir}".`,
      { context: { boundaryDir: resolve(boundaryDir) } }
    );
  }
  assertReadableCollectionEvidence(boundaryDir, collection.skipped);
  return collectionBoundaries(
    canonicalBoundary,
    collection.skipped,
    ancestorSegmentLists,
    canonicalTargets,
    canonicalizePath
  );
};

const assertPathDoesNotTraverseCollectionEdge = (
  boundaryDir: string,
  targetPath: string,
  label: string
): void => {
  const canonicalTarget = canonicalBoundaryPath(targetPath);
  const collectionEdge = collectConfigBoundariesThroughPaths(boundaryDir, [
    canonicalTarget,
  ]).find((boundary) =>
    isWithinBoundary(boundary.canonicalPath, canonicalTarget)
  );
  if (collectionEdge !== undefined) {
    throw new ValidationError(
      `Static project identity ${label} "${targetPath}" traverses a ${collectionEdge.reason} collection edge at "${collectionEdge.path}".`,
      {
        context: {
          boundaryDir: resolve(boundaryDir),
          boundaryPath: collectionEdge.path,
          boundaryReason: collectionEdge.reason,
          targetPath,
        },
      }
    );
  }
};

const isFollowedDirectory = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

export const findConfigPathsThroughBoundary = (
  startDir: string,
  boundaryDir: string
): readonly string[] => {
  const start = resolve(startDir);
  const boundary = resolve(boundaryDir);
  if (!isFollowedDirectory(start)) {
    throw new ValidationError(
      `Static project identity start directory "${start}" is not an existing directory.`,
      { context: { boundaryDir: boundary, startDir: start } }
    );
  }
  const canonicalBoundary = canonicalBoundaryPath(boundary);
  let canonicalCurrent = canonicalBoundaryPath(start);
  if (!isWithinBoundary(canonicalBoundary, canonicalCurrent)) {
    throw new ValidationError(
      `Static project identity start directory "${start}" is outside discovery boundary "${boundary}".`,
      { context: { boundaryDir: boundary, startDir: start } }
    );
  }
  assertPathDoesNotTraverseCollectionEdge(boundary, canonicalCurrent, 'target');
  const found: string[] = [];
  while (true) {
    const current = resolve(
      boundary,
      relative(canonicalBoundary, canonicalCurrent)
    );
    const paths = dedupeConfigPaths(findTrailsConfigPaths(current));
    validateOneConfigPerDirectory(paths);
    if (paths[0] !== undefined) {
      found.push(paths[0]);
    }
    if (canonicalCurrent === canonicalBoundary) {
      return found;
    }
    const parent = dirname(canonicalCurrent);
    if (parent === canonicalCurrent) {
      return found;
    }
    canonicalCurrent = parent;
  }
};

const isFollowedFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

export const collectConfigPathsWithinBoundary = (
  boundaryDir: string,
  includedRootDirs: readonly string[] = [],
  collectionBoundaryDir: string = boundaryDir,
  options?: WorkspaceConfigCollectionOptions
): readonly string[] => {
  const canonicalizePath = options?.canonicalizePath ?? canonicalBoundaryPath;
  const boundary = resolve(boundaryDir);
  const collectionBoundary = resolve(collectionBoundaryDir);
  const canonicalBoundary = canonicalizePath(boundary);
  const canonicalCollectionBoundary = canonicalizePath(collectionBoundary);
  if (!isWithinBoundary(canonicalCollectionBoundary, canonicalBoundary)) {
    throw new ValidationError(
      `Static project identity boundary "${boundary}" is outside collection boundary "${collectionBoundary}".`,
      {
        context: {
          boundaryDir: boundary,
          collectionBoundaryDir: collectionBoundary,
        },
      }
    );
  }
  const includedRoots = includedRootDirs.map((rootDir) => resolve(rootDir));
  const collection = collectStableSourceTree(collectionBoundary, () => {
    const visitedCanonicalDirectories = new Set([canonicalCollectionBoundary]);
    const recurseDirectoryOnce = (
      absoluteEntryPath: string
    ): SourceCollectionDecision => {
      const canonicalEntryPath = canonicalizePath(absoluteEntryPath);
      if (visitedCanonicalDirectories.has(canonicalEntryPath)) {
        return { action: 'skip', reason: 'already-visited-directory' };
      }
      visitedCanonicalDirectories.add(canonicalEntryPath);
      return { action: 'recurse' };
    };
    return (entry) => {
      const absoluteEntryPath = resolve(collectionBoundary, entry.path);
      if (!isWithinBoundary(boundary, absoluteEntryPath)) {
        const traversesTowardBoundary = isWithinBoundary(
          absoluteEntryPath,
          boundary
        );
        return traversesTowardBoundary &&
          (entry.kind === 'directory' ||
            (entry.kind === 'other' && isFollowedDirectory(absoluteEntryPath)))
          ? recurseDirectoryOnce(absoluteEntryPath)
          : { action: 'skip', reason: 'outside-selected-boundary' };
      }
      const isIncludedRootAncestor = includedRoots.some((rootDir) =>
        isWithinBoundary(absoluteEntryPath, rootDir)
      );
      if (configCandidateNames.has(entry.name)) {
        return entry.kind === 'file' || entry.kind === 'other'
          ? { action: 'collect' }
          : { action: 'skip', reason: 'invalid-trails-config-candidate' };
      }
      if (
        entry.kind === 'directory' &&
        ignoredCollectionDirectories.has(entry.name) &&
        !isIncludedRootAncestor
      ) {
        return { action: 'skip', reason: 'ignored-directory' };
      }
      if (entry.kind === 'directory') {
        return recurseDirectoryOnce(absoluteEntryPath);
      }
      if (entry.kind === 'other' && isFollowedDirectory(absoluteEntryPath)) {
        const canonicalEntryPath = canonicalizePath(absoluteEntryPath);
        return isWithinBoundary(canonicalBoundary, canonicalEntryPath)
          ? recurseDirectoryOnce(absoluteEntryPath)
          : { action: 'skip', reason: 'outside-selected-boundary' };
      }
      return { action: 'skip', reason: 'not-trails-config' };
    };
  });
  if (collection === null) {
    throw new ValidationError(
      `Unable to read static project identity discovery boundary "${collectionBoundaryDir}".`,
      { context: { boundaryDir: collectionBoundary } }
    );
  }
  assertReadableCollectionEvidence(collectionBoundaryDir, collection.skipped);
  const configPaths: string[] = [];
  for (const file of collection.files) {
    if (!isFollowedFile(file.absolutePath)) {
      continue;
    }
    const canonicalConfigPath = canonicalizePath(file.absolutePath);
    if (!isWithinBoundary(canonicalBoundary, canonicalConfigPath)) {
      throw new ValidationError(
        `Static project identity config marker "${file.absolutePath}" resolves outside discovery boundary "${boundary}".`,
        {
          context: {
            boundaryDir: boundary,
            canonicalConfigPath,
            configPath: file.absolutePath,
          },
        }
      );
    }
    assertPathDoesNotTraverseCollectionEdge(
      collectionBoundary,
      canonicalConfigPath,
      'config marker'
    );
    configPaths.push(file.absolutePath);
  }
  const paths = dedupeConfigPaths(configPaths);
  validateOneConfigPerDirectory(paths);
  return paths;
};

export const combineConfigPaths = (
  collectedPaths: readonly string[],
  selectedPaths: readonly string[]
): readonly string[] => {
  const pathsByCanonicalIdentity = new Map(
    collectedPaths.map((path) => [canonicalBoundaryPath(path), path])
  );
  for (const selectedPath of selectedPaths) {
    pathsByCanonicalIdentity.set(
      canonicalBoundaryPath(selectedPath),
      selectedPath
    );
  }
  const locatedPaths = [...pathsByCanonicalIdentity.values()];
  validateOneConfigPerDirectory(locatedPaths);
  return locatedPaths;
};
