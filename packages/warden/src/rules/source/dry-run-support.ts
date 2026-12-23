import { isAbsolute, relative } from 'node:path';

import type { ProjectContext, TrailDryRunSupport } from '../types.js';

const isUnderRoot = (filePath: string, rootDir: string): boolean => {
  const fromRoot = relative(rootDir, filePath);
  return !fromRoot.startsWith('..') && !isAbsolute(fromRoot);
};

/** Whether the run loaded any app that could answer. */
export const knowsDryRunSupport = (context: ProjectContext): boolean =>
  context.dryRunSupportByTrailId !== undefined ||
  context.dryRunSupportByAppRoot !== undefined;

/**
 * Find how the trail a file defines answers a dry run.
 *
 * A file under an app's root is answered by that app alone, so an app this run
 * did not load gives no answer. Shared files outside every app root are answered
 * by the loaded apps together.
 */
export const findDryRunSupport = (
  context: ProjectContext,
  filePath: string,
  trailId: string
): TrailDryRunSupport | undefined => {
  const [nearest] = [...(context.dryRunSupportByAppRoot?.keys() ?? [])]
    .filter((rootDir) => isUnderRoot(filePath, rootDir))
    .toSorted((left, right) => right.length - left.length);
  const support =
    nearest === undefined
      ? context.dryRunSupportByTrailId
      : context.dryRunSupportByAppRoot?.get(nearest);
  return support?.get(trailId);
};
