import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { resource, Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { runWarden } from '../cli.js';
import type { WardenRunOptions } from '../cli.js';

const notes = resource('notes', {
  create: () => Result.ok({}),
  dryRun: () => Result.ok({ instance: {} }),
  mock: () => ({}),
});

const defineAddNote = (dryRun?: boolean) =>
  trail('note.add', {
    ...(dryRun === undefined ? {} : { dryRun }),
    implementation: () => Result.ok({}),
    input: z.object({}),
    intent: 'write',
    output: z.object({}),
    resources: [notes],
  });

const derived = topo('derived', { addNote: defineAddNote(), notes });

const DIRECT_WRITE = `import { saveNote } from '../generated/files.js';
trail('note.add', {
  intent: 'write',
  resources: [notes],
  implementation: async () => { saveNote(); return Result.ok({}); },
});
`;

const FILES =
  "import { writeFileSync } from 'node:fs';\nexport const saveNote = () => writeFileSync('note.txt', '');\n";

describe('dry-run rules in a Warden run', () => {
  let rootDir = '';

  const write = (path: string, code: string): void => {
    const target = join(rootDir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, code);
  };

  const findings = async (
    options: WardenRunOptions
  ): Promise<readonly string[]> => {
    const report = await runWarden({ rootDir, ...options });
    return report.diagnostics.flatMap(({ rule }) =>
      rule === 'dry-run-direct-write' || rule === 'undeclared-dry-run-read'
        ? [rule]
        : []
    );
  };

  beforeEach(() => {
    rootDir = mkdtempSync(join(tmpdir(), 'warden-dry-run-'));
    write('src/trails/note.ts', DIRECT_WRITE);
    write('src/generated/files.ts', FILES);
  });

  afterEach(() => {
    rmSync(rootDir, { force: true, recursive: true });
  });

  test.each([
    { depth: 'topo' },
    { depth: 'all' },
    { tier: 'topo-aware' },
  ] as const)('run with %p', async (selection) => {
    expect(await findings({ ...selection, topo: derived })).toEqual([
      'dry-run-direct-write',
    ]);
  });

  test('do not follow a helper the scope excludes', async () => {
    expect(
      await findings({
        depth: 'topo',
        scope: { exclude: ['src/generated/**'] },
        topo: derived,
      })
    ).toEqual([]);
  });

  test('skip an ID that different trails share when only one supports dry run', async () => {
    const declined = topo('declined', { addNote: defineAddNote(false), notes });

    expect(
      await findings({
        depth: 'topo',
        topos: [
          { name: 'derived', topo: derived },
          { name: 'declined', topo: declined },
        ],
      })
    ).toEqual([]);
  });

  test('keep an ID that different trails share when their support agrees', async () => {
    const other = topo('other', { addNote: defineAddNote(), notes });

    expect(
      await findings({
        depth: 'topo',
        topos: [
          { name: 'derived', topo: derived },
          { name: 'other', topo: other },
        ],
      })
    ).toEqual(['dry-run-direct-write']);
  });

  describe('in a workspace', () => {
    const app = (name: string, appTopo: typeof derived) => ({
      name,
      rootDir: join(rootDir, 'apps', name),
      topo: appTopo,
    });

    beforeEach(() => {
      rmSync(join(rootDir, 'src/trails'), { recursive: true });
      write(
        'trails.config.ts',
        "export default { workspace: { apps: { alpha: { root: 'apps/alpha' }, beta: { root: 'apps/beta' } } } };\n"
      );
      for (const name of ['alpha', 'beta']) {
        write(`apps/${name}/package.json`, `{ "name": "${name}" }`);
        write(`apps/${name}/src/app.ts`, '');
      }
      write('apps/beta/src/generated/files.ts', FILES);
      write('apps/beta/src/trails/note.ts', DIRECT_WRITE);
    });

    test('skip an app the run did not load', async () => {
      expect(
        await findings({ depth: 'topo', topos: [app('alpha', derived)] })
      ).toEqual([]);
    });

    test('answer each app from its own topo', async () => {
      const declined = topo('declined', {
        addNote: defineAddNote(false),
        notes,
      });

      expect(
        await findings({
          depth: 'topo',
          topos: [app('alpha', declined), app('beta', derived)],
        })
      ).toEqual(['dry-run-direct-write']);
      expect(
        await findings({
          depth: 'topo',
          topos: [app('alpha', derived), app('beta', declined)],
        })
      ).toEqual([]);
    });

    test('still check shared files outside every app', async () => {
      rmSync(join(rootDir, 'apps/beta/src/trails'), { recursive: true });
      write('src/trails/note.ts', DIRECT_WRITE);

      expect(
        await findings({ depth: 'topo', topos: [app('alpha', derived)] })
      ).toEqual(['dry-run-direct-write']);
    });
  });
});
