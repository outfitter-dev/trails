import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { withTempDirectory } from '../release/temp-directory.js';

const repoRoot = resolve(import.meta.dir, '../../../..');

describe('withTempDirectory', () => {
  test('returns the result and removes the directory', async () => {
    let path = '';
    const result = await withTempDirectory('trails-temp-test-', (directory) => {
      path = directory;
      writeFileSync(join(directory, 'file'), 'content');
      return Promise.resolve('done');
    });

    expect(result).toBe('done');
    expect(path).not.toBe('');
    expect(existsSync(path)).toBe(false);
  });

  test('removes a partly written directory when the work throws', async () => {
    let path = '';
    const failure = new Error('work failed');
    const run = withTempDirectory('trails-temp-test-', (directory) => {
      path = directory;
      writeFileSync(join(directory, 'partial'), 'half');
      return Promise.reject(failure);
    });

    await expect(run).rejects.toBe(failure);
    expect(existsSync(path)).toBe(false);
  });

  test('keeps the directory on failure only when asked', async () => {
    const logged = spyOn(console, 'error').mockImplementation(() => {});
    let path = '';
    try {
      const run = withTempDirectory(
        'trails-temp-test-',
        (directory) => {
          path = directory;
          return Promise.reject(new Error('work failed'));
        },
        { keepOnFailure: 'Example' }
      );

      await expect(run).rejects.toThrow('work failed');
      expect(existsSync(path)).toBe(true);
      expect(logged).toHaveBeenCalledWith(
        `Example temp root kept for inspection: ${path}`
      );
    } finally {
      logged.mockRestore();
      rmSync(path, { force: true, recursive: true });
    }
  });

  // Root ignores directory permissions, so the removal cannot be made to fail.
  test.skipIf(process.getuid?.() === 0)(
    'reports a failed removal without replacing the original error',
    async () => {
      const logged = spyOn(console, 'error').mockImplementation(() => {});
      const failure = new Error('work failed');
      let path = '';
      try {
        const run = withTempDirectory('trails-temp-test-', (directory) => {
          path = directory;
          mkdirSync(join(directory, 'locked'));
          writeFileSync(join(directory, 'locked/file'), 'content');
          chmodSync(join(directory, 'locked'), 0o500);
          return Promise.reject(failure);
        });

        await expect(run).rejects.toBe(failure);
        expect(logged.mock.calls[0]?.[0]).toContain(
          `Could not remove temporary directory ${path}`
        );
      } finally {
        logged.mockRestore();
        chmodSync(join(path, 'locked'), 0o700);
        rmSync(path, { force: true, recursive: true });
      }
    }
  );
});

describe('release commands leave no temporary directory', () => {
  let root = '';
  let temp = '';

  const writePackage = (
    path: string,
    fields: Record<string, unknown> = {}
  ): void => {
    const name = path.split('/').at(-1);
    mkdirSync(join(root, path), { recursive: true });
    writeFileSync(
      join(root, path, 'package.json'),
      JSON.stringify({
        name: `@ontrails/${name}`,
        repository: {
          directory: path,
          type: 'git',
          url: 'git+https://github.com/outfitter-dev/trails.git',
        },
        version: '0.1.0',
        ...fields,
      })
    );
    writeFileSync(
      join(root, path, 'CHANGELOG.md'),
      '# Changelog\n\n## 0.1.0\n\n### Patch Changes\n\n- A change.\n'
    );
  };

  const runScript = (
    script: string,
    args: readonly string[],
    env: Record<string, string> = {}
  ) =>
    Bun.spawnSync(['bun', join(repoRoot, 'scripts', script), ...args], {
      cwd: root,
      env: { ...process.env, TMPDIR: temp, ...env },
      stderr: 'pipe',
      stdout: 'pipe',
    });

  /** Bun keeps its own cache in the temporary directory; ignore it. */
  const leftovers = (): string[] =>
    readdirSync(temp).filter((name) => name.startsWith('trails-'));

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'release-temp-root-'));
    temp = mkdtempSync(join(tmpdir(), 'release-temp-dir-'));
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ name: 'fixture', workspaces: ['apps/*', 'packages/*'] })
    );
  });

  afterEach(() => {
    rmSync(root, { force: true, recursive: true });
    rmSync(temp, { force: true, recursive: true });
  });

  test('publish --check, after success and after a rejected manifest', () => {
    writePackage('packages/core');
    const passed = runScript('publish.ts', ['--check']);
    expect(passed.exitCode).toBe(0);
    expect(leftovers()).toEqual([]);

    // The pack script puts a forbidden range in the packed manifest.
    writeFileSync(
      join(root, 'forbid.ts'),
      `const manifest = await Bun.file('package.json').json();
await Bun.write('package.json', JSON.stringify({ ...manifest, overrides: { a: 'catalog:' } }));
`
    );
    writePackage('packages/core', {
      scripts: { prepack: 'bun ../../forbid.ts' },
    });
    const rejected = runScript('publish.ts', ['--check']);
    expect(rejected.stderr.toString()).toContain('contains forbidden ranges');
    expect(rejected.exitCode).toBe(1);
    expect(leftovers()).toEqual([]);
  }, 60_000);

  test('update-release-pr, whether or not gh accepts the edit', () => {
    writePackage('apps/trails');
    writePackage('packages/core');
    mkdirSync(join(root, 'bin'));
    writeFileSync(
      join(root, 'bin/gh'),
      `#!/bin/sh
case "$1 $2" in
  "pr list") echo 7 ;;
  "pr edit") exit "$GH_EDIT_EXIT" ;;
  *) echo '[]' ;;
esac
`
    );
    chmodSync(join(root, 'bin/gh'), 0o755);
    const update = (exitCode: string) =>
      runScript(
        'release-notes.ts',
        [
          'update-release-pr',
          '--repo',
          'example/repo',
          '--version',
          '0.1.0',
          '--repo-root',
          root,
        ],
        {
          GH_EDIT_EXIT: exitCode,
          PATH: `${join(root, 'bin')}:${process.env['PATH'] ?? ''}`,
        }
      );

    const accepted = update('0');
    expect(accepted.stderr.toString()).toContain('updated release PR #7 body');
    expect(leftovers()).toEqual([]);

    const refused = update('3');
    expect(refused.stderr.toString()).toContain('Command failed (3)');
    expect(refused.exitCode).toBe(1);
    expect(leftovers()).toEqual([]);
  }, 60_000);
});
