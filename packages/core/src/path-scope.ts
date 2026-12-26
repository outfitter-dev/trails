import { z } from 'zod';

import { matchesAnyGlob, matchesGlob } from './glob.js';

declare const pathGlobBrand: unique symbol;

export type PathGlob = string & {
  readonly [pathGlobBrand]: 'PathGlob';
};

/** Convert a path to forward slashes and remove one leading `./`. */
export const normalizePathScopePath = (value: string): string =>
  value.replaceAll('\\', '/').replace(/^\.\//, '');

/** Check whether a path matches a path glob, after normalizing both. */
export const matchesPathGlob = (path: string, pattern: string): boolean =>
  matchesGlob(normalizePathScopePath(path), normalizePathScopePath(pattern), {
    separator: '/',
  });

/**
 * Check whether a path matches at least one path glob in a list.
 *
 * Returns false when the list is empty or undefined.
 */
export const matchesAnyPathGlob = (
  path: string,
  patterns: readonly string[] | undefined
): boolean =>
  matchesAnyGlob(
    normalizePathScopePath(path),
    patterns?.map(normalizePathScopePath),
    { separator: '/' }
  );

const pathGlobArraySchema = z.array(z.string()).readonly();

/** Schema for a `PathScope`, which rejects unknown keys. */
export const pathScopeSchema = z
  .object({
    exclude: pathGlobArraySchema.optional(),
    extensions: z.array(z.string()).readonly().optional(),
    include: pathGlobArraySchema.optional(),
  })
  .strict();

/** Path globs to include and exclude, and the file extensions to keep. */
export type PathScope = z.output<typeof pathScopeSchema>;

/** Path globs to exclude from a scan and the file extensions to keep. */
export type ScanTargets = Pick<PathScope, 'exclude' | 'extensions'>;

const extensionOf = (path: string): string => {
  const normalized = normalizePathScopePath(path);
  const name = normalized.slice(normalized.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot);
};

const normalizeExtension = (extension: string): string =>
  extension === '' || extension.startsWith('.') ? extension : `.${extension}`;

const includedByExtension = (
  path: string,
  extensions: readonly string[] | undefined
): boolean =>
  extensions === undefined ||
  extensions.length === 0 ||
  extensions.map(normalizeExtension).includes(extensionOf(path));

/**
 * Check whether a path falls within a scope.
 *
 * An `exclude` match always wins. An empty or missing `include` or `extensions`
 * adds no restriction.
 */
export const includedByPathScope = (path: string, scope?: PathScope): boolean =>
  (scope?.include === undefined ||
    scope.include.length === 0 ||
    matchesAnyPathGlob(path, scope.include)) &&
  !matchesAnyPathGlob(path, scope?.exclude) &&
  includedByExtension(path, scope?.extensions);
