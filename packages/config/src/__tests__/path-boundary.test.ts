import { describe, expect, test } from 'bun:test';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { ValidationError } from '@ontrails/core';

import {
  canonicalBoundaryPath,
  resolveCanonicalBoundaryPath,
} from '../path-boundary.js';

const withTempRoot = (execute: (root: string) => void): void => {
  const root = mkdtempSync(join(tmpdir(), 'config-path-boundary-'));
  try {
    execute(root);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
};

describe('resolveCanonicalBoundaryPath', () => {
  test('recovers when a directory vanishes right as realpath resolves it', () => {
    withTempRoot((root) => {
      const sibling = join(root, 'trails-mcp-regrade-test-vanished');
      mkdirSync(sibling, { recursive: true });

      let vanishedTriggered = false;
      const resolved = resolveCanonicalBoundaryPath(sibling, {
        resolveRealPath: (candidate) => {
          if (resolve(candidate) === resolve(sibling)) {
            vanishedTriggered = true;
            // Simulate concurrent deletion between listing/stat and realpath.
            rmSync(sibling, { force: true, recursive: true });
          }
          return realpathSync(candidate);
        },
      });

      expect(vanishedTriggered).toBe(true);
      expect(resolved).toBe(
        resolve(realpathSync(root), 'trails-mcp-regrade-test-vanished')
      );
    });
  });

  test('walks up across multiple segments that vanish mid-canonicalization', () => {
    withTempRoot((root) => {
      const nested = join(root, 'gone-parent', 'gone-child');
      mkdirSync(nested, { recursive: true });

      let vanishedTriggered = false;
      const resolved = resolveCanonicalBoundaryPath(nested, {
        resolveRealPath: (candidate) => {
          if (resolve(candidate) === resolve(nested)) {
            vanishedTriggered = true;
            rmSync(join(root, 'gone-parent'), { force: true, recursive: true });
          }
          return realpathSync(candidate);
        },
      });

      expect(vanishedTriggered).toBe(true);
      expect(resolved).toBe(
        resolve(realpathSync(root), 'gone-parent', 'gone-child')
      );
    });
  });

  test('resolves through a regular-file ancestor so callers report invalid app roots cleanly', () => {
    withTempRoot((root) => {
      const fileRoot = join(root, 'apps/demo');
      mkdirSync(join(root, 'apps'), { recursive: true });
      writeFileSync(fileRoot, 'not a directory\n');

      expect(canonicalBoundaryPath(join(fileRoot, 'src/app.ts'))).toBe(
        resolve(realpathSync(root), 'apps/demo/src/app.ts')
      );
    });
  });

  test('preserves dangling symlink fallback and canonicalizes live symlinks', () => {
    withTempRoot((root) => {
      const outside = mkdtempSync(join(tmpdir(), 'config-path-outside-'));
      try {
        const target = join(outside, 'target');
        mkdirSync(target, { recursive: true });
        const liveLink = join(root, 'live-link');
        const danglingLink = join(root, 'dangling-link');
        symlinkSync(target, liveLink);
        symlinkSync(join(outside, 'missing-target'), danglingLink);

        expect(canonicalBoundaryPath(liveLink)).toBe(realpathSync(target));
        expect(canonicalBoundaryPath(danglingLink)).toBe(
          resolve(realpathSync(root), 'dangling-link')
        );
      } finally {
        rmSync(outside, { force: true, recursive: true });
      }
    });
  });

  test.each(['EACCES', 'EPERM', 'ELOOP'] as const)(
    'fails closed with ValidationError on %s instead of falling back',
    (code) => {
      withTempRoot((root) => {
        const candidate = join(root, 'blocked');
        mkdirSync(candidate, { recursive: true });

        expect(() =>
          resolveCanonicalBoundaryPath(candidate, {
            resolveRealPath: () => {
              throw Object.assign(new Error(`simulated ${code}`), { code });
            },
          })
        ).toThrow(ValidationError);
      });
    }
  );
});
