import { describe, expect, test } from 'bun:test';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { ValidationError } from '@ontrails/core';
import type { SourceCollectionDecision } from '@ontrails/source';

import { resolveCanonicalBoundaryPath } from '../path-boundary.js';
import { readTrailsProjectIdentity } from '../workspace-config.js';
import {
  collectConfigBoundariesThroughPaths,
  collectConfigPathsWithinBoundary,
  collectStableSourceTree,
} from '../workspace-config-collection.js';

const withTempRoot = (execute: (root: string) => void): void => {
  const root = mkdtempSync(join(tmpdir(), 'config-stable-collection-'));
  try {
    execute(root);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
};

const recurseOrCollect = (kind: string): SourceCollectionDecision =>
  kind === 'directory' ? { action: 'recurse' } : { action: 'collect' };

describe('collectStableSourceTree', () => {
  test('rescans past a directory removed mid-walk', () => {
    withTempRoot((root) => {
      mkdirSync(join(root, 'transient'));
      writeFileSync(join(root, 'kept.ts'), 'export {};\n');
      let attempts = 0;

      const collection = collectStableSourceTree(root, () => {
        attempts += 1;
        return (entry) => {
          if (entry.path === 'transient') {
            rmSync(join(root, 'transient'), { force: true, recursive: true });
          }
          return recurseOrCollect(entry.kind);
        };
      });

      expect(attempts).toBe(2);
      expect(collection?.files.map((file) => file.path)).toEqual(['kept.ts']);
      expect(collection?.skipped).toEqual([]);
    });
  });

  test('finds a config marker in a directory renamed mid-walk', () => {
    withTempRoot((root) => {
      mkdirSync(join(root, 'old'));
      writeFileSync(join(root, 'old', 'trails.config.ts'), 'export {};\n');

      const collection = collectStableSourceTree(root, () => (entry) => {
        if (entry.path === 'old') {
          renameSync(join(root, 'old'), join(root, 'new'));
        }
        return recurseOrCollect(entry.kind);
      });

      expect(collection?.files.map((file) => file.path)).toEqual([
        'new/trails.config.ts',
      ]);
      expect(collection?.skipped).toEqual([]);
    });
  });

  test('keeps persistent churn visible after bounded retries', () => {
    withTempRoot((root) => {
      let attempts = 0;

      const collection = collectStableSourceTree(root, () => {
        attempts += 1;
        mkdirSync(join(root, 'churn'));
        return (entry) => {
          if (entry.path === 'churn') {
            rmSync(join(root, 'churn'), { force: true, recursive: true });
          }
          return recurseOrCollect(entry.kind);
        };
      });

      expect(attempts).toBe(3);
      expect(collection?.skipped).toEqual([
        { path: 'churn', reason: 'vanished-directory' },
      ]);
    });
  });
});

describe('workspace config collection resilience', () => {
  test('skips unrelated siblings before canonicalization and tolerates vanished boundary or prefix-matching paths', () => {
    withTempRoot((root) => {
      const canonicalRoot = realpathSync(root);
      const target = join(canonicalRoot, 'apps/demo');
      const unrelated = join(
        canonicalRoot,
        'trails-mcp-regrade-test-unrelated'
      );
      const nestedRepo = join(canonicalRoot, 'apps/nested');
      const unrelatedGit = join(canonicalRoot, 'unrelated-git');
      mkdirSync(target, { recursive: true });
      mkdirSync(unrelated, { recursive: true });
      mkdirSync(join(nestedRepo, '.git/objects'), { recursive: true });
      writeFileSync(join(nestedRepo, '.git/HEAD'), 'ref: refs/heads/main\n');
      mkdirSync(join(unrelatedGit, '.git/objects'), { recursive: true });
      writeFileSync(join(unrelatedGit, '.git/HEAD'), 'ref: refs/heads/main\n');

      const canonicalized: string[] = [];
      const vanished = new Set<string>();
      const vanishOnResolve = (vanishPaths: readonly string[]) => {
        const targets = new Set(vanishPaths.map((path) => resolve(path)));
        return (candidate: string) =>
          resolveCanonicalBoundaryPath(candidate, {
            resolveRealPath: (path) => {
              const resolved = resolve(path);
              canonicalized.push(resolved);
              if (targets.has(resolved) && !vanished.has(resolved)) {
                vanished.add(resolved);
                rmSync(resolved, { force: true, recursive: true });
              }
              return realpathSync(path);
            },
          });
      };

      const boundaries = collectConfigBoundariesThroughPaths(
        canonicalRoot,
        [target],
        {
          canonicalizePath: vanishOnResolve([unrelatedGit]),
        }
      );
      expect(canonicalized).not.toContain(unrelated);
      expect(vanished).toEqual(new Set([unrelatedGit]));
      expect(boundaries).toEqual([
        {
          canonicalPath: realpathSync(nestedRepo),
          path: nestedRepo,
          reason: 'nested-repository',
        },
        {
          canonicalPath: unrelatedGit,
          path: unrelatedGit,
          reason: 'nested-repository',
        },
      ]);

      vanished.clear();
      const targetSubdir = join(canonicalRoot, 'alias-check/sub');
      mkdirSync(targetSubdir, { recursive: true });
      const siblingPrefix = join(canonicalRoot, 'alias-check');
      const prefixVanished = new Set<string>();
      const afterPrefixVanish = collectConfigBoundariesThroughPaths(
        canonicalRoot,
        [targetSubdir, join(nestedRepo, 'src')],
        {
          canonicalizePath: (candidate) =>
            resolveCanonicalBoundaryPath(candidate, {
              resolveRealPath: (path) => {
                const resolved = resolve(path);
                if (
                  resolved === siblingPrefix &&
                  !prefixVanished.has(resolved)
                ) {
                  prefixVanished.add(resolved);
                  rmSync(resolved, { force: true, recursive: true });
                }
                return realpathSync(path);
              },
            }),
        }
      );
      expect(prefixVanished).toEqual(new Set([siblingPrefix]));
      expect(afterPrefixVanish).toEqual([
        {
          canonicalPath: realpathSync(nestedRepo),
          path: nestedRepo,
          reason: 'nested-repository',
        },
      ]);
    });
  });

  test('fails closed on target-ancestor permission errors while ignoring unrelated siblings', () => {
    withTempRoot((root) => {
      const canonicalRoot = realpathSync(root);
      const target = join(canonicalRoot, 'apps/demo');
      const appsDir = join(canonicalRoot, 'apps');
      const unrelated = join(canonicalRoot, 'unrelated-sibling');
      mkdirSync(target, { recursive: true });
      mkdirSync(unrelated, { recursive: true });

      expect(() =>
        collectConfigBoundariesThroughPaths(canonicalRoot, [target], {
          canonicalizePath: (candidate) =>
            resolveCanonicalBoundaryPath(candidate, {
              resolveRealPath: (path) => {
                if (resolve(path) === resolve(appsDir)) {
                  throw Object.assign(new Error('permission denied'), {
                    code: 'EACCES',
                  });
                }
                return realpathSync(path);
              },
            }),
        })
      ).toThrow(ValidationError);

      expect(
        collectConfigBoundariesThroughPaths(canonicalRoot, [canonicalRoot], {
          canonicalizePath: (candidate) =>
            resolveCanonicalBoundaryPath(candidate, {
              resolveRealPath: (path) => {
                if (resolve(path) === resolve(unrelated)) {
                  throw Object.assign(new Error('permission denied'), {
                    code: 'EACCES',
                  });
                }
                return realpathSync(path);
              },
            }),
        })
      ).toEqual([]);

      // Aliasing beneath a submodule prefix prevents proving disjointness.
      mkdirSync(join(canonicalRoot, '.git/objects'), { recursive: true });
      writeFileSync(join(canonicalRoot, '.git/HEAD'), 'ref: refs/heads/main\n');
      writeFileSync(
        join(canonicalRoot, '.gitmodules'),
        '[submodule "ws"]\n\tpath = private-link/ws\n\turl = ../ws\n'
      );
      const packagesDir = join(canonicalRoot, 'packages/ws');
      mkdirSync(packagesDir, { recursive: true });
      symlinkSync(
        join(canonicalRoot, 'packages'),
        join(canonicalRoot, 'private-link'),
        'dir'
      );

      let targetLookupCount = 0;
      expect(() =>
        collectConfigBoundariesThroughPaths(canonicalRoot, [packagesDir], {
          canonicalizePath: (candidate) =>
            resolveCanonicalBoundaryPath(candidate, {
              resolveRealPath: (path) => {
                if (resolve(path) === resolve(packagesDir)) {
                  targetLookupCount += 1;
                  if (targetLookupCount > 1) {
                    throw Object.assign(new Error('permission denied'), {
                      code: 'EACCES',
                    });
                  }
                }
                return realpathSync(path);
              },
            }),
        })
      ).toThrow(ValidationError);

      rmSync(join(canonicalRoot, 'private-link'), { force: true });
      mkdirSync(join(canonicalRoot, 'private-direct'), { recursive: true });
      writeFileSync(
        join(canonicalRoot, '.gitmodules'),
        '[submodule "vendor"]\n\tpath = private-direct/vendor\n\turl = ../vendor\n'
      );
      const directVendor = join(canonicalRoot, 'private-direct/vendor');
      symlinkSync(packagesDir, directVendor, 'dir');

      expect(() =>
        collectConfigBoundariesThroughPaths(canonicalRoot, [packagesDir], {
          canonicalizePath: (candidate) =>
            resolveCanonicalBoundaryPath(candidate, {
              resolveRealPath: (path) => {
                if (resolve(path) === resolve(directVendor)) {
                  throw Object.assign(new Error('permission denied'), {
                    code: 'EACCES',
                  });
                }
                return realpathSync(path);
              },
            }),
        })
      ).toThrow(ValidationError);

      // Even when an intermediate prefix is a real directory outside the target,
      // blocking canonicalization before unresolved descendants must fail closed.
      const privateDirectPrefix = resolve(canonicalRoot, 'private-direct');
      rmSync(directVendor, { force: true });
      mkdirSync(directVendor, { recursive: true });
      expect(() =>
        collectConfigBoundariesThroughPaths(canonicalRoot, [packagesDir], {
          canonicalizePath: (candidate) =>
            resolveCanonicalBoundaryPath(candidate, {
              resolveRealPath: (path) => {
                const resolved = resolve(path);
                if (
                  resolved === privateDirectPrefix ||
                  resolved.startsWith(`${privateDirectPrefix}/`)
                ) {
                  throw Object.assign(new Error('permission denied'), {
                    code: 'EACCES',
                  });
                }
                return realpathSync(path);
              },
            }),
        })
      ).toThrow(ValidationError);
    });
  });

  test('rescans when an unrelated symlink target vanishes during workspace config collection', async () => {
    withTempRoot((root) => {
      const canonicalRoot = realpathSync(root);
      const appDir = join(canonicalRoot, 'apps/demo');
      const outsideTarget = mkdtempSync(join(tmpdir(), 'config-vanish-link-'));
      mkdirSync(appDir, { recursive: true });
      writeFileSync(
        join(canonicalRoot, 'trails.config.json'),
        JSON.stringify({ workspace: { apps: { demo: { root: 'apps/demo' } } } })
      );
      const linkPath = join(canonicalRoot, 'transient-link');
      symlinkSync(outsideTarget, linkPath, 'dir');

      try {
        let deleted = false;
        const paths = collectConfigPathsWithinBoundary(
          canonicalRoot,
          [appDir],
          canonicalRoot,
          {
            canonicalizePath: (candidate) =>
              resolveCanonicalBoundaryPath(candidate, {
                resolveRealPath: (path) => {
                  if (!deleted && resolve(path) === resolve(linkPath)) {
                    deleted = true;
                    rmSync(outsideTarget, { force: true, recursive: true });
                  }
                  return realpathSync(path);
                },
              }),
          }
        );

        expect(deleted).toBe(true);
        expect(paths).toEqual([join(canonicalRoot, 'trails.config.json')]);
      } finally {
        rmSync(outsideTarget, { force: true, recursive: true });
      }
    });

    const identity = await (() => {
      const root = mkdtempSync(join(tmpdir(), 'config-identity-sibling-'));
      const sibling = join(root, 'unrelated-sibling');
      mkdirSync(join(root, 'apps/demo'), { recursive: true });
      mkdirSync(sibling, { recursive: true });
      writeFileSync(
        join(root, 'trails.config.json'),
        JSON.stringify({
          workspace: { apps: { demo: { root: 'apps/demo' } } },
        })
      );
      rmSync(sibling, { force: true, recursive: true });

      return readTrailsProjectIdentity({
        boundaryDir: root,
        startDir: join(root, 'apps/demo'),
      }).finally(() => {
        rmSync(root, { force: true, recursive: true });
      });
    })();
    expect(identity.apps.map((app) => app.root)).toEqual(['apps/demo']);
  });
});
