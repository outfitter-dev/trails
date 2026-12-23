import { isAbsolute, relative } from 'node:path';

import { isTestFile } from '../scan.js';
import type { ProjectContext, TrailDryRunSupport } from '../types.js';

const isUnderRoot = (filePath: string, rootDir: string): boolean => {
  const fromRoot = relative(rootDir, filePath);
  return !fromRoot.startsWith('..') && !isAbsolute(fromRoot);
};

type DryRunSupportContext = Pick<
  ProjectContext,
  'dryRunSupportByAppRoot' | 'dryRunSupportByTrailId'
>;

/**
 * Pick the answers that apply to one file.
 *
 * A file under an app's root is answered by that app alone, so an app this run
 * did not load gives no answer. Shared files outside every app root are answered
 * by the loaded apps together.
 */
const supportForFile = (
  context: DryRunSupportContext,
  filePath: string
): ReadonlyMap<string, TrailDryRunSupport> | undefined => {
  const [nearest] = [...(context.dryRunSupportByAppRoot?.keys() ?? [])]
    .filter((rootDir) => isUnderRoot(filePath, rootDir))
    .toSorted((left, right) => right.length - left.length);
  return nearest === undefined
    ? context.dryRunSupportByTrailId
    : context.dryRunSupportByAppRoot?.get(nearest);
};

/** Find how the trail a file defines answers a dry run. */
export const findDryRunSupport = (
  context: DryRunSupportContext,
  filePath: string,
  trailId: string
): TrailDryRunSupport | undefined =>
  supportForFile(context, filePath)?.get(trailId);

/**
 * Whether a file can define a trail with one of these answers.
 *
 * A definition carries its ID as a string literal, so a file that never quotes
 * the ID has nothing to check. Parsing every file to learn that is slow.
 */
export const mayDefineTrailWith = (
  context: DryRunSupportContext,
  sourceCode: string,
  filePath: string,
  sources: readonly TrailDryRunSupport['source'][]
): boolean => {
  if (isTestFile(filePath)) {
    return false;
  }
  const answers = supportForFile(context, filePath) ?? new Map();
  return [...answers].some(
    ([id, { source }]) =>
      sources.includes(source) &&
      ["'", '"', '`'].some((quote) =>
        sourceCode.includes(`${quote}${id}${quote}`)
      )
  );
};
