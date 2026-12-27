import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { z } from 'zod';

import { canonicalBoundaryPath, isWithinBoundary } from './path-boundary.js';
import {
  trailsAppEntryRelativePath,
  trailsLockFileName,
} from './trails-conventions.js';
import type { ResolvedTrailsWorkspaceApp } from './workspace-types.js';

/** Where to look for a project nested in a configured app. */
export interface FindNestedTrailsProjectRootOptions {
  /** The configured apps, from `readTrailsProjectIdentity()`. */
  readonly apps: readonly Pick<ResolvedTrailsWorkspaceApp, 'rootDir'>[];
  /** Directory to start from. The search stops at the app that contains it. */
  readonly startDir: string;
}

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

const dependencyGroupSchema = z.record(z.string(), z.unknown()).optional();
const packageManifestSchema = z.object({
  dependencies: dependencyGroupSchema,
  devDependencies: dependencyGroupSchema,
  peerDependencies: dependencyGroupSchema,
});

const dependsOnTrailsCore = (manifestPath: string): boolean => {
  try {
    const manifest = packageManifestSchema.parse(
      JSON.parse(readFileSync(manifestPath, 'utf8'))
    );
    return Object.values(manifest).some(
      (group) => group !== undefined && '@ontrails/core' in group
    );
  } catch {
    // No manifest, or not one that can declare a Trails project.
    return false;
  }
};

/**
 * A folder of source, or a package with some other `src/app.ts`, still belongs
 * to the app around it, so both the dependency and the app are required.
 */
const isStandaloneProjectRoot = (directory: string): boolean =>
  (isFile(join(directory, trailsAppEntryRelativePath)) ||
    isFile(join(directory, trailsLockFileName))) &&
  dependsOnTrailsCore(join(directory, 'package.json'));

/**
 * Find the nearest standalone Trails project between a directory and the
 * configured app that contains it.
 *
 * A standalone Trails project has its own `package.json` that depends on
 * `@ontrails/core`, with `src/app.ts` or `trails.lock` beside it. The result is
 * `undefined` when the directory belongs to the configured app, or to no app.
 *
 * @example
 * ```ts
 * import {
 *   findNestedTrailsProjectRoot,
 *   readTrailsProjectIdentity,
 * } from '@ontrails/config/workspace';
 *
 * const { apps } = await readTrailsProjectIdentity({ boundaryDir: '/repo' });
 * const nested = findNestedTrailsProjectRoot({
 *   apps,
 *   startDir: '/repo/apps/demo/examples/starter/src',
 * });
 * ```
 */
export const findNestedTrailsProjectRoot = ({
  apps,
  startDir,
}: FindNestedTrailsProjectRootOptions): string | undefined => {
  let current = canonicalBoundaryPath(startDir);
  // Configured apps may nest, and the innermost one owns the directory.
  const appRoot = apps
    .map((app) => canonicalBoundaryPath(app.rootDir))
    .filter((root) => isWithinBoundary(root, current))
    .toSorted((left, right) => right.length - left.length)
    .at(0);
  if (appRoot === undefined) {
    return undefined;
  }
  while (current !== appRoot && isWithinBoundary(appRoot, current)) {
    if (isStandaloneProjectRoot(current)) {
      return current;
    }
    current = dirname(current);
  }
  return undefined;
};
