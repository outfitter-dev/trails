import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

import { deriveCliCommands } from '@ontrails/cli';
import { deriveDryRunSupport, run } from '@ontrails/core';
import { describe, expect, test } from 'bun:test';

import { app } from '../app.js';
import { reviseTrail } from '../trails/revise.js';
import { runTrail } from './run-trail.fixture.js';

const CLI_BIN = resolve(import.meta.dir, '../../bin/trails.ts');
const CORE_MODULE = import.meta.resolve('@ontrails/core');
const ZOD_MODULE = import.meta.resolve('zod');
const VERSION_WRITE_PERMIT = JSON.stringify({
  actors: [],
  id: 'revise-dry-run-test',
  scopes: ['version:write'],
});

const repoTempDir = (): string =>
  mkdtempSync(join(resolve('.'), '.trails-life-revise-'));

const sha256 = (filePath: string): string =>
  createHash('sha256').update(readFileSync(filePath)).digest('hex');

const writeReviseFixture = (
  dir: string,
  options: { readonly includeResultValueImport?: boolean } = {}
): string => {
  mkdirSync(join(dir, 'src'), { recursive: true });
  const appPath = join(dir, 'src', 'app.ts');
  const coreImports =
    options.includeResultValueImport === false
      ? `import type { Result } from ${JSON.stringify(CORE_MODULE)};\nimport { topo, trail } from ${JSON.stringify(CORE_MODULE)};`
      : `import { Result, topo, trail } from ${JSON.stringify(CORE_MODULE)};`;
  writeFileSync(
    appPath,
    `${coreImports}
import { z } from ${JSON.stringify(ZOD_MODULE)};

export const quoteTrail = trail('quote', {
  implementation: async () => Result.ok({ ok: true }),
  input: z.object({}),
  output: z.object({ ok: z.boolean() }),
  version: 1,
});

export default topo('revise-fixture', { quoteTrail });
`
  );
  return appPath;
};

const runCliRevise = (cwd: string, args: readonly string[]) => {
  const proc = Bun.spawnSync(
    [
      process.execPath,
      CLI_BIN,
      'revise',
      ...args,
      '--permit',
      VERSION_WRITE_PERMIT,
      '--json',
    ],
    { cwd, env: { ...process.env } }
  );
  return {
    exitCode: proc.exitCode,
    stderr: proc.stderr.toString(),
    stdout: proc.stdout.toString(),
  };
};

describe('TRL-1384: trails revise --dry-run preview', () => {
  test('declares trail dryRun capability without duplicating dryRun in input schema', () => {
    expect(deriveDryRunSupport(reviseTrail, app)).toMatchObject({
      supported: true,
    });
    const command = deriveCliCommands(app)
      .unwrap()
      .find((cmd) => cmd.trail.id === 'revise');
    expect(command?.flags.map((flag) => flag.name)).toContain('dry-run');
    expect(reviseTrail.output).toBeDefined();
    expect(
      Object.keys(
        (reviseTrail.input as { readonly shape?: Record<string, unknown> })
          .shape ?? {}
      )
    ).not.toContain('dryRun');
  });

  test('CLI --dry-run previews revision without modifying source bytes and matches applied plan', () => {
    const dir = repoTempDir();
    try {
      const appPath = writeReviseFixture(dir);
      const beforeHash = sha256(appPath);
      const beforeSource = readFileSync(appPath, 'utf8');

      const dryRun = runCliRevise(dir, [
        'quote',
        '--as',
        'revision',
        '--module',
        './src/app.ts',
        '--dry-run',
      ]);

      expect(dryRun.exitCode).toBe(0);
      expect(sha256(appPath)).toBe(beforeHash);
      expect(readFileSync(appPath, 'utf8')).toBe(beforeSource);

      const preview = JSON.parse(dryRun.stdout) as {
        readonly dryRun: boolean;
        readonly filePath: string;
        readonly plannedOperations: readonly {
          readonly kind: string;
          readonly path: string;
        }[];
        readonly trailId: string;
        readonly updated: boolean;
      };
      expect(preview).toEqual({
        dryRun: true,
        filePath: appPath,
        plannedOperations: [{ kind: 'write', path: 'src/app.ts' }],
        trailId: 'quote',
        updated: false,
      });

      const applied = runCliRevise(dir, [
        'quote',
        '--as',
        'revision',
        '--module',
        './src/app.ts',
      ]);
      expect(applied.exitCode).toBe(0);
      const appliedJson = JSON.parse(applied.stdout) as typeof preview;
      expect(appliedJson).toEqual({
        dryRun: false,
        filePath: appPath,
        plannedOperations: preview.plannedOperations,
        trailId: 'quote',
        updated: true,
      });
      expect(sha256(appPath)).not.toBe(beforeHash);
      expect(readFileSync(appPath, 'utf8')).toContain('version: 2,');
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('dry-run previews historical fork edits and warnings before any write, then reports no-op once forked', async () => {
    const dir = repoTempDir();
    try {
      const appPath = writeReviseFixture(dir, {
        includeResultValueImport: false,
      });
      const initialRevision = await runTrail(
        reviseTrail,
        { as: 'revision', module: './src/app.ts', target: 'quote' },
        { cwd: dir, dryRun: false }
      );
      expect(initialRevision.isOk()).toBe(true);

      const beforeForkSource = readFileSync(appPath, 'utf8');
      const beforeForkHash = sha256(appPath);

      const forkPreview = await run(
        app,
        'revise',
        { as: 'fork', module: './src/app.ts', rootDir: dir, target: 'quote@1' },
        {
          ctx: { permit: JSON.parse(VERSION_WRITE_PERMIT) },
          dryRun: true,
        }
      );
      expect(forkPreview.isOk()).toBe(true);
      if (forkPreview.isOk()) {
        expect(forkPreview.value).toMatchObject({
          dryRun: true,
          filePath: appPath,
          plannedOperations: [{ kind: 'write', path: 'src/app.ts' }],
          trailId: 'quote',
          updated: false,
        });
        expect(
          typeof forkPreview.value === 'object' &&
            forkPreview.value !== null &&
            'warnings' in forkPreview.value &&
            Array.isArray(forkPreview.value.warnings) &&
            forkPreview.value.warnings.length > 0
        ).toBe(true);
      }
      expect(sha256(appPath)).toBe(beforeForkHash);
      expect(readFileSync(appPath, 'utf8')).toBe(beforeForkSource);

      const forkApply = await runTrail(
        reviseTrail,
        { as: 'fork', module: './src/app.ts', rootDir: dir, target: 'quote@1' },
        { cwd: dir, dryRun: false }
      );
      expect(forkApply.isOk()).toBe(true);
      if (forkApply.isOk()) {
        expect(forkApply.value.updated).toBe(true);
        expect(forkApply.value.dryRun).toBe(false);
      }

      const afterForkSource = readFileSync(appPath, 'utf8');
      const noopPreview = await runTrail(
        reviseTrail,
        { as: 'fork', module: './src/app.ts', rootDir: dir, target: 'quote@1' },
        { cwd: dir, dryRun: true }
      );
      expect(noopPreview.isOk()).toBe(true);
      if (noopPreview.isOk()) {
        expect(noopPreview.value).toEqual({
          dryRun: true,
          filePath: appPath,
          plannedOperations: [],
          trailId: 'quote',
          updated: false,
        });
      }
      expect(readFileSync(appPath, 'utf8')).toBe(afterForkSource);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('dry-run still validates target and fork requirements without modifying source', () => {
    const dir = repoTempDir();
    try {
      const appPath = writeReviseFixture(dir);
      const beforeSource = readFileSync(appPath, 'utf8');

      const badVersion = runCliRevise(dir, [
        'quote@1',
        '--as',
        'revision',
        '--module',
        './src/app.ts',
        '--dry-run',
      ]);
      expect(badVersion.exitCode).not.toBe(0);
      expect(readFileSync(appPath, 'utf8')).toBe(beforeSource);

      const missingTrail = runCliRevise(dir, [
        'missing.trail',
        '--as',
        'revision',
        '--module',
        './src/app.ts',
        '--dry-run',
      ]);
      expect(missingTrail.exitCode).not.toBe(0);
      expect(readFileSync(appPath, 'utf8')).toBe(beforeSource);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });
});
