import { describe, expect, test } from 'bun:test';
import { join, resolve } from 'node:path';

const repoRoot = resolve(import.meta.dir, '../..');

const resolvesFrom = (workspace: string, specifier: string): boolean => {
  try {
    Bun.resolveSync(specifier, join(repoRoot, workspace));
    return true;
  } catch {
    return false;
  }
};

describe('install layout', () => {
  test('gives a workspace only the packages it declares', () => {
    // Only the Commander adapter declares Commander, and Core must not reach it.
    expect(resolvesFrom('adapters/commander', 'commander')).toBe(true);
    expect(resolvesFrom('packages/core', 'commander')).toBe(false);
  });
});
