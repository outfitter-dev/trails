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

import { readTrailsLock } from '@ontrails/topography';

import type { WardenReport } from '../cli.js';
import { runWardenCommand } from '../command.js';

const repoRoot = resolve(import.meta.dir, '../../../..');
const trailsBin = resolve(repoRoot, 'apps/trails/bin/trails.ts');
const wardenBin = resolve(repoRoot, 'packages/warden/bin/warden.ts');
const cliTimeoutMs = 30_000;
const testTimeoutMs = 60_000;

const appSource = (
  appId: string,
  trailId: string,
  changed = false
): string => `import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';
const hello = trail('${trailId}', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({${changed ? 'name: z.string()' : ''}}),
  intent: 'read',
  output: z.object({ ok: z.boolean() }),
  permit: 'public',
});
export const app = topo('${appId}', { hello });
`;

const setupWorkspace = (apps: Record<string, string>): string => {
  const root = mkdtempSync(join(tmpdir(), 'warden-apps-drift-'));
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
  const configApps = Object.fromEntries(
    Object.entries(apps).map(([id, appRoot]) => [id, { root: appRoot }])
  );
  writeFileSync(
    join(root, 'trails.config.ts'),
    `export default ${JSON.stringify({ workspace: { apps: configApps } }, null, 2)};\n`
  );
  for (const appRelRoot of Object.values(apps)) {
    mkdirSync(join(root, appRelRoot, 'src'), { recursive: true });
  }
  return root;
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

const compileApp = (root: string, appId: string): void => {
  const result = runCli(root, trailsBin, [
    'compile',
    '--permit',
    JSON.stringify({
      actors: [],
      id: 'warden-apps-drift-test',
      scopes: ['topo:write'],
    }),
    '--root-dir',
    root,
    '--app',
    appId,
  ]);
  expect(result.code).toBe(0);
};

const runWardenCli = (
  cwd: string,
  rootDir: string,
  appsArg?: string
): { readonly code: number | null; readonly report: WardenReport } => {
  const result = runCli(cwd, wardenBin, [
    '--root-dir',
    rootDir,
    ...(appsArg === undefined ? [] : ['--apps', appsArg]),
    '--depth',
    'all',
    '--lock',
    'cached',
    '--no-lock-mutation',
    '--format',
    'json',
  ]);
  return {
    code: result.code,
    report: JSON.parse(result.stdout) as WardenReport,
  };
};

describe('Warden package CLI --apps app-owned lock selection (TRL-1388)', () => {
  test(
    'checks selected app against app-owned lock, fails on authored drift matching standalone control, and preserves --no-lock-mutation',
    async () => {
      const root = setupWorkspace({ audit: 'apps/audit' });
      const appRoot = join(root, 'apps', 'audit');
      const appPath = join(appRoot, 'src', 'app.ts');
      const lockPath = join(appRoot, 'trails.lock');

      try {
        writeFileSync(appPath, appSource('audit', 'hello.old', false));
        compileApp(root, 'audit');
        const initialLock = await readTrailsLock({ dir: appRoot });
        const lockBytes = readFileSync(lockPath, 'utf8');
        expect(initialLock).not.toBeNull();
        if (initialLock === null) {
          throw new Error('Expected compiled trails.lock');
        }

        // Clean baseline: compares fresh audit contract against apps/audit/trails.lock.
        const clean = runWardenCli(root, root, 'audit');
        expect(clean.code).toBe(0);
        expect(clean.report.passed).toBe(true);
        expect(clean.report.drift).toMatchObject({
          committedHash: initialLock.topoGraphHash,
          currentHash: initialLock.topoGraphHash,
          stale: false,
        });
        expect(readFileSync(lockPath, 'utf8')).toBe(lockBytes);

        // Mutate authored input without compiling -> must fail drift identically to standalone control.
        writeFileSync(appPath, appSource('audit', 'hello.old', true));
        const drifted = runWardenCli(root, root, 'audit');
        const control = runWardenCli(appRoot, appRoot);
        expect(drifted.code).toBe(1);
        expect(drifted.report.passed).toBe(false);
        expect(drifted.report.drift).toMatchObject({
          committedHash: initialLock.topoGraphHash,
          currentHash: control.report.drift?.currentHash,
          stale: true,
        });
        expect(control.code).toBe(1);
        expect(control.report.drift?.stale).toBe(true);
        expect(control.report.drift?.committedHash).toBe(
          initialLock.topoGraphHash
        );
        expect(readFileSync(lockPath, 'utf8')).toBe(lockBytes);
      } finally {
        rmSync(root, { force: true, recursive: true });
      }
    },
    testTimeoutMs
  );

  test(
    'fails on missing or corrupt app lock without falling back to sibling or workspace-root locks, and preserves Config-owned identity',
    async () => {
      const root = setupWorkspace({
        audit: 'apps/audit',
        other: 'apps/other',
      });
      const auditRoot = join(root, 'apps', 'audit');
      const otherRoot = join(root, 'apps', 'other');
      const auditPath = join(auditRoot, 'src', 'app.ts');
      const otherPath = join(otherRoot, 'src', 'app.ts');
      const auditLockPath = join(auditRoot, 'trails.lock');

      try {
        writeFileSync(auditPath, appSource('audit', 'audit.ping', false));
        writeFileSync(otherPath, appSource('other', 'other.ping', false));
        compileApp(root, 'audit');
        compileApp(root, 'other');

        const compiledAuditLock = readFileSync(auditLockPath, 'utf8');
        const compiledOtherLock = readFileSync(
          join(otherRoot, 'trails.lock'),
          'utf8'
        );

        // Plant a fresh workspace-root lock with matching hash so fallback would falsely pass if attempted.
        writeFileSync(join(root, 'trails.lock'), compiledAuditLock);
        rmSync(auditLockPath);

        const missingAudit = runWardenCli(root, root, 'audit');
        expect(missingAudit.code).toBe(1);
        expect(missingAudit.report.passed).toBe(false);
        expect(missingAudit.report.drift).toMatchObject({
          committedHash: null,
          currentHash: 'blocked',
          stale: true,
        });
        expect(missingAudit.report.drift?.blockedReason).toContain(
          auditLockPath
        );

        // Selecting 'other' works cleanly even while 'audit' lock is missing, without reading workspace root.
        rmSync(join(root, 'trails.lock'));
        const cleanOther = runWardenCli(root, root, 'other');
        expect(cleanOther.code).toBe(0);
        expect(cleanOther.report.passed).toBe(true);
        expect(readFileSync(join(otherRoot, 'trails.lock'), 'utf8')).toBe(
          compiledOtherLock
        );

        // Corrupt audit lock -> fails closed.
        writeFileSync(auditLockPath, '{corrupt');
        const corruptAudit = runWardenCli(root, root, 'audit');
        expect(corruptAudit.code).toBe(1);
        expect(corruptAudit.report.drift?.blockedReason).toBeDefined();
        expect(corruptAudit.report.drift?.stale).toBe(true);

        // Foreign scope.app lock identity -> fails closed against Config-owned identity "audit".
        const parsedLock = JSON.parse(compiledAuditLock) as Record<
          string,
          unknown
        >;
        writeFileSync(
          auditLockPath,
          `${JSON.stringify(
            {
              ...parsedLock,
              scope: {
                ...(parsedLock['scope'] as Record<string, unknown>),
                app: 'other',
              },
            },
            null,
            2
          )}\n`
        );
        const foreignScopeLock = runWardenCli(root, root, 'audit');
        expect(foreignScopeLock.code).toBe(1);
        expect(foreignScopeLock.report.passed).toBe(false);
        expect(foreignScopeLock.report.drift?.stale).toBe(true);
        expect(foreignScopeLock.report.drift?.blockedReason).toContain(
          '"audit"'
        );

        // Invalid summary integrity -> fails closed against Config-owned identity "audit".
        writeFileSync(
          auditLockPath,
          `${JSON.stringify(
            {
              ...parsedLock,
              summary: {
                ...(parsedLock['summary'] as Record<string, unknown>),
                trails: 999,
              },
            },
            null,
            2
          )}\n`
        );
        const invalidSummaryLock = runWardenCli(root, root, 'audit');
        expect(invalidSummaryLock.code).toBe(1);
        expect(invalidSummaryLock.report.passed).toBe(false);
        expect(invalidSummaryLock.report.drift?.stale).toBe(true);
        expect(invalidSummaryLock.report.drift?.blockedReason).toContain(
          'summary'
        );

        // Mismatched exported topo name -> rejects against Config-owned identity "audit".
        writeFileSync(auditLockPath, compiledAuditLock);
        writeFileSync(auditPath, appSource('wrong-name', 'audit.ping', false));
        const wrongIdentity = await runWardenCommand({
          args: [
            '--root-dir',
            root,
            '--apps',
            'audit',
            '--depth',
            'all',
            '--lock',
            'cached',
            '--no-lock-mutation',
          ],
          cwd: root,
        });
        expect(wrongIdentity.exitCode).toBe(1);
        expect(wrongIdentity.preflightError?.message).toContain('"audit"');

        // Unconfigured app selector -> rejected explicitly instead of workspace fallback.
        const unknownSelector = await runWardenCommand({
          args: [
            '--root-dir',
            root,
            '--apps',
            'missing',
            '--depth',
            'all',
            '--lock',
            'cached',
            '--no-lock-mutation',
          ],
          cwd: root,
        });
        expect(unknownSelector.exitCode).toBe(1);
        expect(unknownSelector.preflightError?.message).toContain(
          'workspace.apps'
        );
      } finally {
        rmSync(root, { force: true, recursive: true });
      }
    },
    testTimeoutMs
  );

  test(
    'selects configured apps via TRAILS_APPS and warden.apps config against app-owned locks',
    async () => {
      const envRoot = setupWorkspace({
        audit: 'apps/audit',
        other: 'apps/other',
      });
      const wardenAppsRoot = setupWorkspace({
        audit: 'apps/audit',
        other: 'apps/other',
      });

      try {
        writeFileSync(
          join(envRoot, 'apps/audit/src/app.ts'),
          appSource('audit', 'audit.ping', false)
        );
        writeFileSync(
          join(envRoot, 'apps/other/src/app.ts'),
          appSource('other', 'other.ping', true)
        );
        compileApp(envRoot, 'audit');

        const envSelected = await runWardenCommand({
          args: [
            '--root-dir',
            envRoot,
            '--depth',
            'all',
            '--lock',
            'cached',
            '--no-lock-mutation',
          ],
          cwd: envRoot,
          env: { TRAILS_APPS: 'audit' },
        });
        expect(envSelected.exitCode).toBe(0);
        expect(envSelected.evaluatedTopoId).toBe('audit');

        writeFileSync(
          join(wardenAppsRoot, 'apps/audit/src/app.ts'),
          appSource('audit', 'audit.ping', true)
        );
        writeFileSync(
          join(wardenAppsRoot, 'apps/other/src/app.ts'),
          appSource('other', 'other.ping', false)
        );
        compileApp(wardenAppsRoot, 'other');

        const wardenAppsConfigPath = join(
          wardenAppsRoot,
          'trails.warden-apps.config.ts'
        );
        rmSync(join(wardenAppsRoot, 'trails.config.ts'));
        writeFileSync(
          wardenAppsConfigPath,
          "export default { warden: { apps: ['other'] }, workspace: { apps: { audit: { root: 'apps/audit' }, other: { root: 'apps/other' } } } };\n"
        );
        const configSelected = await runWardenCommand({
          args: [
            '--root-dir',
            wardenAppsRoot,
            '--config-path',
            wardenAppsConfigPath,
            '--depth',
            'all',
            '--lock',
            'cached',
            '--no-lock-mutation',
          ],
          cwd: wardenAppsRoot,
        });
        expect(configSelected.exitCode).toBe(0);
        expect(configSelected.evaluatedTopoId).toBe('other');
      } finally {
        rmSync(envRoot, { force: true, recursive: true });
        rmSync(wardenAppsRoot, { force: true, recursive: true });
      }
    },
    testTimeoutMs
  );
});
