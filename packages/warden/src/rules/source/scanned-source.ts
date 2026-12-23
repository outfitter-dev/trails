import { realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

import type { ScannedSource } from '../types.js';

/** Imports resolve to real paths, so scanned files are compared as real paths. */
const toRealPath = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
};

export const createScannedSource = (
  rootDir: string,
  filePaths: readonly string[]
): ScannedSource => ({
  paths: new Set(filePaths.map(toRealPath)),
  rootDir: toRealPath(rootDir),
});

/**
 * Whether a run left this file out of its scan. A file outside the root is not
 * left out, because scope only speaks about paths under it.
 */
export const isLeftOutOfScan = (
  path: string,
  scanned: ScannedSource | undefined
): boolean => {
  if (scanned === undefined) {
    return false;
  }
  const realPath = toRealPath(path);
  const fromRoot = relative(scanned.rootDir, realPath);
  return (
    !scanned.paths.has(realPath) &&
    !fromRoot.startsWith('..') &&
    !isAbsolute(fromRoot)
  );
};
