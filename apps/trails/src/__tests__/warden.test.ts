import type { ActionResultContext } from '@ontrails/cli';
import {
  deriveTrailsDir,
  Result,
  topo,
  trail,
  ValidationError,
} from '@ontrails/core';
import {
  deriveTopoGraph,
  deriveTopoGraphHash,
  LOCK_MANIFEST_SCHEMA_VERSION,
  writeLockManifest,
  writeTrailsLock,
} from '@ontrails/topography';
import { describe, expect, test } from 'bun:test';
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expectErr, expectOk } from '@ontrails/testing';
import type { TrailsLock } from '@ontrails/topography';
import { z } from 'zod';

import { projectFiles } from '../project-files.js';
import { applyWardenExitCode, tryWardenOutput } from '../run-warden.js';
import { wardenGuideTrail } from '../trails/warden-guide.js';
import { buildWardenCommandArgs, wardenTrail } from '../trails/warden.js';
import { runTrail } from './run-trail.fixture.js';

const wardenBinPath = fileURLToPath(
  new URL('../../../../packages/warden/bin/warden.ts', import.meta.url)
);
const trailsBinPath = fileURLToPath(
  new URL('../../bin/trails.ts', import.meta.url)
);
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const cliTimeoutMs = 60_000;
const wardenExampleReplayCliTimeoutMs = 120_000;
const wardenExampleReplayTestTimeoutMs = 150_000;
const coreModuleUrl = import.meta.resolve('@ontrails/core');

const makeTempDir = (): string => {
  const dir = join(
    tmpdir(),
    `trails-warden-test-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  mkdirSync(dir, { recursive: true });
  return realpathSync(dir);
};

interface WardenJsonOutput {
  readonly diagnostics: readonly {
    readonly guidance?: {
      readonly summary: string;
    };
    readonly rule: string;
    readonly severity: 'error' | 'warn';
  }[];
  readonly passed: boolean;
  readonly executedAppId?: string;
  readonly project?: unknown;
  readonly summary: {
    readonly errors: number;
    readonly warnings: number;
  };
}

interface CliRun {
  readonly exitCode: number;
  readonly json: WardenJsonOutput;
  readonly stderr: string;
  readonly stdout: string;
}

interface RawCliRun {
  readonly exitCode: number;
  readonly stderr: string;
  readonly stdout: string;
}

const runRawCli = (
  binPath: string,
  args: readonly string[],
  cwd: string,
  timeoutMs: number = cliTimeoutMs
): RawCliRun => {
  const command = [process.execPath, binPath, ...args];
  const proc = Bun.spawnSync({
    cmd: command,
    cwd,
    env: { ...process.env, NO_COLOR: '1' } as Record<string, string>,
    stderr: 'pipe',
    stdout: 'pipe',
    timeout: timeoutMs,
  });
  const stdout = proc.stdout.toString();
  const stderr = proc.stderr.toString();
  const signalCode = proc.signalCode ?? undefined;
  if (proc.exitedDueToTimeout || signalCode !== undefined) {
    throw new Error(
      [
        `Warden CLI subprocess ${proc.exitedDueToTimeout ? 'timed out' : 'terminated'} before producing raw output.`,
        `command: ${command.join(' ')}`,
        `cwd: ${cwd}`,
        ...(proc.exitedDueToTimeout ? [`timeoutMs: ${timeoutMs}`] : []),
        `exitCode: ${proc.exitCode ?? 'null'}`,
        `signal: ${signalCode ?? 'null'}`,
        `stdout: ${stdout}`,
        `stderr: ${stderr}`,
      ].join('\n')
    );
  }

  return {
    exitCode: proc.exitCode ?? -1,
    stderr,
    stdout,
  };
};

const runCli = (
  binPath: string,
  args: readonly string[],
  cwd: string
): CliRun => {
  const command = [process.execPath, binPath, ...args];
  const proc = Bun.spawnSync({
    cmd: command,
    cwd,
    env: { ...process.env, NO_COLOR: '1' } as Record<string, string>,
    stderr: 'pipe',
    stdout: 'pipe',
    timeout: cliTimeoutMs,
  });
  const stdout = proc.stdout.toString();
  const stderr = proc.stderr.toString();
  const signalCode = proc.signalCode ?? undefined;
  if (proc.exitedDueToTimeout || signalCode !== undefined) {
    throw new Error(
      [
        `Warden CLI subprocess ${proc.exitedDueToTimeout ? 'timed out' : 'terminated'} before producing JSON output.`,
        `command: ${command.join(' ')}`,
        `cwd: ${cwd}`,
        ...(proc.exitedDueToTimeout ? [`timeoutMs: ${cliTimeoutMs}`] : []),
        `exitCode: ${proc.exitCode ?? 'null'}`,
        `signal: ${signalCode ?? 'null'}`,
        `stdout: ${stdout}`,
        `stderr: ${stderr}`,
      ].join('\n')
    );
  }

  let json: WardenJsonOutput;
  try {
    json = JSON.parse(stdout) as WardenJsonOutput;
  } catch (error) {
    throw new Error(
      [
        `Failed to parse JSON output from ${binPath}`,
        `command: ${command.join(' ')}`,
        `cwd: ${cwd}`,
        `exitCode: ${proc.exitCode ?? 'null'}`,
        `signal: ${proc.signalCode ?? 'null'}`,
        `stdout: ${stdout}`,
        `stderr: ${stderr}`,
      ].join('\n'),
      { cause: error }
    );
  }

  return {
    exitCode: proc.exitCode ?? -1,
    json,
    stderr,
    stdout,
  };
};

const writeProjectOnlyErrorFixture = (dir: string): void => {
  writeFileSync(
    join(dir, 'project-only.ts'),
    `trail('entity.show', {
  on: ['entity.changed'],
  implementation: async () => Result.ok({ ok: true }),
});`
  );
};

const writeAllDepthWarningFixture = (dir: string): void => {
  writeFileSync(
    join(dir, 'warning-only.ts'),
    `trail('entity.show', {
  input: z.object({ firstName: z.string() }),
  fields: {
    firstName: { label: 'First Name' },
  },
  implementation: async () => Result.ok({ ok: true }),
});`
  );
};

const writeConfiguredWorkspaceFixture = (dir: string): void => {
  writeFileSync(
    join(dir, 'trails.config.json'),
    `${JSON.stringify(
      {
        workspace: {
          apps: {
            alpha: { root: 'apps/alpha' },
            beta: { root: 'apps/beta' },
          },
        },
      },
      null,
      2
    )}\n`
  );
  for (const appId of ['alpha', 'beta']) {
    mkdirSync(join(dir, 'apps', appId, 'src'), { recursive: true });
    writeFileSync(
      join(dir, 'apps', appId, 'src', 'app.ts'),
      `import { topo } from ${JSON.stringify(coreModuleUrl)};\nexport const app = topo('${appId}', []);\n`
    );
  }
};

const writeAppManifest = (
  rootDir: string,
  appId: string,
  hash: string
): Promise<string> =>
  writeLockManifest(
    {
      artifacts: [{ path: 'topo.lock', role: 'topo', sha256: hash }],
      scope: { app: appId },
      summary: { entities: 0, resources: 0, signals: 0, trails: 0 },
      version: LOCK_MANIFEST_SCHEMA_VERSION,
    },
    { dir: deriveTrailsDir({ rootDir }) }
  );

const writeAppRootLock = (
  rootDir: string,
  appId: string,
  topoGraph: ReturnType<typeof deriveTopoGraph>
): Promise<string> =>
  writeTrailsLock(
    {
      scope: { app: appId },
      summary: {
        entities: topoGraph.entries.filter((entry) => entry.kind === 'entity')
          .length,
        resources: topoGraph.entries.filter(
          (entry) => entry.kind === 'resource'
        ).length,
        signals: topoGraph.entries.filter((entry) => entry.kind === 'signal')
          .length,
        trails: topoGraph.entries.filter((entry) => entry.kind === 'trail')
          .length,
      },
      topoGraph: topoGraph as TrailsLock['topoGraph'],
      topoGraphHash: deriveTopoGraphHash(topoGraph),
      version: 5,
    },
    { dir: rootDir }
  );

/**
 * Write a configured workspace whose `alpha` lock contradicts its own recorded
 * evidence, either by emptying the embedded graph or by inflating the summary.
 */
const writeInvalidWorkspaceLockFixture = async (
  dir: string,
  corruption: 'graph' | 'summary'
): Promise<void> => {
  writeConfiguredWorkspaceFixture(dir);
  const alpha = topo('alpha', {
    alphaRead: trail('alpha.read', {
      implementation: () => Result.ok(),
      input: z.object({}),
      intent: 'read',
    }),
  });
  const beta = topo('beta', {});
  const alphaGraph = deriveTopoGraph(alpha);
  const betaGraph = deriveTopoGraph(beta);
  await writeAppManifest(
    join(dir, 'apps', 'alpha'),
    'alpha',
    deriveTopoGraphHash(alphaGraph)
  );
  await writeAppManifest(
    join(dir, 'apps', 'beta'),
    'beta',
    deriveTopoGraphHash(betaGraph)
  );
  await writeAppRootLock(join(dir, 'apps', 'alpha'), 'alpha', alphaGraph);
  await writeAppRootLock(join(dir, 'apps', 'beta'), 'beta', betaGraph);
  const lockPath = join(dir, 'apps', 'alpha', 'trails.lock');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8')) as {
    summary: { trails: number };
    topoGraph: { entries: unknown[] };
  };
  if (corruption === 'graph') {
    lock.topoGraph.entries = [];
  } else {
    lock.summary.trails += 1;
  }
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
};

describe('trails warden', () => {
  test(
    'keeps a fresh app root out of a parent workspace with a sibling violation',
    () => {
      const parent = makeTempDir();
      try {
        const app = join(parent, 'app');
        const sibling = join(parent, 'trailblazing');
        mkdirSync(join(app, 'src', 'trails'), { recursive: true });
        mkdirSync(join(sibling, 'scripts'), { recursive: true });
        mkdirSync(join(sibling, 'hike', 'bin'), { recursive: true });
        mkdirSync(join(parent, 'trails'), { recursive: true });
        writeFileSync(join(app, 'package.json'), '{"name":"fresh-app"}\n');
        writeFileSync(
          join(sibling, 'package.json'),
          '{"name":"trailblazing"}\n'
        );
        writeFileSync(
          join(sibling, 'hike', 'package.json'),
          '{"name":"@trailwork/hike","exports":"./bin/hike-trails.ts"}\n'
        );
        writeFileSync(
          join(sibling, 'hike', 'bin', 'hike-trails.ts'),
          'export const hike = true;\n'
        );
        writeFileSync(
          join(sibling, 'scripts', 'hike-trails.ts'),
          'import "../hike/bin/hike-trails.ts";\n'
        );
        writeFileSync(
          join(sibling, 'scripts', 'bad.ts'),
          `trail("bad", {
  implementation: async () => {
    throw new Error("boom");
  },
});\n`
        );

        const raw = runCli(
          trailsBinPath,
          ['warden', '--depth', 'source', '--lock', 'skip', '--json'],
          app
        );

        expect(raw.exitCode).toBe(0);
        expect(raw.json.diagnostics).toEqual([]);

        const explicit = runCli(
          trailsBinPath,
          [
            'warden',
            '--root-dir',
            app,
            '--depth',
            'source',
            '--lock',
            'skip',
            '--json',
          ],
          app
        );
        expect(explicit.exitCode).toBe(0);
        expect(explicit.json.diagnostics).toEqual([]);
      } finally {
        rmSync(parent, { force: true, recursive: true });
      }
    },
    cliTimeoutMs
  );

  test(
    'scans the owning app when cwd is an incidental nested trails directory',
    () => {
      const root = makeTempDir();
      try {
        const nested = join(root, 'src', 'features', 'trails');
        mkdirSync(join(root, 'src', 'trails'), { recursive: true });
        mkdirSync(nested, { recursive: true });
        writeFileSync(
          join(root, 'src', 'bad.ts'),
          `trail("bad", {
  implementation: async () => {
    throw new Error("boom");
  },
});\n`
        );

        const raw = runCli(
          trailsBinPath,
          ['warden', '--depth', 'source', '--lock', 'skip', '--json'],
          nested
        );

        expect(raw.json.project).toMatchObject({
          projectRoot: realpathSync(root),
        });
        expect(raw.exitCode).toBe(1);
        expect(raw.json.diagnostics).toContainEqual(
          expect.objectContaining({ rule: 'no-throw-in-implementation' })
        );
      } finally {
        rmSync(root, { force: true, recursive: true });
      }
    },
    cliTimeoutMs
  );

  test('declares write intent because --fix can mutate source files', () => {
    expect(wardenTrail.intent).toBe('write');
  });

  test('declares public permit access for the local governance command', () => {
    expect(wardenTrail.permit).toBe('public');
  });

  test('renders final Warden flags into the shared command surface', () => {
    const args = buildWardenCommandArgs({
      adapterCheck: true,
      apps: ['trails', 'demo'],
      cached: true,
      ci: true,
      depth: 'topo',
      drafts: 'include',
      excludeDrafts: true,
      failOn: 'error',
      fix: true,
      format: 'summary',
      github: true,
      includeDrafts: false,
      json: false,
      lock: 'auto',
      noLockMutation: true,
      onlyDrafts: false,
      prePush: false,
      refresh: false,
      rootDir: '/project',
      scopeExclude: ['.agents/notes/**', '.scratch/**'],
      skipLock: false,
      strict: true,
      summary: false,
    });

    expect(args).toEqual([
      '--root-dir',
      '/project',
      '--ci',
      '--depth',
      'topo',
      '--strict',
      '--github',
      '--cached',
      '--exclude-drafts',
      '--no-lock-mutation',
      '--fix',
      '--adapter-check',
      '--scope-exclude',
      '.agents/notes/**',
      '--scope-exclude',
      '.scratch/**',
      '--apps',
      'trails,demo',
    ]);
  });

  test.each([
    ['standalone', 'topo', 'evaluated-standalone'],
    ['legacy-module', 'topo', 'evaluated-standalone'],
    ['configured-app', 'topo', 'alpha'],
    ['workspace', 'topo', undefined],
    ['source', 'source', undefined],
    ['configured-source-fix', 'source', undefined],
    ['configured-project-fix', 'project', undefined],
  ] as const)(
    'records only the app actually evaluated by a one-app run (%s)',
    async (selection, depth, expectedAppId) => {
      const dir = makeTempDir();
      const fix =
        selection === 'configured-source-fix' ||
        selection === 'configured-project-fix';
      try {
        if (
          selection === 'configured-app' ||
          selection === 'workspace' ||
          fix
        ) {
          writeConfiguredWorkspaceFixture(dir);
          if (fix) {
            await writeAppRootLock(
              join(dir, 'apps/alpha'),
              'alpha',
              deriveTopoGraph(topo('alpha', {}))
            );
          }
          if (selection === 'workspace') {
            writeFileSync(
              join(dir, 'trails.config.json'),
              JSON.stringify({
                workspace: { apps: { alpha: { root: 'apps/alpha' } } },
              })
            );
          }
        } else {
          mkdirSync(join(dir, 'src'), { recursive: true });
          writeFileSync(
            join(dir, 'src', 'app.ts'),
            `import { topo } from ${JSON.stringify(coreModuleUrl)};\nexport const app = topo('evaluated-standalone', []);\n`
          );
        }
        const result = await runTrail(
          wardenTrail,
          {
            ...(selection === 'configured-app' || fix ? { app: 'alpha' } : {}),
            ...(selection === 'legacy-module'
              ? { apps: ['./src/app.ts'] }
              : {}),
            depth,
            fix,
            format: 'json',
            ...(fix ? {} : { lock: 'skip' as const }),
            rootDir: dir,
          },
          { cwd: dir, env: {} } as never
        );
        expect(result.isOk()).toBe(true);
        if (result.isErr()) {
          throw result.error;
        }
        expect(result.value.passed).toBe(true);
        expect(result.value.diagnostics).toEqual([]);
        const outputs = [
          result.value,
          wardenTrail.output?.parse(result.value),
          JSON.parse(result.value.formatted),
        ];
        for (const output of outputs) {
          if (expectedAppId === undefined) {
            expect(output).not.toHaveProperty('executedAppId');
          } else {
            expect(output).toHaveProperty('executedAppId', expectedAppId);
          }
        }
        if (fix) {
          const cli = runCli(
            trailsBinPath,
            [
              'warden',
              '--depth',
              depth,
              '--fix',
              '--app',
              'alpha',
              '--json',
              '--root-dir',
              dir,
            ],
            repoRoot
          );
          expect(cli.exitCode).toBe(0);
          expect(cli.json).not.toHaveProperty('executedAppId');
        }
        if (selection === 'standalone' || selection === 'legacy-module') {
          const args = [
            '--depth',
            'topo',
            '--lock',
            'skip',
            ...(selection === 'legacy-module'
              ? ['--apps', './src/app.ts']
              : []),
            '--root-dir',
            dir,
            '--format',
            'json',
          ];
          const operator = runCli(trailsBinPath, ['warden', ...args], repoRoot);
          const direct = runCli(wardenBinPath, args, repoRoot);
          expect(operator.exitCode).toBe(0);
          expect(direct.exitCode).toBe(0);
          expect(direct.json).not.toHaveProperty('executedAppId');
          const { project, executedAppId, ...report } = operator.json;
          expect(executedAppId).toBe(expectedAppId);
          expect(project).toMatchObject({ selectedExtent: 'standalone-app' });
          expect(report).toEqual(direct.json);
        }
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );

  test('runs through the shared Warden command and returns formatted output', async () => {
    const dir = makeTempDir();
    try {
      writeFileSync(
        join(dir, 'bad.ts'),
        `trail("hello", {
  implementation: async () => {
    throw new Error("boom");
  },
});`
      );

      const result = await runTrail(
        wardenTrail,
        { depth: 'source', format: 'summary', lock: 'skip', rootDir: dir },
        { cwd: dir, env: {} } as never
      );

      expect(result.isOk()).toBe(true);
      if (result.isErr()) {
        throw result.error;
      }
      expect(result.value.passed).toBe(false);
      expect(result.value.errorCount).toBe(1);
      expect(result.value.diagnostics[0]?.guidance?.summary).toBe(
        'Convert thrown failures in implementations into explicit Result.err() outcomes.'
      );
      expect(result.value.formatted).toContain('## Warden Report');
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('format aliases produce raw Warden formatter output', async () => {
    const dir = makeTempDir();
    try {
      writeFileSync(join(dir, 'empty.ts'), 'export {};');

      const result = await runTrail(
        wardenTrail,
        { depth: 'source', json: true, lock: 'skip', rootDir: dir },
        { cwd: dir, env: {} } as never
      );

      expect(result.isOk()).toBe(true);
      if (result.isErr()) {
        throw result.error;
      }
      expect(JSON.parse(result.value.formatted)).toMatchObject({
        passed: true,
        project: {
          configuredAppIds: [],
          selectedExtent: 'standalone-app',
        },
        summary: { errors: 0, warnings: 0 },
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('renders selection through the effective environment format', async () => {
    const dir = makeTempDir();
    try {
      writeFileSync(join(dir, 'empty.ts'), 'export {};');

      const result = await runTrail(
        wardenTrail,
        { depth: 'source', lock: 'skip', rootDir: dir },
        { cwd: dir, env: { TRAILS_FORMAT: 'json' } } as never
      );

      expect(result.isOk()).toBe(true);
      if (result.isErr()) {
        throw result.error;
      }
      expect(JSON.parse(result.value.formatted)).toMatchObject({
        passed: true,
        project: { selectedExtent: 'standalone-app' },
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('uses the effective github alias when raw format conflicts', async () => {
    const dir = makeTempDir();
    try {
      writeFileSync(join(dir, 'empty.ts'), 'export {};');

      const result = await runTrail(
        wardenTrail,
        {
          depth: 'source',
          format: 'json',
          github: true,
          lock: 'skip',
          rootDir: dir,
        },
        { cwd: dir, env: {} } as never
      );

      expect(result.isOk()).toBe(true);
      if (result.isErr()) {
        throw result.error;
      }
      expect(result.value.formatted).toContain(
        'Selection: standalone-app (root-dir)'
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('selects a Config-owned app while preserving project-wide source scope', async () => {
    const dir = makeTempDir();
    try {
      writeConfiguredWorkspaceFixture(dir);
      writeFileSync(
        join(dir, 'apps', 'beta', 'bad.ts'),
        `trail('beta.fail', {
  implementation: () => {
    throw new Error('still project governed');
  },
});\n`
      );

      const result = await runTrail(
        wardenTrail,
        {
          app: 'alpha',
          depth: 'source',
          format: 'summary',
          lock: 'skip',
          rootDir: dir,
        },
        { cwd: dir, env: {} } as never
      );

      expect(result.isOk()).toBe(true);
      if (result.isErr()) {
        throw result.error;
      }
      expect(result.value.project).toMatchObject({
        app: { appId: 'alpha' },
        configuredAppIds: ['alpha', 'beta'],
        projectRoot: dir,
        selectedExtent: 'configured-app',
        selectionProvenance: 'app',
      });
      expect(result.value.errorCount).toBe(1);
      expect(result.value.passed).toBe(false);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('lists each proposed fix on a dry run and leaves the source alone', async () => {
    const dir = makeTempDir();
    try {
      const sourcePath = join(dir, 'legacy.ts');
      const source = 'export const play = trail("play", { crosses: [] });\n';
      writeFileSync(sourcePath, source);

      const result = await runTrail(
        wardenTrail,
        { depth: 'source', fix: true, lock: 'skip', rootDir: dir },
        { cwd: dir, dryRun: true, env: {} }
      );

      const report = result.unwrap();
      expect(report.fixes?.proposed).toMatchObject([
        { filePath: sourcePath, rule: 'no-retired-cross-vocabulary' },
      ]);
      expect(report.formatted).toContain(`${sourcePath}:1`);
      expect(readFileSync(sourcePath, 'utf8')).toBe(source);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('writes no fix when a patched file was saved during the run', async () => {
    const dir = makeTempDir();
    try {
      const sourcePath = join(dir, 'legacy.ts');
      const source = 'export const play = trail("play", { crosses: [] });\n';
      const saved = `// saved in an editor\n${source}`;
      writeFileSync(sourcePath, source);
      const created = await projectFiles.create({
        config: undefined,
        env: {},
      });
      const live = created.unwrap();

      const result = await runTrail(
        wardenTrail,
        { depth: 'source', fix: true, lock: 'skip', rootDir: dir },
        {
          cwd: dir,
          env: {},
          resources: {
            'project.files': {
              ...live,
              open: (root: string) =>
                live.open(root).map((files) => ({
                  ...files,
                  read: (path: string) => {
                    writeFileSync(sourcePath, saved);
                    return files.read(path);
                  },
                })),
            },
          },
        }
      );

      expect(result.isErr() && result.error.message).toContain(
        'changed while Warden was running'
      );
      expect(readFileSync(sourcePath, 'utf8')).toBe(saved);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('ignores malformed saved locks for source fixes with lock skipping', async () => {
    const dir = makeTempDir();
    try {
      writeConfiguredWorkspaceFixture(dir);
      for (const appId of ['alpha', 'beta']) {
        writeFileSync(join(dir, 'apps', appId, 'trails.lock'), '{');
      }

      const result = await runTrail(
        wardenTrail,
        {
          depth: 'source',
          fix: true,
          lock: 'skip',
          rootDir: dir,
        },
        { cwd: dir, env: {} } as never
      );

      expect(result.isOk()).toBe(true);
      if (result.isErr()) {
        throw result.error;
      }
      expect(result.value.project).toMatchObject({
        configuredAppIds: ['alpha', 'beta'],
        selectedExtent: 'workspace',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('checks configured workspace drift against each app-local lock', async () => {
    const dir = makeTempDir();
    try {
      writeConfiguredWorkspaceFixture(dir);
      for (const appId of ['alpha', 'beta']) {
        const app = topo(appId, {});
        await writeAppRootLock(
          join(dir, 'apps', appId),
          appId,
          deriveTopoGraph(app)
        );
      }

      const alphaLockPath = join(dir, 'apps', 'alpha', 'trails.lock');
      const betaLockPath = join(dir, 'apps', 'beta', 'trails.lock');
      const freshAlphaLock = readFileSync(alphaLockPath, 'utf8');
      const betaLock = readFileSync(betaLockPath, 'utf8');
      const fresh = await runTrail(
        wardenTrail,
        { depth: 'all', format: 'json', rootDir: dir },
        { cwd: dir, env: {} } as never
      );
      expect(readFileSync(alphaLockPath, 'utf8')).toBe(freshAlphaLock);
      expect(readFileSync(betaLockPath, 'utf8')).toBe(betaLock);
      await writeAppRootLock(
        join(dir, 'apps', 'alpha'),
        'alpha',
        deriveTopoGraph(
          topo('alpha', {
            alphaRead: trail('alpha.previous', {
              implementation: () => Result.ok(),
              input: z.object({}),
              intent: 'read',
            }),
          })
        )
      );
      const priorAlphaLock = readFileSync(alphaLockPath, 'utf8');
      const stale = await runTrail(
        wardenTrail,
        { depth: 'all', rootDir: dir },
        { cwd: dir, env: {} } as never
      );
      expect(readFileSync(alphaLockPath, 'utf8')).toBe(priorAlphaLock);
      expect(readFileSync(betaLockPath, 'utf8')).toBe(betaLock);

      const freshValue = expectOk(fresh);
      expect(freshValue.drift).toMatchObject({ stale: false });
      expect(freshValue.passed).toBe(true);
      expect(freshValue.workspaceEvidence).toMatchObject({
        apps: [
          {
            appId: 'alpha',
            binding: 'matched',
            freshness: 'fresh',
            status: 'available',
          },
          {
            appId: 'beta',
            binding: 'matched',
            freshness: 'fresh',
            status: 'available',
          },
        ],
        completeness: 'complete',
      });
      expect(JSON.parse(freshValue.formatted ?? '{}')).toMatchObject({
        workspaceEvidence: {
          apps: [{ appId: 'alpha' }, { appId: 'beta' }],
          completeness: 'complete',
        },
      });
      const staleValue = expectOk(stale);
      expect(staleValue.drift).toMatchObject({ stale: true });
      expect(staleValue.passed).toBe(false);
      expect(staleValue.workspaceEvidence).toMatchObject({
        apps: [
          { appId: 'alpha', freshness: 'stale' },
          { appId: 'beta', freshness: 'fresh' },
        ],
        completeness: 'complete',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test.each(['relative', 'absolute', 'omitted'] as const)(
    'selects the owning app from nested CWD with a %s workspace config path',
    async (pathKind) => {
      const dir = makeTempDir();
      try {
        writeConfiguredWorkspaceFixture(dir);
        const configPath = join(dir, 'trails.config.ts');
        writeFileSync(
          configPath,
          `export default ${readFileSync(join(dir, 'trails.config.json'), 'utf8')}`
        );
        rmSync(join(dir, 'trails.config.json'));
        const lockPaths: string[] = [];
        for (const appId of ['alpha', 'beta']) {
          lockPaths.push(
            await writeAppRootLock(
              join(dir, 'apps', appId),
              appId,
              deriveTopoGraph(topo(appId, {}))
            )
          );
        }
        const lockBytes = lockPaths.map((lockPath) => readFileSync(lockPath));
        const result = await runTrail(
          wardenTrail,
          {
            configPath: {
              absolute: configPath,
              omitted: undefined,
              relative: 'trails.config.ts',
            }[pathKind],
            depth: 'all',
            format: 'json',
          },
          { cwd: join(dir, 'apps', 'alpha'), env: {} } as never
        );
        if (result.isErr()) {
          throw result.error;
        }
        expect(result.value.passed).toBe(true);
        const selection = {
          app: { appId: 'alpha' },
          configuredAppIds: ['alpha', 'beta'],
          projectRoot: dir,
          selectedExtent: 'configured-app',
          selectionProvenance: 'cwd',
        };
        expect(result.value.project).toMatchObject(selection);
        expect(JSON.parse(result.value.formatted).project).toMatchObject(
          selection
        );
        expect(lockPaths.map((lockPath) => readFileSync(lockPath))).toEqual(
          lockBytes
        );
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );

  test.each([
    [false, false, false],
    [false, false, true],
    [false, true, false],
    [false, true, true],
    [true, false, false],
    [true, false, true],
    [true, true, false],
    [true, true, true],
  ])(
    'preserves a parent explicit config selection and resolved path (root=%s, absolute=%s, app=%s)',
    async (explicitRoot, absolute, selectApp) => {
      const parent = makeTempDir();
      const dir = join(parent, 'custom');
      try {
        mkdirSync(dir);
        writeConfiguredWorkspaceFixture(dir);
        const configPath = join(dir, 'trails.config.ts');
        writeFileSync(
          configPath,
          `export default ${readFileSync(join(dir, 'trails.config.json'), 'utf8')}`
        );
        rmSync(join(dir, 'trails.config.json'));
        const lockPaths: string[] = [];
        for (const appId of ['alpha', 'beta']) {
          lockPaths.push(
            await writeAppRootLock(
              join(dir, 'apps', appId),
              appId,
              deriveTopoGraph(topo(appId, {}))
            )
          );
        }
        const lockBytes = lockPaths.map((lockPath) => readFileSync(lockPath));
        const input = {
          app: selectApp ? 'alpha' : undefined,
          configPath: absolute ? configPath : 'custom/trails.config.ts',
          depth: 'all' as const,
          format: 'json' as const,
          rootDir: explicitRoot ? parent : undefined,
        };
        const result = await runTrail(wardenTrail, input, {
          cwd: parent,
          env: {},
        } as never);
        if (result.isErr()) {
          throw result.error;
        }
        expect(result.value.passed).toBe(true);
        const project = {
          configuredAppIds: ['alpha', 'beta'],
          projectRoot: dir,
          selectedExtent: selectApp ? 'configured-app' : 'workspace',
          selectionProvenance: selectApp ? 'app' : 'config-path',
          ...(selectApp ? { app: { appId: 'alpha', configured: true } } : {}),
        };
        expect(result.value.project).toMatchObject(project);
        expect(JSON.parse(result.value.formatted).project).toMatchObject(
          project
        );
        if (!selectApp) {
          expect(result.value.workspaceEvidence).toMatchObject({
            apps: [
              { appId: 'alpha', binding: 'matched' },
              { appId: 'beta', binding: 'matched' },
            ],
            completeness: 'complete',
          });
        }
        expect(lockPaths.map((lockPath) => readFileSync(lockPath))).toEqual(
          lockBytes
        );

        const cli = Bun.spawnSync(
          [
            'bun',
            trailsBinPath,
            'warden',
            '--config-path',
            input.configPath,
            '--depth',
            'all',
            '--format',
            'json',
            ...(explicitRoot ? ['--root-dir', parent] : []),
            ...(selectApp ? ['--app', 'alpha'] : []),
          ],
          { cwd: parent, env: process.env, stderr: 'pipe', stdout: 'pipe' }
        );
        expect(Buffer.from(cli.stderr).toString()).toBe('');
        expect(cli.exitCode).toBe(0);
        expect(JSON.parse(Buffer.from(cli.stdout).toString())).toMatchObject({
          passed: true,
          project,
        });
        expect(lockPaths.map((lockPath) => readFileSync(lockPath))).toEqual(
          lockBytes
        );
      } finally {
        rmSync(parent, { force: true, recursive: true });
      }
    }
  );

  test.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ])(
    'rejects sibling app selection but preserves explicit-root overrides (standalone=%s, absolute=%s)',
    async (standalone, absolute) => {
      const parent = makeTempDir();
      const dir = join(parent, 'custom');
      const cwd = join(parent, 'other');
      try {
        expect(Bun.spawnSync(['git', 'init', '--quiet', parent]).exitCode).toBe(
          0
        );
        mkdirSync(dir);
        mkdirSync(cwd);
        writeConfiguredWorkspaceFixture(dir);
        const configPath = join(dir, 'trails.config.ts');
        writeFileSync(
          configPath,
          `export default ${readFileSync(join(dir, 'trails.config.json'), 'utf8')}`
        );
        rmSync(join(dir, 'trails.config.json'));
        const lockPaths: string[] = [];
        for (const appId of ['alpha', 'beta']) {
          lockPaths.push(
            await writeAppRootLock(
              join(dir, 'apps', appId),
              appId,
              deriveTopoGraph(topo(appId, {}))
            )
          );
        }
        if (standalone) {
          mkdirSync(join(cwd, 'src'));
          writeFileSync(
            join(cwd, 'src', 'app.ts'),
            `import { Result, topo, trail } from ${JSON.stringify(coreModuleUrl)};
export const app = topo('gamma', [trail('gamma.read', {
  input: z.object({}), intent: 'read', implementation: () => Result.ok(),
})]);\n`
          );
          lockPaths.push(
            await writeAppRootLock(
              cwd,
              'gamma',
              deriveTopoGraph(
                topo('gamma', {
                  gammaRead: trail('gamma.read', {
                    implementation: () => Result.ok(),
                    input: z.object({}),
                    intent: 'read',
                  }),
                })
              )
            )
          );
        }
        const lockBytes = lockPaths.map((path) => readFileSync(path));
        for (const rootDir of [undefined, dir, parent]) {
          let relativeConfigPath = '../custom/trails.config.ts';
          if (rootDir === dir) {
            relativeConfigPath = 'trails.config.ts';
          } else if (rootDir === parent) {
            relativeConfigPath = 'custom/trails.config.ts';
          }
          for (const app of rootDir === undefined
            ? [undefined, 'alpha']
            : ['alpha']) {
            const input = {
              app,
              configPath: absolute ? configPath : relativeConfigPath,
              depth: 'all' as const,
              format: 'json' as const,
              rootDir,
            };
            const result = await runTrail(wardenTrail, input, {
              cwd,
              env: {},
            } as never);
            expect(lockPaths.map((path) => readFileSync(path))).toEqual(
              lockBytes
            );
            const cli = runRawCli(
              trailsBinPath,
              [
                'warden',
                '--depth',
                'all',
                '--format',
                'json',
                '--config-path',
                input.configPath,
                ...(rootDir === undefined ? [] : ['--root-dir', rootDir]),
                ...(app === undefined ? [] : ['--app', app]),
              ],
              cwd
            );
            if (rootDir === undefined) {
              const error = expectErr(result);
              expect(error).toMatchObject({
                context: { reason: 'outside-project' },
              });
              expect(cli.exitCode).toBe(1);
              expect(`${cli.stdout}${cli.stderr}`).toContain(dir);
            } else {
              const value = expectOk(result);
              expect(value).toMatchObject({
                passed: true,
                project: { app: { appId: 'alpha' }, projectRoot: dir },
              });
              expect(cli.exitCode).toBe(0);
              expect(JSON.parse(cli.stdout)).toMatchObject({ passed: true });
            }
            expect(lockPaths.map((path) => readFileSync(path))).toEqual(
              lockBytes
            );
          }
        }
      } finally {
        rmSync(parent, { force: true, recursive: true });
      }
    },
    cliTimeoutMs * 4
  );

  test('preserves custom-config workspace metadata and explicit app selection', async () => {
    const dir = makeTempDir();
    try {
      writeConfiguredWorkspaceFixture(dir);
      const configPath = join(dir, 'custom.config.ts');
      writeFileSync(
        configPath,
        `export default ${readFileSync(join(dir, 'trails.config.json'), 'utf8')}`
      );
      rmSync(join(dir, 'trails.config.json'));
      const lockPaths: string[] = [];
      for (const appId of ['alpha', 'beta']) {
        lockPaths.push(
          await writeAppRootLock(
            join(dir, 'apps', appId),
            appId,
            deriveTopoGraph(topo(appId, {}))
          )
        );
      }
      const lockBytes = lockPaths.map((lockPath) => readFileSync(lockPath));

      const workspace = await runTrail(
        wardenTrail,
        {
          configPath: 'custom.config.ts',
          depth: 'all',
          format: 'json',
          rootDir: dir,
        },
        { cwd: dir, env: {} } as never
      );
      if (workspace.isErr()) {
        throw workspace.error;
      }
      expect(workspace.isOk()).toBe(true);
      expect(workspace.value.passed).toBe(true);
      const selection = {
        project: {
          configuredAppIds: ['alpha', 'beta'],
          projectRoot: dir,
          selectedExtent: 'workspace',
          selectionProvenance: 'root-dir',
        },
        workspaceEvidence: {
          apps: [
            { appId: 'alpha', binding: 'matched' },
            { appId: 'beta', binding: 'matched' },
          ],
          completeness: 'complete',
        },
      };
      expect(workspace.value).toMatchObject(selection);
      expect(JSON.parse(workspace.value.formatted)).toMatchObject(selection);
      expect(lockPaths.map((lockPath) => readFileSync(lockPath))).toEqual(
        lockBytes
      );

      const app = await runTrail(
        wardenTrail,
        {
          app: 'alpha',
          configPath,
          depth: 'all',
          format: 'json',
          rootDir: dir,
        },
        { cwd: dir, env: {} } as never
      );
      expect(app.isOk()).toBe(true);
      if (app.isErr()) {
        throw app.error;
      }
      expect(app.value.passed).toBe(true);
      expect(app.value.project).toMatchObject({
        app: { appId: 'alpha' },
        configuredAppIds: ['alpha', 'beta'],
        selectedExtent: 'configured-app',
        selectionProvenance: 'app',
      });
      expect(lockPaths.map((lockPath) => readFileSync(lockPath))).toEqual(
        lockBytes
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('rejects a foreign app-local lock before reporting matched workspace evidence', async () => {
    const dir = makeTempDir();
    try {
      writeConfiguredWorkspaceFixture(dir);
      const alpha = topo('alpha', {});
      const beta = topo('beta', {});
      const alphaGraph = deriveTopoGraph(alpha);
      const betaGraph = deriveTopoGraph(beta);
      await writeAppManifest(
        join(dir, 'apps', 'alpha'),
        'alpha',
        deriveTopoGraphHash(alphaGraph)
      );
      await writeAppManifest(
        join(dir, 'apps', 'beta'),
        'beta',
        deriveTopoGraphHash(betaGraph)
      );
      await writeAppRootLock(join(dir, 'apps', 'alpha'), 'other', alphaGraph);
      await writeAppRootLock(join(dir, 'apps', 'beta'), 'beta', betaGraph);

      const result = await runTrail(
        wardenTrail,
        { depth: 'all', format: 'json', rootDir: dir },
        { cwd: dir, env: {} } as never
      );

      expect(result.isErr()).toBe(true);
      if (result.isOk()) {
        throw new Error('Expected foreign saved app identity to fail closed.');
      }
      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.message).toContain('Config-owned app selection');
      expect(result.error.message).toContain('alpha');
      expect(result.error.context).toMatchObject({
        appIds: ['alpha', 'beta'],
        reason: 'invalid-binding',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test.each(['graph', 'summary'] as const)(
    'rejects an app-local lock with invalid %s integrity before reporting fresh evidence',
    async (corruption) => {
      const dir = makeTempDir();
      try {
        await writeInvalidWorkspaceLockFixture(dir, corruption);

        const result = await runTrail(
          wardenTrail,
          { depth: 'all', format: 'json', rootDir: dir },
          { cwd: dir, env: {} } as never
        );

        expect(result.isErr()).toBe(true);
        if (result.isOk()) {
          throw new Error(
            'Expected invalid saved app evidence to fail closed.'
          );
        }
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.message).toContain('Config-owned app selection');
        expect(result.error.message).toContain('alpha');
        expect(result.error.context).toMatchObject({
          appIds: ['alpha', 'beta'],
          reason: 'invalid-binding',
        });
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );

  test.each(['graph', 'summary'] as const)(
    'rejects an app-local lock with invalid %s integrity during a default fix run',
    async (corruption) => {
      const dir = makeTempDir();
      try {
        await writeInvalidWorkspaceLockFixture(dir, corruption);

        const result = await runTrail(
          wardenTrail,
          { fix: true, format: 'json', rootDir: dir },
          { cwd: dir, env: {} } as never
        );

        expect(result.isErr()).toBe(true);
        if (result.isOk()) {
          throw new Error(
            'Expected a fixing run to fail closed on invalid saved app evidence.'
          );
        }
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.message).toContain('Config-owned app selection');
        expect(result.error.message).toContain('alpha');
        expect(result.error.context).toMatchObject({
          appIds: ['alpha', 'beta'],
          reason: 'invalid-binding',
        });
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );

  test('validates saved artifacts before applying safe source fixes', async () => {
    const dir = makeTempDir();
    try {
      await writeInvalidWorkspaceLockFixture(dir, 'graph');
      const fixablePath = join(dir, 'apps', 'beta', 'src', 'retired.ts');
      const fixableSource =
        'export const play = trail("play", { crosses: [] });\n';
      writeFileSync(fixablePath, fixableSource);

      const result = await runTrail(
        wardenTrail,
        { fix: true, format: 'json', rootDir: dir },
        { cwd: dir, env: {} } as never
      );

      expect(result.isErr()).toBe(true);
      if (result.isOk()) {
        throw new Error(
          'Expected a fixing run to fail closed on invalid saved app evidence.'
        );
      }
      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.context).toMatchObject({
        reason: 'invalid-binding',
      });
      expect(readFileSync(fixablePath, 'utf8')).toBe(fixableSource);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('never reports drift evidence read from an invalid app-local lock', async () => {
    // Pins the preflight gate against the shared CLI drift gate
    // (`shouldRunDrift` in packages/warden/src/cli.ts): every configuration
    // either fails closed or reports no lock evidence at all, so the two
    // conditions cannot drift apart without this failing.
    const configurations = [
      { depth: 'source', fix: true, lock: 'skip' },
      { depth: 'source', lock: 'skip' },
      { depth: 'source' },
      { depth: 'topo' },
      { fix: true },
      { depth: 'all' },
    ] as const;

    for (const configuration of configurations) {
      const dir = makeTempDir();
      try {
        await writeInvalidWorkspaceLockFixture(dir, 'graph');

        const result = await runTrail(
          wardenTrail,
          { ...configuration, rootDir: dir },
          { cwd: dir, env: {} } as never
        );

        if (result.isOk()) {
          expect(result.value.drift).toBeNull();
        } else {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  });

  test('blocks configured workspace drift when app-local locks are missing', async () => {
    const dir = makeTempDir();
    try {
      writeConfiguredWorkspaceFixture(dir);

      const result = await runTrail(
        wardenTrail,
        { depth: 'all', rootDir: dir },
        { cwd: dir, env: {} } as never
      );

      const value = expectOk(result);
      expect(value.drift).toMatchObject({
        committedHash: null,
        currentHash: 'blocked',
        stale: true,
      });
      expect(value.drift?.blockedReason).toContain('alpha');
      expect(value.drift?.blockedReason).toContain('beta');
      expect(value.drift?.blockedReason).toContain(
        join(dir, 'apps', 'alpha', 'trails.lock')
      );
      expect(value.drift?.blockedReason).toContain(
        join(dir, 'apps', 'beta', 'trails.lock')
      );
      expect(value.workspaceEvidence).toMatchObject({
        apps: [
          { appId: 'alpha', freshness: 'unavailable', status: 'missing' },
          { appId: 'beta', freshness: 'unavailable', status: 'missing' },
        ],
        completeness: 'partial',
      });
      expect(value.passed).toBe(false);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('rejects legacy --apps as a second configured-workspace catalog', async () => {
    const dir = makeTempDir();
    try {
      writeConfiguredWorkspaceFixture(dir);

      const result = await runTrail(
        wardenTrail,
        {
          apps: ['alpha'],
          depth: 'source',
          lock: 'skip',
          rootDir: dir,
        },
        { cwd: dir, env: {} } as never
      );

      expect(result.isErr()).toBe(true);
      if (result.isOk()) {
        throw new Error('Expected configured workspace --apps to fail.');
      }
      expect(result.error.message).toContain(
        'derive Warden app targets from workspace.apps'
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('rejects a configured app whose live topo has another name', async () => {
    const dir = makeTempDir();
    try {
      writeConfiguredWorkspaceFixture(dir);
      const sourcePath = join(dir, 'legacy.ts');
      const source = 'export const play = trail("play", { crosses: [] });\n';
      writeFileSync(
        join(dir, 'apps', 'alpha', 'src', 'app.ts'),
        `import { topo } from ${JSON.stringify(coreModuleUrl)};\nexport const app = topo('other', []);\n`
      );
      writeFileSync(sourcePath, source);

      const result = await runTrail(
        wardenTrail,
        {
          app: 'alpha',
          depth: 'topo',
          fix: true,
          lock: 'skip',
          rootDir: dir,
        },
        { cwd: dir, env: {} } as never
      );

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.message).toContain('Loaded topo "other"');
      }
      expect(readFileSync(sourcePath, 'utf8')).toBe(source);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('does not boot configured apps before source analysis', async () => {
    const dir = makeTempDir();
    try {
      writeConfiguredWorkspaceFixture(dir);
      writeFileSync(
        join(dir, 'apps', 'alpha', 'src', 'app.ts'),
        `throw new Error('boot fails');\n`
      );
      writeFileSync(
        join(dir, 'bad.ts'),
        `trail('source.fail', {
  implementation: () => {
    throw new Error('still governed');
  },
});\n`
      );

      const result = await runTrail(
        wardenTrail,
        {
          depth: 'source',
          format: 'summary',
          lock: 'skip',
          rootDir: dir,
        },
        { cwd: dir, env: {} } as never
      );

      expect(result.isOk()).toBe(true);
      if (result.isErr()) {
        throw result.error;
      }
      expect(result.value.errorCount).toBe(1);
      expect(result.value.diagnostics[0]?.rule).toBe(
        'no-throw-in-implementation'
      );
      expect(result.value.workspaceEvidence).toMatchObject({
        apps: [
          {
            appId: 'alpha',
            binding: 'unobserved',
            freshness: 'unobserved',
            status: 'unobserved',
          },
          {
            appId: 'beta',
            binding: 'unobserved',
            freshness: 'unobserved',
            status: 'unobserved',
          },
        ],
        completeness: 'partial',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('rejects a configured app boot failure before applying source fixes', async () => {
    const dir = makeTempDir();
    try {
      writeConfiguredWorkspaceFixture(dir);
      const sourcePath = join(dir, 'legacy.ts');
      const source = 'export const play = trail("play", { crosses: [] });\n';
      writeFileSync(
        join(dir, 'apps', 'alpha', 'src', 'app.ts'),
        `throw new Error('boot fails');\n`
      );
      writeFileSync(sourcePath, source);

      const result = await runTrail(
        wardenTrail,
        {
          app: 'alpha',
          depth: 'topo',
          fix: true,
          lock: 'skip',
          rootDir: dir,
        },
        { cwd: dir, env: {} } as never
      );

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.message).toContain(
          'Unable to prove the Config-owned identity "alpha"'
        );
      }
      expect(readFileSync(sourcePath, 'utf8')).toBe(source);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('warden guide renders markdown from the Warden manifest', async () => {
    const result = await wardenGuideTrail.implementation(
      { guideFormat: 'markdown' },
      {
        cwd: repoRoot,
        env: {},
      } as never
    );

    expect(result.isOk()).toBe(true);
    if (result.isErr()) {
      throw result.error;
    }
    expect(result.value.manifest.kind).toBe('trails-warden-guide-manifest');
    expect(result.value.formatted).toContain('# Trails Warden Guide');
    expect(result.value.formatted).toContain(
      '### `no-throw-in-implementation`'
    );
    expect(result.value.formatted).toContain(
      'Convert thrown failures in implementations into explicit Result.err() outcomes.'
    );
  });

  test('warden output schema accepts shared structured guidance diagnostics', () => {
    const parsed = wardenTrail.output?.safeParse({
      diagnostics: [
        {
          code: 'no-throw-in-implementation',
          filePath: 'src/trails/entity.ts',
          fix: {
            class: 'term-rewrite',
            reason: 'Retired term needs a reviewed migration.',
            safety: 'review',
          },
          guidance: {
            docs: [{ label: 'Trail Rules', path: 'AGENTS.md#trail-rules' }],
            summary:
              'Convert thrown failures in implementations into Result.err().',
          },
          line: 3,
          message: 'Do not throw inside the implementation.',
          rule: 'no-throw-in-implementation',
          severity: 'error',
          topoName: 'demo',
        },
      ],
      drift: null,
      errorCount: 1,
      fixes: undefined,
      formatted: 'Result: FAIL',
      passed: false,
      project: {
        app: {
          appRoot: '.',
          artifactPath: '/repo/trails.lock',
          configured: false,
          modulePath: 'src/app.ts',
          moduleSource: 'convention',
        },
        configuredAppIds: [],
        projectRoot: '/repo',
        selectedExtent: 'standalone-app',
        selectionProvenance: 'cwd',
      },
      warnCount: 0,
    });

    expect(parsed?.success).toBe(true);
  });

  test('warden output schema rejects impossible selection provenance', () => {
    const parsed = wardenTrail.output?.safeParse({
      diagnostics: [],
      drift: null,
      errorCount: 0,
      formatted: 'Result: PASS',
      passed: true,
      project: {
        app: {
          appId: 'impossible',
          appRoot: '.',
          artifactPath: '/repo/trails.lock',
          configured: false,
          modulePath: 'src/app.ts',
          moduleSource: 'convention',
        },
        configuredAppIds: [],
        projectRoot: '/repo',
        selectedExtent: 'standalone-app',
        selectionProvenance: 'app',
      },
      warnCount: 0,
    });

    expect(parsed?.success).toBe(false);
  });

  test('warden guide format aliases work through the CLI', () => {
    const raw = runRawCli(
      trailsBinPath,
      ['warden', 'guide', '--agent-json'],
      repoRoot
    );
    const parsed = JSON.parse(raw.stdout) as {
      readonly kind: string;
      readonly rules: readonly { readonly id: string }[];
    };

    expect(raw.exitCode).toBe(0);
    expect(raw.stderr).toBe('');
    expect(parsed.kind).toBe('trails-warden-agent-guide');
    expect(parsed.rules.map((rule) => rule.id)).toContain(
      'no-throw-in-implementation'
    );
  });

  test.each(['Default warden run', 'GitHub Actions annotations'] as const)(
    'replays the %s example in the configured Trails project',
    (exampleName) => {
      const raw = runRawCli(
        trailsBinPath,
        [
          'run',
          'example',
          'warden',
          exampleName,
          '--app',
          'trails',
          '--root-dir',
          repoRoot,
          '--permit',
          '{"actors":[],"id":"test","scopes":["trails:run"]}',
          '--json',
        ],
        repoRoot,
        wardenExampleReplayCliTimeoutMs
      );
      const parsed = JSON.parse(raw.stdout) as {
        readonly actual: {
          readonly outcome: string;
          readonly value: { readonly project: unknown };
        };
        readonly project: unknown;
      };
      const expectedProject = {
        app: { appId: 'trails', configured: true },
        configuredAppIds: expect.arrayContaining(['trails']),
        projectRoot: resolve(repoRoot),
        selectedExtent: 'configured-app',
        selectionProvenance: 'app',
      };

      expect(raw.exitCode).toBe(0);
      expect(raw.stderr).toBe('');
      expect(parsed.actual.outcome).toBe('ok');
      expect(parsed.project).toMatchObject(expectedProject);
      expect(parsed.actual.value.project).toMatchObject(expectedProject);
      expect(raw.stdout).not.toContain('"selectedExtent": "standalone-app"');
    },
    wardenExampleReplayTestTimeoutMs
  );

  test('trails warden forwards scope exclude value flags', () => {
    const dir = makeTempDir();
    try {
      mkdirSync(join(dir, '.agents', 'notes'), { recursive: true });
      writeFileSync(
        join(dir, '.agents', 'notes', 'ignored.ts'),
        `export const flag = '--dev${'-permit'}';\n`
      );

      const raw = runCli(
        trailsBinPath,
        [
          'warden',
          '--depth',
          'source',
          '--lock',
          'skip',
          '--json',
          '--root-dir',
          dir,
          '--scope-exclude',
          '.agents/notes/**',
        ],
        repoRoot
      );

      expect(raw.exitCode).toBe(0);
      expect(raw.json).toMatchObject({
        passed: true,
        summary: { errors: 0 },
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('standalone Warden bin shows help without running checks', () => {
    const raw = runRawCli(wardenBinPath, ['--help'], repoRoot);

    expect(raw.exitCode).toBe(0);
    expect(raw.stderr).toBe('');
    expect(raw.stdout).toContain('Usage: warden [options]');
    expect(raw.stdout).toContain('--depth <value>');
    expect(raw.stdout).toContain('--fix');
    expect(raw.stdout).toContain('--adapter-check');
    expect(raw.stdout).toContain('--scope-exclude <glob>');
    expect(raw.stdout).not.toContain('Warden Report');
  });

  test('onResult bridge writes formatted output and sets the exit code', () => {
    const originalWrite = process.stdout.write;
    const originalExitCode = process.exitCode;
    let output = '';
    process.stdout.write = ((chunk: string) => {
      output += chunk;
      return true;
    }) as typeof process.stdout.write;
    process.exitCode = 0;

    try {
      const handled = tryWardenOutput({
        args: {},
        flags: {},
        input: {},
        result: Result.ok({ formatted: 'warden says no', passed: false }),
        topoName: 'trails',
        trail: wardenTrail as unknown as ActionResultContext['trail'],
      });

      expect(handled).toBe(true);
      expect(output).toBe('warden says no\n');
      expect(process.exitCode).toBe(1);
    } finally {
      process.stdout.write = originalWrite;
      // Bun does not clear a non-zero exitCode when assigned undefined.
      process.exitCode = originalExitCode ?? 0;
    }
  });

  test('applies a failing verdict before structured trace rendering', () => {
    const originalExitCode = process.exitCode;
    process.exitCode = 0;
    try {
      const handled = applyWardenExitCode({
        args: {},
        flags: { json: true, quiet: true, trace: true },
        input: {},
        result: Result.ok({ formatted: '', passed: false }),
        topoName: 'trails',
        trail: wardenTrail as unknown as ActionResultContext['trail'],
      });
      expect(handled).toBe(true);
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = originalExitCode ?? 0;
    }
  });

  test('onResult bridge writes guide output without changing exit code', () => {
    const originalWrite = process.stdout.write;
    const originalExitCode = process.exitCode;
    let output = '';
    process.stdout.write = ((chunk: string) => {
      output += chunk;
      return true;
    }) as typeof process.stdout.write;
    process.exitCode = 7;

    try {
      const handled = tryWardenOutput({
        args: {},
        flags: {},
        input: {},
        result: Result.ok({ formatted: '# Guide' }),
        topoName: 'trails',
        trail: wardenGuideTrail as unknown as ActionResultContext['trail'],
      });

      expect(handled).toBe(true);
      expect(output).toBe('# Guide\n');
      expect(process.exitCode).toBe(7);
    } finally {
      process.stdout.write = originalWrite;
      process.exitCode = originalExitCode ?? 0;
    }
  });

  test.each([
    {
      depth: 'source',
      expectedErrors: 0,
      expectedExitCode: 0,
      expectedRule: undefined,
      expectedWarnings: 0,
      failOn: 'error',
      fixture: writeProjectOnlyErrorFixture,
      name: 'source/error ignores project-only findings',
    },
    {
      depth: 'source',
      expectedErrors: 0,
      expectedExitCode: 0,
      expectedRule: undefined,
      expectedWarnings: 0,
      failOn: 'warning',
      fixture: writeAllDepthWarningFixture,
      name: 'source/warning ignores advisory findings',
    },
    {
      depth: 'project',
      expectedErrors: 1,
      expectedExitCode: 1,
      expectedRule: 'on-references-exist',
      expectedWarnings: 0,
      failOn: 'error',
      fixture: writeProjectOnlyErrorFixture,
      name: 'project/error fails on project findings',
    },
    {
      depth: 'project',
      expectedErrors: 1,
      expectedExitCode: 1,
      expectedRule: 'on-references-exist',
      expectedWarnings: 0,
      failOn: 'warning',
      fixture: writeProjectOnlyErrorFixture,
      name: 'project/warning still fails on errors',
    },
    {
      depth: 'topo',
      expectedErrors: 1,
      expectedExitCode: 1,
      expectedRule: 'on-references-exist',
      expectedWarnings: 0,
      failOn: 'error',
      fixture: writeProjectOnlyErrorFixture,
      name: 'topo/error includes shallower project findings',
    },
    {
      depth: 'topo',
      expectedErrors: 1,
      expectedExitCode: 1,
      expectedRule: 'on-references-exist',
      expectedWarnings: 0,
      failOn: 'warning',
      fixture: writeProjectOnlyErrorFixture,
      name: 'topo/warning still fails on errors',
    },
    {
      depth: 'all',
      expectedErrors: 0,
      expectedExitCode: 0,
      expectedRule: 'prefer-schema-inference',
      expectedWarnings: 1,
      failOn: 'error',
      fixture: writeAllDepthWarningFixture,
      name: 'all/error reports warnings without failing',
    },
    {
      depth: 'all',
      expectedErrors: 0,
      expectedExitCode: 1,
      expectedRule: 'prefer-schema-inference',
      expectedWarnings: 1,
      failOn: 'warning',
      fixture: writeAllDepthWarningFixture,
      name: 'all/warning fails on warning-only findings',
    },
  ] as const)(
    'acceptance: $name across Warden bin and trails warden',
    ({
      depth,
      expectedErrors,
      expectedExitCode,
      expectedRule,
      expectedWarnings,
      failOn,
      fixture,
    }) => {
      const dir = makeTempDir();
      try {
        fixture(dir);
        mkdirSync(join(dir, 'src'), { recursive: true });
        writeFileSync(
          join(dir, 'src', 'app.ts'),
          `import { topo } from ${JSON.stringify(coreModuleUrl)};\nexport const app = topo('acceptance', []);\n`
        );
        const args = [
          '--depth',
          depth,
          '--fail-on',
          failOn,
          '--lock',
          'skip',
          '--format',
          'json',
          '--root-dir',
          dir,
        ];
        const warden = runCli(wardenBinPath, args, repoRoot);
        const trails = runCli(trailsBinPath, ['warden', ...args], repoRoot);

        expect(warden.exitCode).toBe(expectedExitCode);
        expect(trails.exitCode).toBe(expectedExitCode);
        expect(warden.stderr).toBe('');
        expect(trails.stderr).toBe('');
        // Only the operator says which app it loaded.
        const { executedAppId, project, ...trailsReport } = trails.json;
        expect(trailsReport).toEqual(warden.json);
        expect(executedAppId).toBe(
          depth === 'topo' || depth === 'all' ? 'acceptance' : undefined
        );
        expect(project).toMatchObject({
          configuredAppIds: [],
          selectedExtent: 'standalone-app',
        });
        expect(warden.json.passed).toBe(expectedExitCode === 0);
        expect(warden.json.summary).toMatchObject({
          errors: expectedErrors,
          warnings: expectedWarnings,
        });
        if (expectedRule === undefined) {
          expect(warden.json.diagnostics).toHaveLength(0);
        } else {
          expect(warden.json.diagnostics.map((entry) => entry.rule)).toContain(
            expectedRule
          );
        }
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );
});
