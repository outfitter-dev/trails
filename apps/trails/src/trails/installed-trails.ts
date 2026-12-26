/** Reads which Trails packages an app asks for, before setup relies on them. */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { isPlainObject } from '@ontrails/core';

import { parsePackageJson } from './scaffold-json.js';

/** The packages whose version decides what the app and its CLI can do. */
const VERSIONED_PACKAGES = ['@ontrails/core', '@ontrails/trails'];

const toRecord = (value: unknown): object =>
  isPlainObject(value) ? value : {};

const readRanges = (root: string): Record<string, unknown> => {
  const path = join(root, 'package.json');
  if (!existsSync(path)) {
    return {};
  }
  try {
    const manifest = parsePackageJson(readFileSync(path, 'utf8'));
    return isPlainObject(manifest)
      ? {
          ...toRecord(manifest['dependencies']),
          ...toRecord(manifest['devDependencies']),
        }
      : {};
  } catch {
    // The step that edits the manifest reports why it cannot be read.
    return {};
  }
};

/** Trails packages that the app asks for, by name. The first root wins. */
export const readTrailsRanges = (
  roots: readonly string[]
): ReadonlyMap<string, string> => {
  const ranges = new Map<string, string>();
  for (const root of roots) {
    for (const [name, range] of Object.entries(readRanges(root))) {
      if (
        name.startsWith('@ontrails/') &&
        typeof range === 'string' &&
        !ranges.has(name)
      ) {
        ranges.set(name, range);
      }
    }
  }
  return ranges;
};

const parseReleaseLine = (range: string): string | undefined =>
  /^[~^]?(\d+\.\d+)\.\d+/.exec(range)?.[1];

/**
 * Packages from an older release line than `version`. Trails adds features in
 * minor releases, so those packages may lack what this CLI sets up. A range
 * that names no version, such as `workspace:`, is not judged.
 */
export const listOlderTrails = (
  ranges: ReadonlyMap<string, string>,
  version: string
): string[] => {
  const current = parseReleaseLine(version);
  return VERSIONED_PACKAGES.filter((name) => {
    const line = parseReleaseLine(ranges.get(name) ?? '');
    return (
      current !== undefined &&
      line !== undefined &&
      Bun.semver.order(`${line}.0`, `${current}.0`) < 0
    );
  });
};
