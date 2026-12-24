import { matchesAnyGlob, matchesGlob } from './glob.js';

declare const trailIdGlobBrand: unique symbol;

export type TrailIdGlob = string & {
  readonly [trailIdGlobBrand]: 'TrailIdGlob';
};

/**
 * Check whether a trail ID matches a dotted glob pattern. `*` stays within one
 * segment, and `**` spans segments.
 */
export const matchesTrailIdGlob = (id: string, pattern: string): boolean =>
  matchesGlob(id, pattern, { separator: '.' });

/**
 * Check whether a trail ID matches at least one dotted glob pattern. Returns
 * `false` when `patterns` is omitted.
 */
export const matchesAnyTrailIdGlob = (
  id: string,
  patterns: readonly string[] | undefined
): boolean => matchesAnyGlob(id, patterns, { separator: '.' });
