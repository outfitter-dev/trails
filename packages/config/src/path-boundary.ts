import { realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';

import { ValidationError } from '@ontrails/core';

/** Seam options for deterministic boundary path canonicalization controls. */
export interface CanonicalBoundaryPathOps {
  readonly resolveRealPath?: (path: string) => string;
}

export const isWithinBoundary = (
  boundaryDir: string,
  targetDir: string
): boolean => {
  const path = relative(boundaryDir, targetDir);
  return path === '' || (!path.startsWith('..') && !isAbsolute(path));
};

const isMissingPathError = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error.code === 'ENOENT' || error.code === 'ENOTDIR');

/**
 * Resolve symlinks in the existing prefix without requiring the leaf to exist.
 * Walks up on `ENOENT` directly from `resolveRealPath` to avoid an
 * existence-check TOCTOU race when unrelated sibling paths vanish concurrently.
 */
export const resolveCanonicalBoundaryPath = (
  path: string,
  ops?: CanonicalBoundaryPathOps
): string => {
  const resolveRealPath = ops?.resolveRealPath ?? realpathSync;
  let existing = resolve(path);
  const missingSegments: string[] = [];
  while (true) {
    try {
      return resolve(resolveRealPath(existing), ...missingSegments);
    } catch (error) {
      if (isMissingPathError(error)) {
        const parent = dirname(existing);
        if (parent === existing) {
          throw new ValidationError(
            `Unable to resolve project discovery path "${path}" canonically.`,
            {
              ...(error instanceof Error ? { cause: error } : {}),
              context: { path },
            }
          );
        }
        missingSegments.unshift(basename(existing));
        existing = parent;
        continue;
      }
      throw new ValidationError(
        `Unable to resolve project discovery path "${path}" canonically.`,
        {
          ...(error instanceof Error ? { cause: error } : {}),
          context: { path },
        }
      );
    }
  }
};

/** Resolve symlinks in the existing prefix without requiring the leaf to exist. */
export const canonicalBoundaryPath = (path: string): string =>
  resolveCanonicalBoundaryPath(path);
