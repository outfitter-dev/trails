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
    write(
      'src/generated/files.ts',
      "import { writeFileSync } from 'node:fs';\nexport const saveNote = () => writeFileSync('note.txt', '');\n"
    );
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
});
