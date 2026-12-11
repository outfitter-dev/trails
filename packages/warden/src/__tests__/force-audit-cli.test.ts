import { describe, expect, test } from 'bun:test';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  annotateTopoGraphForces,
  deriveTopoGraphHash,
  readTrailsLock,
  writeTrailsLock,
} from '@ontrails/topography';

import type { WardenReport } from '../cli.js';
import { runWardenCommand } from '../command.js';

const repoRoot = resolve(import.meta.dir, '../../../..');
const trailsBin = resolve(repoRoot, 'apps/trails/bin/trails.ts');
const wardenBin = resolve(import.meta.dir, '../../bin/warden.ts');
const cliTimeoutMs = 30_000;
const testTimeoutMs = 60_000;

interface AppSourceOptions {
  readonly changed?: boolean;
  readonly id?: string;
  readonly restricted?: boolean;
  readonly versionWithoutExamples?: boolean;
}

const appSource = (options: AppSourceOptions = {}): string => {
  const id = options.id ?? 'hello.old';
  const inputFields = options.changed ? 'name: z.string()' : '';
  const permit = options.restricted ? "{ scopes: ['hello:read'] }" : "'public'";
  const versionBlock = options.versionWithoutExamples
    ? `
  version: 2,
  versions: {
    1: {
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
      status: { note: 'Use v2', state: 'deprecated' },
      transpose: {
        input: () => ({ name: 'migrated' }),
        output: (out) => out,
      },
    },
  },`
    : '';

  return `import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';
const hello = trail('${id}', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({${inputFields}}),
  intent: 'read',
  output: z.object({ ok: z.boolean() }),
  permit: ${permit},${versionBlock}
});
export const app = topo('audit', { hello });
`;
};

const setupProject = (
  configured: boolean
): { root: string; appRoot: string } => {
  const root = mkdtempSync(join(tmpdir(), 'warden-force-cli-'));
  const appRoot = configured ? join(root, 'apps', 'audit') : root;
  mkdirSync(join(appRoot, 'src'), { recursive: true });
  mkdirSync(join(root, 'node_modules/@ontrails'), { recursive: true });
  symlinkSync(
    join(repoRoot, 'packages/core'),
    join(root, 'node_modules/@ontrails/core'),
    'dir'
  );
  symlinkSync(
    join(repoRoot, 'node_modules/zod'),
    join(root, 'node_modules/zod'),
    'dir'
  );
  writeFileSync(join(root, 'package.json'), JSON.stringify({ type: 'module' }));
  if (configured) {
    writeFileSync(
      join(root, 'trails.config.ts'),
      "export default {\n  workspace: { apps: { audit: { root: 'apps/audit' } } },\n};\n"
    );
  }
  return { appRoot, root };
};

const runCli = (cwd: string, bin: string, args: readonly string[]) => {
  const proc = Bun.spawnSync({
    cmd: [process.execPath, bin, ...args],
    cwd,
    env: { ...process.env, TRAILS_STATE_HOME: join(cwd, '.trails-state') },
    stderr: 'pipe',
    stdout: 'pipe',
    timeout: cliTimeoutMs,
  });
  if (proc.exitedDueToTimeout || proc.signalCode !== undefined) {
    throw new Error(`Process terminated: ${args.join(' ')}`);
  }
  return { code: proc.exitCode, stdout: proc.stdout.toString() };
};

const compile = (root: string, configured: boolean, force = false): void => {
  const result = runCli(root, trailsBin, [
    'compile',
    '--permit',
    JSON.stringify({
      actors: [],
      id: 'warden-force-cli-test',
      scopes: ['topo:write'],
    }),
    '--root-dir',
    root,
    ...(configured ? ['--app', 'audit'] : []),
    ...(force ? ['--force'] : []),
  ]);
  expect(result.code).toBe(0);
};

const runWardenCli = (
  cliDir: string,
  extraArgs: readonly string[] = []
): { readonly code: number | null; readonly report: WardenReport } => {
  const result = runCli(cliDir, wardenBin, [
    '--root-dir',
    cliDir,
    '--depth',
    'all',
    '--lock',
    'cached',
    '--no-lock-mutation',
    '--format',
    'json',
    ...extraArgs,
  ]);
  return {
    code: result.code,
    report: JSON.parse(result.stdout) as WardenReport,
  };
};

const pendingForces = (report: WardenReport) =>
  report.diagnostics.filter((entry) => entry.rule === 'pending-force');

describe('Warden CLI stored force audit routing (TRL-1387)', () => {
  for (const configured of [false, true]) {
    const mode = configured ? 'configured' : 'standalone';

    test(
      `${mode}: surfaces graph-only, entry-only, and combined force audit warnings and fails on --fail-on warning without mutating lock`,
      async () => {
        const { appRoot, root } = setupProject(configured);
        const cliDir = configured ? root : appRoot;
        const appPath = join(appRoot, 'src', 'app.ts');
        const lockPath = join(appRoot, 'trails.lock');

        try {
          // 1. Entry-level force audit only (permit tightened on existing trail).
          writeFileSync(appPath, appSource({ id: 'hello.current' }));
          compile(root, configured);
          writeFileSync(
            appPath,
            appSource({ id: 'hello.current', restricted: true })
          );
          compile(root, configured, true);
          compile(root, configured);
          const entryOnlyLock = readFileSync(lockPath, 'utf8');

          const entryWarn = runWardenCli(cliDir);
          expect(entryWarn.code).toBe(0);
          expect(entryWarn.report.drift?.stale).toBe(false);
          expect(entryWarn.report.passed).toBe(true);
          expect(pendingForces(entryWarn.report)).toHaveLength(1);
          expect(pendingForces(entryWarn.report)[0]).toMatchObject({
            severity: 'warn',
          });
          expect(pendingForces(entryWarn.report)[0]?.message).toContain(
            'hello.current'
          );
          expect(readFileSync(lockPath, 'utf8')).toBe(entryOnlyLock);

          const commandResult = await runWardenCommand({
            args: [
              '--root-dir',
              cliDir,
              '--depth',
              'all',
              '--lock',
              'cached',
              '--no-lock-mutation',
            ],
            cwd: cliDir,
          });
          expect(commandResult.evaluatedTopoId).toBe('audit');
          expect(commandResult.report.topoNames).toEqual(['audit']);
          expect(pendingForces(commandResult.report)).toHaveLength(1);

          const entryFail = runWardenCli(cliDir, ['--fail-on', 'warning']);
          expect(entryFail.code).toBe(1);
          expect(entryFail.report.passed).toBe(false);
          expect(pendingForces(entryFail.report)).toHaveLength(1);
          expect(readFileSync(lockPath, 'utf8')).toBe(entryOnlyLock);

          // 2. Graph-level force audit only (fresh trail renamed with --force).
          rmSync(lockPath);
          writeFileSync(appPath, appSource({ id: 'hello.old' }));
          compile(root, configured);
          writeFileSync(appPath, appSource({ id: 'hello.renamed' }));
          compile(root, configured, true);
          compile(root, configured);
          const graphOnlyLock = readFileSync(lockPath, 'utf8');

          const graphWarn = runWardenCli(cliDir);
          expect(graphWarn.code).toBe(0);
          expect(graphWarn.report.drift?.stale).toBe(false);
          expect(pendingForces(graphWarn.report)).toHaveLength(1);
          expect(pendingForces(graphWarn.report)[0]?.message).toContain(
            'hello.old'
          );

          const graphFail = runWardenCli(cliDir, ['--strict']);
          expect(graphFail.code).toBe(1);
          expect(graphFail.report.passed).toBe(false);

          if (configured) {
            const explicitAppFail = runCli(cliDir, wardenBin, [
              '--root-dir',
              cliDir,
              '--apps',
              'audit',
              '--depth',
              'topo',
              '--lock',
              'cached',
              '--no-lock-mutation',
              '--strict',
              '--format',
              'json',
            ]);
            const explicitReport = JSON.parse(
              explicitAppFail.stdout
            ) as WardenReport;
            expect(explicitAppFail.code).toBe(1);
            expect(explicitReport.passed).toBe(false);
            expect(pendingForces(explicitReport)).toHaveLength(1);
            expect(readFileSync(lockPath, 'utf8')).toBe(graphOnlyLock);
          }

          // 3. Combined graph + entry force audits and uncompiled authored drift check.
          writeFileSync(
            appPath,
            appSource({ id: 'hello.renamed', restricted: true })
          );
          compile(root, configured, true);
          const combinedLock = readFileSync(lockPath, 'utf8');
          const combinedWarn = runWardenCli(cliDir);
          expect(combinedWarn.code).toBe(0);
          expect(pendingForces(combinedWarn.report)).toHaveLength(2);
          expect(readFileSync(lockPath, 'utf8')).toBe(combinedLock);
          expect(readFileSync(lockPath, 'utf8')).not.toBe(graphOnlyLock);

          // Authored drift + live topo rule warning are not disguised by verified force lock.
          writeFileSync(
            appPath,
            appSource({
              changed: true,
              id: 'hello.renamed',
              restricted: true,
              versionWithoutExamples: true,
            })
          );
          const drifted = runWardenCli(cliDir);
          expect(drifted.code).toBe(1);
          expect(drifted.report.drift?.stale).toBe(true);
          expect(
            drifted.report.diagnostics.some(
              (entry) => entry.rule === 'version-without-examples'
            )
          ).toBe(true);
          expect(pendingForces(drifted.report)).toHaveLength(2);
          expect(readFileSync(lockPath, 'utf8')).toBe(combinedLock);
        } finally {
          rmSync(root, { force: true, recursive: true });
        }
      },
      testTimeoutMs
    );

    test(
      `${mode}: rejects corrupt hashes and foreign-app or workspace locks fail-closed`,
      async () => {
        const { appRoot, root } = setupProject(configured);
        const cliDir = configured ? root : appRoot;
        const appPath = join(appRoot, 'src', 'app.ts');
        const lockPath = join(appRoot, 'trails.lock');

        try {
          writeFileSync(appPath, appSource({ id: 'hello.current' }));
          compile(root, configured);
          const valid = await readTrailsLock({ dir: appRoot });
          if (valid === null) {
            throw new Error('Expected compiled lock');
          }

          // Tamper forces without recomputing hash -> blocked drift, no trusted pending-force.
          const forcedGraph = annotateTopoGraphForces(valid.topoGraph, [
            {
              change: 'removed',
              details: ['Tampered'],
              id: 'hello.tampered',
              kind: 'trail',
              severity: 'breaking',
            },
          ]);
          writeFileSync(
            lockPath,
            `${JSON.stringify({ ...valid, topoGraph: forcedGraph }, null, 2)}\n`
          );
          const tampered = runWardenCli(cliDir, ['--fail-on', 'warning']);
          expect(tampered.code).toBe(1);
          expect(tampered.report.drift?.blockedReason).toBeDefined();
          expect(pendingForces(tampered.report)).toEqual([]);

          // Hash-consistent lock owned by a different app -> ignored for force audit, identity kept.
          const foreignHash = deriveTopoGraphHash(forcedGraph);
          await writeTrailsLock(
            {
              ...valid,
              scope: { app: 'other-app' },
              topoGraph: forcedGraph,
              topoGraphHash: foreignHash,
            },
            { dir: appRoot }
          );
          const foreign = runWardenCli(cliDir);
          expect(pendingForces(foreign.report)).toEqual([]);
          const foreignCommand = await runWardenCommand({
            args: ['--root-dir', cliDir, '--depth', 'all', '--lock', 'cached'],
            cwd: cliDir,
          });
          expect(foreignCommand.evaluatedTopoId).toBe('audit');
          expect(foreignCommand.report.topoNames).toEqual(['audit']);

          // Lock-skip mode skips reading stored force audit without mutating lock.
          await writeTrailsLock(
            {
              ...valid,
              topoGraph: forcedGraph,
              topoGraphHash: foreignHash,
            },
            { dir: appRoot }
          );
          const skipLock = runWardenCli(cliDir, [
            '--lock',
            'skip',
            '--fail-on',
            'warning',
          ]);
          expect(skipLock.code).toBe(0);
          expect(pendingForces(skipLock.report)).toEqual([]);

          // Corrupt JSON artifact -> blocked without crashing or trusting forces.
          writeFileSync(lockPath, '{not json\n');
          const corrupt = runWardenCli(cliDir);
          expect(corrupt.code).toBe(1);
          expect(corrupt.report.drift?.blockedReason).toBeDefined();
          expect(pendingForces(corrupt.report)).toEqual([]);
        } finally {
          rmSync(root, { force: true, recursive: true });
        }
      },
      testTimeoutMs
    );
  }
});
