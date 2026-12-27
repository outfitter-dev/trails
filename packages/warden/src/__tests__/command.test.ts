import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { describe, expect, test } from 'bun:test';

import { topo } from '@ontrails/core';
import {
  deriveTopoGraph,
  deriveTopoGraphHash,
  TRAILS_LOCK_SCHEMA_VERSION,
  writeTrailsLock,
} from '@ontrails/topography';

import { runWarden } from '../cli.js';
import { parseWardenCommandArgs, runWardenCommand } from '../command.js';

const makeTempDir = (): string =>
  mkdtempSync(join(tmpdir(), 'warden-command-'));
const coreModuleUrl = import.meta.resolve('@ontrails/core');

const writeDemoApp = (dir: string) => {
  mkdirSync(join(dir, 'apps', 'demo', 'src'), { recursive: true });
  writeFileSync(
    join(dir, 'apps', 'demo', 'src', 'app.ts'),
    `import { topo } from ${JSON.stringify(coreModuleUrl)};\nexport const app = topo('demo', []);\n`
  );
  return topo('demo', []);
};

const unsafeDevPermitScript = (): string =>
  `trails run dangerous --dev${'-permit'}\n`;

describe('parseWardenCommandArgs', () => {
  test('expands presets and generic CLI value aliases', () => {
    const parsed = parseWardenCommandArgs([
      '--ci',
      '--json',
      '--strict',
      '--cached',
      '--exclude-drafts',
      '--scope-exclude',
      '.agents/notes/**,.scratch/**',
      '--scope-exclude',
      'tmp/**',
      '-a',
      'trails,admin',
      '--no-lock-mutation',
    ]);

    expect(parsed.ci).toBe(true);
    expect(parsed.cli).toMatchObject({
      apps: ['trails', 'admin'],
      depth: 'all',
      drafts: 'exclude',
      failOn: 'warning',
      format: 'json',
      lock: 'cached',
      noLockMutation: true,
      scope: {
        exclude: ['.agents/notes/**', '.scratch/**', 'tmp/**'],
      },
    });
    expect(parsed.diagnostics).toEqual([]);
  });

  test('accepts canonical enum flag values alongside value aliases', () => {
    const parsed = parseWardenCommandArgs([
      '--format',
      'github',
      '--lock',
      'refresh',
      '--drafts',
      'only',
    ]);

    expect(parsed.cli).toMatchObject({
      drafts: 'only',
      format: 'github',
      lock: 'refresh',
    });
    expect(parsed.diagnostics).toEqual([]);
  });

  test('reports invalid canonical enum flag values', () => {
    const parsed = parseWardenCommandArgs(['--format', 'xml']);

    expect(parsed.diagnostics[0]?.message).toContain(
      'Invalid --format value "xml". Expected one of: summary, github, json.'
    );
  });

  test('parses --fix as a boolean flag', () => {
    expect(parseWardenCommandArgs(['--fix']).fix).toBe(true);
    expect(parseWardenCommandArgs(['--fix']).diagnostics).toEqual([]);
  });

  test('defaults --fix to false when absent', () => {
    expect(parseWardenCommandArgs([]).fix).toBe(false);
  });
});

describe('runWardenCommand', () => {
  test.each(['flag', 'env'])(
    'reports an evaluated topo ID separately from a %s selector label',
    async (selection) => {
      const dir = makeTempDir();
      const selector = './src/app.ts';
      try {
        mkdirSync(join(dir, 'src'), { recursive: true });
        writeFileSync(
          join(dir, selector),
          `import { topo } from ${JSON.stringify(coreModuleUrl)};\nexport const graph = topo('actual-app', []);\n`
        );

        const result = await runWardenCommand({
          args: [
            ...(selection === 'flag' ? ['--apps', selector] : []),
            '--depth',
            'topo',
            '--lock',
            'skip',
          ],
          cwd: dir,
          env: selection === 'env' ? { TRAILS_APPS: selector } : {},
        });

        expect(result.exitCode).toBe(0);
        expect(result.evaluatedTopoId).toBe('actual-app');
        expect(result.report.topoNames).toEqual([selector]);
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );

  test('pre-push preset is permissive when no app topo can be discovered', async () => {
    const dir = makeTempDir();
    try {
      const result = await runWardenCommand({
        args: ['--pre-push', '--lock', 'skip'],
        cwd: dir,
        env: {},
      });

      expect(result.exitCode).toBe(0);
      expect(
        result.report.diagnostics.some(
          (diagnostic) => diagnostic.rule === 'topo-load'
        )
      ).toBe(false);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('fails and says so when it finds no app to check', async () => {
    const dir = makeTempDir();
    try {
      const result = await runWardenCommand({ args: [], cwd: dir, env: {} });

      expect(result.exitCode).toBe(1);
      expect(result.output).toContain('**Result: FAIL**');
      expect(result.report.diagnostics).toEqual([
        expect.objectContaining({
          message: expect.stringContaining('No Trails app could be loaded'),
          rule: 'topo-load',
          severity: 'error',
        }),
      ]);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test.each([
    ['by default', []],
    ['with --ci', ['--ci']],
    ['with a selected app', ['--apps', 'demo']],
  ])('fails %s when the app has no lock', async (_name, args) => {
    const dir = makeTempDir();
    try {
      writeDemoApp(dir);
      const result = await runWardenCommand({ args, cwd: dir, env: {} });

      expect(result.exitCode).toBe(1);
      expect(result.report.errorCount).toBe(0);
      expect(result.output).toContain('App "demo" has no trails.lock at');
      expect(result.output).toContain('Run `trails compile`');
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test.each([
    ['--lock', 'skip'],
    ['--depth', 'topo'],
  ])('does not need a lock with %s %s', async (...args) => {
    const dir = makeTempDir();
    try {
      writeDemoApp(dir);
      const result = await runWardenCommand({ args, cwd: dir, env: {} });

      expect(result.exitCode).toBe(0);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('compares the lock beside an app found below the checked root', async () => {
    const dir = makeTempDir();
    try {
      const graph = writeDemoApp(dir);
      const topoGraph = deriveTopoGraph(graph);
      await writeTrailsLock(
        {
          scope: { app: 'demo' },
          summary: { entities: 0, resources: 0, signals: 0, trails: 0 },
          topoGraph,
          topoGraphHash: deriveTopoGraphHash(topoGraph),
          version: TRAILS_LOCK_SCHEMA_VERSION,
        },
        { dir: join(dir, 'apps', 'demo') }
      );
      const result = await runWardenCommand({ args: [], cwd: dir, env: {} });

      expect(result.output).toContain('**Result: PASS**');
      expect(result.exitCode).toBe(0);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('links the documents that a finding names', async () => {
    const dir = makeTempDir();
    try {
      writeFileSync(
        join(dir, 'throws.ts'),
        "trail('a.b', { implementation: () => { throw new Error('no'); } });"
      );
      const result = await runWardenCommand({
        args: ['--depth', 'source'],
        cwd: dir,
        env: {},
      });

      expect(result.output).toContain(
        'Docs: [Trail Rules](https://github.com/outfitter-dev/trails/blob/main/AGENTS.md#trail-rules)'
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('--fix threads through to the runner and reports review-only fixes as skipped', async () => {
    const dir = makeTempDir();
    try {
      const filePath = join(dir, 'legacy.ts');
      const source = '// references authLayer in a note';
      writeFileSync(filePath, source);

      const result = await runWardenCommand({
        args: ['--fix', '--depth', 'source', '--lock', 'skip'],
        cwd: dir,
        env: {},
      });

      expect(result.report.fixes).toBeDefined();
      expect(result.report.fixes?.applied).toBe(0);
      expect(result.report.fixes?.filesChanged).toBe(0);
      expect(result.report.fixes?.skipped).toBeGreaterThanOrEqual(1);
      expect(result.output).toContain('**Fixes:** 0 applied, 0 files changed,');
      // Review-only legacy fixes never rewrite source.
      expect(readFileSync(filePath, 'utf8')).toBe(source);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('rejects an expected app identity before applying source fixes', async () => {
    const dir = makeTempDir();
    try {
      const app = 'apps/alpha/src/app.ts';
      const sourcePath = join(dir, 'legacy.ts');
      const source = 'export const play = trail("play", { crosses: [] });\n';
      mkdirSync(join(dir, 'apps/alpha/src'), { recursive: true });
      writeFileSync(
        join(dir, app),
        `import { topo } from ${JSON.stringify(coreModuleUrl)};\nexport const graph = topo('other', []);\n`
      );
      writeFileSync(sourcePath, source);

      const result = await runWardenCommand({
        args: ['--apps', app, '--depth', 'source', '--fix', '--lock', 'skip'],
        cwd: dir,
        env: {},
        expectedAppBindings: [{ app, expectedAppId: 'alpha' }],
      });

      expect(result.preflightError?.message).toContain(
        'does not match the Config-owned identity "alpha"'
      );
      expect(result.report.fixes).toBeUndefined();
      expect(readFileSync(sourcePath, 'utf8')).toBe(source);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('rejects an expected app boot failure before applying source fixes', async () => {
    const dir = makeTempDir();
    try {
      const app = 'apps/alpha/src/app.ts';
      const sourcePath = join(dir, 'legacy.ts');
      const source = 'export const play = trail("play", { crosses: [] });\n';
      mkdirSync(join(dir, 'apps/alpha/src'), { recursive: true });
      writeFileSync(join(dir, app), `throw new Error('boot fails');\n`);
      writeFileSync(sourcePath, source);

      const result = await runWardenCommand({
        args: ['--apps', app, '--depth', 'source', '--fix', '--lock', 'skip'],
        cwd: dir,
        env: {},
        expectedAppBindings: [{ app, expectedAppId: 'alpha' }],
      });

      expect(result.preflightError?.message).toContain(
        'Unable to prove the Config-owned identity "alpha"'
      );
      expect(result.report.fixes).toBeUndefined();
      expect(readFileSync(sourcePath, 'utf8')).toBe(source);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('applies source fixes after proving an expected app identity', async () => {
    const dir = makeTempDir();
    try {
      const app = 'apps/alpha/src/app.ts';
      const sourcePath = join(dir, 'legacy.ts');
      mkdirSync(join(dir, 'apps/alpha/src'), { recursive: true });
      writeFileSync(
        join(dir, app),
        `import { topo } from ${JSON.stringify(coreModuleUrl)};\nexport const graph = topo('alpha', []);\n`
      );
      writeFileSync(
        sourcePath,
        'export const play = trail("play", { crosses: [] });\n'
      );

      const result = await runWardenCommand({
        args: ['--apps', app, '--depth', 'source', '--fix', '--lock', 'skip'],
        cwd: dir,
        env: {},
        expectedAppBindings: [
          { app, expectedAppId: 'alpha', rootDir: join(dir, 'apps/alpha') },
        ],
      });

      expect(result.preflightError).toBeUndefined();
      expect(result.report.topoNames).toEqual(['alpha']);
      expect(result).not.toHaveProperty('evaluatedTopoId');
      expect(result.report.fixes).toMatchObject({
        applied: 1,
        filesChanged: 1,
      });
      expect(readFileSync(sourcePath, 'utf8')).toContain('composes: []');
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  describe('fixes beside a saved lock', () => {
    const app = 'apps/alpha/src/app.ts';
    const retiredSource =
      'export const play = trail("play", { crosses: [] });\n';

    const runFix = async (
      args: readonly string[],
      lock: string | undefined,
      previewFixes = false
    ) => {
      const dir = makeTempDir();
      try {
        const appRoot = join(dir, 'apps/alpha');
        const sourcePath = join(dir, 'legacy.ts');
        mkdirSync(join(appRoot, 'src'), { recursive: true });
        writeFileSync(
          join(dir, app),
          `import { topo } from ${JSON.stringify(coreModuleUrl)};\nexport const graph = topo('alpha', []);\n`
        );
        writeFileSync(sourcePath, retiredSource);
        if (lock !== undefined) {
          writeFileSync(join(appRoot, 'trails.lock'), lock);
        }
        const result = await runWardenCommand({
          args: ['--apps', app, '--fix', ...args],
          cwd: dir,
          env: {},
          expectedAppBindings: [
            { app, expectedAppId: 'alpha', rootDir: appRoot },
          ],
          previewFixes,
        });
        return { result, source: readFileSync(sourcePath, 'utf8') };
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    };

    test.each([
      { args: [], name: 'the default depth' },
      { args: ['--depth', 'topo'], name: 'topo depth' },
    ])(
      'applies none at $name when a configured app has an invalid lock',
      async ({ args }) => {
        const { result, source } = await runFix(args, '{corrupt');

        expect(source).toBe(retiredSource);
        expect(result.exitCode).toBe(1);
        expect(result.report.fixes).toMatchObject({
          applied: 0,
          filesChanged: 0,
          skipped: 1,
          withheldReason: expect.stringContaining('alpha: '),
        });
        expect(result.report.drift?.blockedReason).toBeDefined();
        expect(result.report.diagnostics).toContainEqual(
          expect.objectContaining({ rule: 'no-retired-cross-vocabulary' })
        );
        expect(result.summary).toContain('**Fixes:** none applied');
      }
    );

    test('previews none when a configured app has an invalid lock', async () => {
      const { result } = await runFix([], '{corrupt', true);

      expect(result.report.fixes).toMatchObject({ applied: 0, skipped: 1 });
      expect(result.report.fixes?.withheldReason).toBeDefined();
    });

    test.each([
      { args: ['--depth', 'source'], lock: '{corrupt', name: 'source depth' },
      { args: ['--lock', 'skip'], lock: '{corrupt', name: 'a skipped lock' },
      { args: [], lock: undefined, name: 'a missing lock' },
    ])('still applies them with $name', async ({ args, lock }) => {
      const { result, source } = await runFix(args, lock);

      expect(source).toContain('composes: []');
      expect(result.report.fixes).toMatchObject({ applied: 1 });
      expect(result.report.fixes?.withheldReason).toBeUndefined();
    });
  });

  describe('runWarden fixes with a topo the caller loaded', () => {
    const retiredSource =
      'export const play = trail("play", { crosses: [] });\n';

    const runFix = async (
      appRoot: string,
      configured: boolean,
      initialSource = retiredSource
    ) => {
      const dir = makeTempDir();
      try {
        const sourcePath = join(dir, 'legacy.ts');
        mkdirSync(join(dir, appRoot), { recursive: true });
        writeFileSync(sourcePath, initialSource);
        writeFileSync(join(dir, appRoot, 'trails.lock'), '{corrupt');
        writeFileSync(
          join(dir, 'trails.config.json'),
          JSON.stringify(
            configured
              ? { workspace: { apps: { alpha: { root: appRoot } } } }
              : {}
          )
        );
        const report = await runWarden({
          fix: true,
          rootDir: dir,
          topo: topo('alpha', []),
        });
        return { report, source: readFileSync(sourcePath, 'utf8') };
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    };

    test.each(['.', 'apps/alpha'])(
      'applies none when the configured app at %s has an invalid lock',
      async (appRoot) => {
        const { report, source } = await runFix(appRoot, true);

        expect(source).toBe(retiredSource);
        expect(report.passed).toBe(false);
        expect(report.fixes).toMatchObject({
          applied: 0,
          withheldReason: expect.stringContaining('alpha: '),
        });
      }
    );

    test('fails even when the source is clean and the lock is in another folder', async () => {
      const { report } = await runFix('apps/alpha', true, 'export {};\n');

      expect(report.errorCount).toBe(0);
      expect(report.passed).toBe(false);
      expect(report.drift?.blockedReason).toContain('alpha: ');
    });

    test('still applies them for a standalone app', async () => {
      const { report, source } = await runFix('.', false);

      expect(source).toContain('composes: []');
      expect(report.fixes?.withheldReason).toBeUndefined();
    });
  });

  test('does not load expected app bindings for source checks without fixes', async () => {
    const dir = makeTempDir();
    try {
      const app = 'apps/alpha/src/app.ts';
      mkdirSync(join(dir, 'apps/alpha/src'), { recursive: true });
      writeFileSync(join(dir, app), `throw new Error('must not load');\n`);
      writeFileSync(join(dir, 'source.ts'), 'export const value = 1;\n');

      const result = await runWardenCommand({
        args: ['--apps', app, '--depth', 'source', '--lock', 'skip'],
        cwd: dir,
        env: {},
        expectedAppBindings: [{ app, expectedAppId: 'alpha' }],
      });

      expect(result.preflightError).toBeUndefined();
      expect(result.report.fixes).toBeUndefined();
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('omits the fix summary when --fix is not passed', async () => {
    const dir = makeTempDir();
    try {
      writeFileSync(
        join(dir, 'legacy.ts'),
        '// references authLayer in a note'
      );

      const result = await runWardenCommand({
        args: ['--depth', 'source', '--lock', 'skip'],
        cwd: dir,
        env: {},
      });

      expect(result.report.fixes).toBeUndefined();
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('--fix JSON output includes the fix summary', async () => {
    const dir = makeTempDir();
    try {
      writeFileSync(
        join(dir, 'legacy.ts'),
        '// references authLayer in a note'
      );

      const result = await runWardenCommand({
        args: [
          '--fix',
          '--format',
          'json',
          '--depth',
          'source',
          '--lock',
          'skip',
        ],
        cwd: dir,
        env: {},
      });
      const output = JSON.parse(result.output) as {
        readonly fixes?: {
          readonly applied: number;
          readonly filesChanged: number;
          readonly skipped: number;
        };
      };

      expect(output.fixes).toEqual(result.report.fixes);
      expect(output.fixes?.applied).toBe(0);
      expect(output.fixes?.filesChanged).toBe(0);
      expect(output.fixes?.skipped).toBeGreaterThanOrEqual(1);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('ci preset fails when topo-aware checks cannot load an app', async () => {
    const dir = makeTempDir();
    try {
      const result = await runWardenCommand({
        args: ['--ci', '--lock', 'skip', '--format', 'json'],
        cwd: dir,
        env: {},
      });
      const output = JSON.parse(result.output) as {
        readonly diagnostics: readonly { readonly rule: string }[];
      };

      expect(result.exitCode).toBe(1);
      expect(output.diagnostics[0]?.rule).toBe('topo-load');
      expect(result.report.diagnostics[0]).toMatchObject({
        rule: 'topo-load',
        severity: 'error',
      });
      expect(result.report.diagnostics[0]?.message).toContain('--apps');
      expect(result.report.diagnostics[0]?.message).not.toContain('--module');
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('ci topo ambiguity diagnostics point at warden app selection', async () => {
    const dir = makeTempDir();
    try {
      mkdirSync(join(dir, 'apps', 'primary', 'src'), { recursive: true });
      mkdirSync(join(dir, 'apps', 'admin', 'src'), { recursive: true });
      writeFileSync(
        join(dir, 'apps', 'primary', 'src', 'app.ts'),
        'export {};\n'
      );
      writeFileSync(
        join(dir, 'apps', 'admin', 'src', 'app.ts'),
        'export {};\n'
      );

      const result = await runWardenCommand({
        args: ['--ci', '--lock', 'skip', '--format', 'json'],
        cwd: dir,
        env: {},
      });

      expect(result.exitCode).toBe(1);
      expect(result.report.diagnostics[0]).toMatchObject({
        rule: 'topo-load',
        severity: 'error',
      });
      expect(result.report.diagnostics[0]?.message).toContain('--apps');
      expect(result.report.diagnostics[0]?.message).not.toContain('--module');
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('loads a root trails.config.ts warden section when present', async () => {
    const dir = makeTempDir();
    try {
      writeFileSync(
        join(dir, 'trails.config.ts'),
        `export default { warden: { depth: 'source', lock: 'skip' } };\n`
      );

      const result = await runWardenCommand({ cwd: dir, env: {} });

      expect(result.exitCode).toBe(0);
      expect(result.report.effectiveConfig).toMatchObject({
        depth: 'source',
        lock: 'skip',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('loads a root trails.config.json warden section when present', async () => {
    const dir = makeTempDir();
    try {
      writeFileSync(
        join(dir, 'trails.config.json'),
        `${JSON.stringify({ warden: { depth: 'source', lock: 'skip' } })}\n`
      );

      const result = await runWardenCommand({ cwd: dir, env: {} });

      expect(result.exitCode).toBe(0);
      expect(result.report.effectiveConfig).toMatchObject({
        depth: 'source',
        lock: 'skip',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('reports static workspace identity failures instead of rejecting the command', async () => {
    const dir = makeTempDir();
    try {
      writeFileSync(
        join(dir, 'trails.config.ts'),
        `const apps = { configured: { root: 'apps/configured' } };
export default {
  workspace: { apps },
  warden: { depth: 'project', lock: 'skip' },
};
`
      );

      const result = await runWardenCommand({
        args: ['--format', 'json'],
        cwd: dir,
        env: {},
      });

      expect(result.exitCode).toBe(1);
      expect(result.report.diagnostics).toContainEqual(
        expect.objectContaining({
          filePath: join(dir, 'trails.config.ts'),
          message: expect.stringContaining(
            'Failed to inspect Trails project identity'
          ),
          rule: 'warden-config',
          severity: 'error',
        })
      );
      expect(() => JSON.parse(result.output)).not.toThrow();
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('uses an explicit config path for workspace lock ownership', async () => {
    const dir = makeTempDir();
    try {
      const workspaceRoot = join(dir, 'custom');
      mkdirSync(join(workspaceRoot, 'apps', 'configured', 'src'), {
        recursive: true,
      });
      mkdirSync(join(workspaceRoot, 'ignored'), { recursive: true });
      mkdirSync(join(workspaceRoot, 'visible'), { recursive: true });
      writeFileSync(
        join(workspaceRoot, 'trails.config.ts'),
        `export default {
  workspace: { apps: { configured: { root: 'apps/configured' } } },
  warden: {
    depth: 'project',
    lock: 'skip',
    scope: { exclude: ['custom/ignored/**'] },
  },
};
`
      );
      writeFileSync(
        join(workspaceRoot, 'apps', 'configured', 'src', 'app.ts'),
        'export {};\n'
      );
      writeFileSync(join(workspaceRoot, 'trails.lock'), '{}\n');
      writeFileSync(join(workspaceRoot, 'ignored', 'trails.lock'), '{}\n');
      writeFileSync(join(workspaceRoot, 'visible', 'trails.lock'), '{}\n');

      const result = await runWardenCommand({
        args: [
          '--config-path',
          'custom/trails.config.ts',
          '--format',
          'github',
        ],
        cwd: dir,
        env: {},
      });

      expect(result.report.effectiveConfig).toMatchObject({
        depth: 'project',
        lock: 'skip',
      });
      expect(result.exitCode).toBe(1);
      expect(result.report.diagnostics).toContainEqual(
        expect.objectContaining({
          code: 'forbidden-workspace-aggregate',
          filePath: 'custom/trails.lock',
          rule: 'workspace-lock-ownership',
          severity: 'error',
        })
      );
      expect(result.report.diagnostics).toContainEqual(
        expect.objectContaining({
          code: 'unconfigured-app-lock',
          filePath: 'custom/visible/trails.lock',
          rule: 'workspace-lock-ownership',
          severity: 'warn',
        })
      );
      expect(result.report.diagnostics).not.toContainEqual(
        expect.objectContaining({
          filePath: 'custom/ignored/trails.lock',
          rule: 'workspace-lock-ownership',
        })
      );
      expect(result.output).toContain(
        '::error file=custom/trails.lock,line=1::workspace-lock-ownership:'
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('derives topo targets from workspace identity at an explicit config path', async () => {
    const dir = makeTempDir();
    try {
      const workspaceRoot = join(dir, 'custom');
      for (const appId of ['alpha', 'admin']) {
        const sourceDir = join(workspaceRoot, 'apps', appId, 'src');
        mkdirSync(sourceDir, { recursive: true });
        writeFileSync(
          join(sourceDir, 'app.ts'),
          `import { topo } from ${JSON.stringify(coreModuleUrl)};\nexport const graph = topo(${JSON.stringify(appId)}, []);\n`
        );
      }
      writeFileSync(
        join(workspaceRoot, 'project.config.ts'),
        `export default {
  workspace: {
    apps: {
      admin: { root: 'apps/admin' },
      alpha: { root: 'apps/alpha' },
    },
  },
  warden: { depth: 'topo', lock: 'skip' },
};
`
      );

      const result = await runWardenCommand({
        args: ['--config-path', 'custom/project.config.ts', '--format', 'json'],
        cwd: dir,
        env: {},
      });

      expect(result.report.topoNames).toEqual(['admin', 'alpha']);
      expect(result).not.toHaveProperty('evaluatedTopoId');
      expect(result.report.effectiveConfig?.apps).toBeUndefined();
      expect(result.report.diagnostics).not.toContainEqual(
        expect.objectContaining({ rule: 'topo-load' })
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('checks a standalone project nested in a configured app by itself', async () => {
    const dir = makeTempDir();
    try {
      const appRoot = join(dir, 'apps', 'demo');
      const nestedRoot = join(appRoot, 'examples', 'starter');
      for (const [appId, projectRoot] of [
        ['demo', appRoot],
        ['starter', nestedRoot],
      ] as const) {
        mkdirSync(join(projectRoot, 'src'), { recursive: true });
        writeFileSync(
          join(projectRoot, 'src', 'app.ts'),
          `import { topo } from ${JSON.stringify(coreModuleUrl)};\nexport const graph = topo(${JSON.stringify(appId)}, []);\n`
        );
        writeFileSync(
          join(projectRoot, 'package.json'),
          JSON.stringify({ dependencies: { '@ontrails/core': '*' } })
        );
      }
      writeFileSync(
        join(dir, 'trails.config.ts'),
        `export default { workspace: { apps: { demo: { root: 'apps/demo' } } } };\n`
      );
      writeFileSync(join(appRoot, 'src', 'check.sh'), unsafeDevPermitScript());
      const check = async (
        cwd: string,
        args: readonly string[] = [],
        env: Record<string, string> = {}
      ) => {
        const { report } = await runWardenCommand({
          args: ['--lock', 'skip', '--format', 'json', ...args],
          cwd,
          env: { TRAILS_DEPTH: 'topo', ...env },
        });
        return report;
      };
      const checkedTopos = async (cwd: string, args?: readonly string[]) => {
        const report = await check(cwd, args);
        return report.topoNames;
      };
      const surroundingSource = expect.objectContaining({
        filePath: join(appRoot, 'src', 'check.sh'),
      });

      expect(await checkedTopos(nestedRoot)).toEqual(['starter']);
      expect(await checkedTopos(join(nestedRoot, 'src'))).toEqual(['starter']);
      // Naming the surrounding app also scans its source.
      for (const [args, env] of [
        [['--apps', 'demo'], {}],
        [[], { TRAILS_APPS: 'demo' }],
      ] as const) {
        const report = await check(
          nestedRoot,
          ['--depth', 'all', ...args],
          env
        );
        expect(report.topoNames).toEqual(['demo']);
        expect(report.diagnostics).toContainEqual(surroundingSource);
      }
      const own = await check(nestedRoot, ['--depth', 'all']);
      expect(own.diagnostics).not.toContainEqual(surroundingSource);
      // A compiled lock marks the same root, and a named config still wins.
      writeFileSync(join(nestedRoot, 'trails.lock'), '{}\n');
      expect(
        await checkedTopos(nestedRoot, [
          '--config-path',
          join(dir, 'trails.config.ts'),
        ])
      ).toEqual(['demo']);
      expect(await checkedTopos(join(nestedRoot, 'src'))).toEqual(['starter']);
      expect(await checkedTopos(appRoot)).toEqual(['demo']);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('applies Warden scope excludes from project config', async () => {
    const dir = makeTempDir();
    try {
      mkdirSync(join(dir, '.agents', 'notes'), { recursive: true });
      mkdirSync(join(dir, '.agents', 'skills', 'demo'), { recursive: true });
      writeFileSync(
        join(dir, 'trails.config.json'),
        `${JSON.stringify({
          warden: {
            depth: 'source',
            lock: 'skip',
            scope: { exclude: ['.agents/notes/**'] },
          },
        })}\n`
      );
      writeFileSync(
        join(dir, '.agents', 'notes', 'scratch.sh'),
        unsafeDevPermitScript()
      );
      writeFileSync(
        join(dir, '.agents', 'skills', 'demo', 'SKILL.sh'),
        unsafeDevPermitScript()
      );

      const result = await runWardenCommand({
        args: ['--format', 'json'],
        cwd: dir,
        env: {},
      });

      const diagnosticPaths = result.report.diagnostics.map(
        (diagnostic) => diagnostic.filePath
      );
      expect(diagnosticPaths).not.toContain(
        join(dir, '.agents', 'notes', 'scratch.sh')
      );
      expect(diagnosticPaths).toContain(
        join(dir, '.agents', 'skills', 'demo', 'SKILL.sh')
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('lets CLI scope excludes override project config', async () => {
    const dir = makeTempDir();
    try {
      mkdirSync(join(dir, '.agents', 'notes'), { recursive: true });
      mkdirSync(join(dir, '.agents', 'skills', 'demo'), { recursive: true });
      writeFileSync(
        join(dir, 'trails.config.json'),
        `${JSON.stringify({
          warden: {
            depth: 'source',
            lock: 'skip',
            scope: { exclude: ['.agents/skills/**'] },
          },
        })}\n`
      );
      writeFileSync(
        join(dir, '.agents', 'notes', 'scratch.sh'),
        unsafeDevPermitScript()
      );
      writeFileSync(
        join(dir, '.agents', 'skills', 'demo', 'SKILL.sh'),
        unsafeDevPermitScript()
      );

      const result = await runWardenCommand({
        args: ['--format', 'json', '--scope-exclude', '.agents/notes/**'],
        cwd: dir,
        env: {},
      });

      const diagnosticPaths = result.report.diagnostics.map(
        (diagnostic) => diagnostic.filePath
      );
      expect(diagnosticPaths).not.toContain(
        join(dir, '.agents', 'notes', 'scratch.sh')
      );
      expect(diagnosticPaths).toContain(
        join(dir, '.agents', 'skills', 'demo', 'SKILL.sh')
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('discovers root config and project-local rules from nested cwd', async () => {
    const dir = makeTempDir();
    try {
      const nested = join(dir, 'packages', 'app', 'src');
      mkdirSync(join(dir, '.trails'), { recursive: true });
      mkdirSync(nested, { recursive: true });
      writeFileSync(
        join(dir, 'trails.config.ts'),
        `export default { warden: { depth: 'source', lock: 'skip' } };\n`
      );
      writeFileSync(
        join(dir, '.trails', 'rules.ts'),
        `export const rule = {
  name: 'nested-root-project-rule',
  severity: 'error',
  description: 'Nested cwd fixture rule.',
  check(sourceCode, filePath) {
    return sourceCode.includes('nestedRootProblem')
      ? [{ filePath, line: 1, message: 'Nested root fixture marker found.', rule: 'nested-root-project-rule', severity: 'error' }]
      : [];
  },
};\n`
      );
      const sourcePath = join(dir, 'fixture.ts');
      writeFileSync(sourcePath, 'const nestedRootProblem = 1;\n');

      const result = await runWardenCommand({ cwd: nested, env: {} });

      expect(result.report.effectiveConfig).toMatchObject({
        depth: 'source',
        lock: 'skip',
      });
      expect(result.report.diagnostics).toContainEqual(
        expect.objectContaining({
          filePath: sourcePath,
          message: 'Nested root fixture marker found.',
          rule: 'nested-root-project-rule',
        })
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('explicit --root-dir wins over nested cwd discovery', async () => {
    const dir = makeTempDir();
    try {
      const explicitRoot = join(dir, 'explicit');
      const discoveredRoot = join(dir, 'discovered');
      const nested = join(discoveredRoot, 'packages', 'app', 'src');
      mkdirSync(explicitRoot, { recursive: true });
      mkdirSync(nested, { recursive: true });
      writeFileSync(
        join(explicitRoot, 'trails.config.ts'),
        `export default { warden: { depth: 'source', lock: 'skip' } };\n`
      );
      writeFileSync(
        join(discoveredRoot, 'trails.config.ts'),
        `export default { warden: { depth: 'project', lock: 'skip' } };\n`
      );

      const result = await runWardenCommand({
        args: ['--root-dir', explicitRoot],
        cwd: nested,
        env: {},
      });

      expect(result.report.effectiveConfig).toMatchObject({
        depth: 'source',
        lock: 'skip',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });
});
