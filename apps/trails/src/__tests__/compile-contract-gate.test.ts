import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ConflictError } from '@ontrails/core';
import { expectErr } from '@ontrails/testing';

import { compileTrail } from '../trails/compile.js';
import { reviseTrail } from '../trails/revise.js';
import { runTrail } from './run-trail.fixture.js';
import { workspaceFixtureRoot } from './workspace-fixture-root.fixture.js';

const fixtureParent = workspaceFixtureRoot;

let fixtureDir: string | undefined;
let testStateHome: string | undefined;
let originalTrailsStateHome: string | undefined;

beforeEach(() => {
  originalTrailsStateHome = process.env['TRAILS_STATE_HOME'];
  testStateHome = mkdtempSync(join(tmpdir(), 'compile-contract-gate-state-'));
  process.env['TRAILS_STATE_HOME'] = testStateHome;
});

afterEach(() => {
  if (originalTrailsStateHome === undefined) {
    delete process.env['TRAILS_STATE_HOME'];
  } else {
    process.env['TRAILS_STATE_HOME'] = originalTrailsStateHome;
  }
  if (testStateHome) {
    rmSync(testStateHome, { force: true, recursive: true });
    testStateHome = undefined;
  }
  if (fixtureDir) {
    rmSync(fixtureDir, { force: true, recursive: true });
    fixtureDir = undefined;
  }
});

interface FixtureOptions {
  /** Units the nested `filter.unit` input field accepts. */
  readonly units: readonly string[];
  readonly visibility?: 'internal';
  /** Zod source for the `since` input field. Defaults to a string. */
  readonly since?: string;
}

const writeFixtureApp = (dir: string, options: FixtureOptions): void => {
  mkdirSync(join(dir, 'src'), { recursive: true });
  const units = options.units.map((unit) => `'${unit}'`).join(', ');
  const visibility =
    options.visibility === undefined
      ? ''
      : `\n  visibility: '${options.visibility}',`;
  writeFileSync(
    join(dir, 'src', 'app.ts'),
    `import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

const measure = trail('measure', {
  implementation: async () => Result.ok({ readings: [{ value: 1 }] }),
  input: z.object({
    filter: z.object({ unit: z.enum([${units}]) }),
    since: ${options.since ?? 'z.string()'},
  }),
  intent: 'read',
  output: z.object({ readings: z.array(z.object({ value: z.number() })) }),${visibility}
});

const report = trail('report', {
  composes: ['measure'],
  implementation: async () => Result.ok({ ok: true }),
  input: z.object({}),
  intent: 'read',
  output: z.object({ ok: z.boolean() }),
});

export const app = topo('compile-contract-gate-fixture', { measure, report });
`
  );
};

const newFixtureDir = (): string => {
  fixtureDir = join(
    fixtureParent,
    `compile-contract-gate-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  return fixtureDir;
};

const compileFixture = (dir: string, options?: { readonly force: boolean }) =>
  runTrail(compileTrail, { module: './src/app.ts', rootDir: dir, ...options }, {
    cwd: dir,
  } as never);

const expectCompiles = async (dir: string): Promise<void> => {
  const compiled = await compileFixture(dir);
  expect(compiled.isOk()).toBe(true);
};

describe('compile holds a breaking contract change for an explicit force', () => {
  test('a narrowed nested input field stops compile', async () => {
    const dir = newFixtureDir();
    writeFixtureApp(dir, { units: ['metric', 'imperial'] });
    await expectCompiles(dir);

    writeFixtureApp(dir, { units: ['metric'] });
    const held = await compileFixture(dir);

    const heldError = expectErr(held);
    expect(heldError).toBeInstanceOf(ConflictError);
    expect(heldError.message).toContain('- trail ');
    expect(heldError.message).toContain('enum values removed');
  });

  test('a widened nested input field compiles', async () => {
    const dir = newFixtureDir();
    writeFixtureApp(dir, { units: ['metric'] });
    await expectCompiles(dir);

    writeFixtureApp(dir, { units: ['metric', 'imperial'] });

    await expectCompiles(dir);
  });

  test('a field changed to a type the saved schema cannot describe stops compile', async () => {
    const dir = newFixtureDir();
    writeFixtureApp(dir, { units: ['metric'] });
    await expectCompiles(dir);

    writeFixtureApp(dir, { since: 'z.date()', units: ['metric'] });
    const held = await compileFixture(dir);

    const heldError = expectErr(held);
    expect(heldError).toBeInstanceOf(ConflictError);
  });

  test('a public trail turned internal stops compile', async () => {
    const dir = newFixtureDir();
    writeFixtureApp(dir, { units: ['metric'] });
    await expectCompiles(dir);

    writeFixtureApp(dir, { units: ['metric'], visibility: 'internal' });
    const held = await compileFixture(dir);

    const heldError = expectErr(held);
    expect(heldError).toBeInstanceOf(ConflictError);
  });

  test('a revised trail is still held, and the message names a step that works', async () => {
    const dir = newFixtureDir();
    writeFixtureApp(dir, { units: ['metric', 'imperial'] });
    await expectCompiles(dir);

    const revised = await runTrail(
      reviseTrail,
      { module: './src/app.ts', target: 'measure' },
      { cwd: dir }
    );
    expect(revised.isOk()).toBe(true);
    await expectCompiles(dir);

    const appFile = join(dir, 'src', 'app.ts');
    const source = readFileSync(appFile, 'utf8');
    const currentInput = source.indexOf('\n  input: z.object(');
    const narrowed =
      source.slice(0, currentInput) +
      source.slice(currentInput).replace("'metric', 'imperial'", "'metric'");
    expect(narrowed).toContain("'metric', 'imperial'");
    writeFileSync(appFile, narrowed);

    const held = await compileFixture(dir);
    const heldError = expectErr(held);
    expect(heldError).toBeInstanceOf(ConflictError);
    expect(heldError.message).toContain(
      'Revert the change, or rerun with --force to accept it.'
    );
    expect(heldError.message).toContain('enum values removed');
    expect(heldError.message).toContain(
      'a caller that names no version gets the new contract'
    );
    expect(heldError.message).not.toContain('Add a version entry');

    const forced = await compileFixture(dir, { force: true });
    expect(forced.isOk()).toBe(true);
    await expectCompiles(dir);
  });

  test('a trail that also becomes internal is held without advice about versions', async () => {
    const dir = newFixtureDir();
    writeFixtureApp(dir, { units: ['metric', 'imperial'] });
    await expectCompiles(dir);

    writeFixtureApp(dir, { units: ['metric'], visibility: 'internal' });
    const held = await compileFixture(dir);

    const heldError = expectErr(held);
    expect(heldError).toBeInstanceOf(ConflictError);
    expect(heldError.message).toContain('enum values removed');
    expect(heldError.message).not.toContain('version entry');
  });

  test('a removed trail is held without advice about versions', async () => {
    const dir = newFixtureDir();
    writeFixtureApp(dir, { units: ['metric'] });
    await expectCompiles(dir);

    const appFile = join(dir, 'src', 'app.ts');
    writeFileSync(
      appFile,
      readFileSync(appFile, 'utf8').replace(
        '{ measure, report }',
        '{ measure }'
      )
    );
    const held = await compileFixture(dir);

    const heldError = expectErr(held);
    expect(heldError).toBeInstanceOf(ConflictError);
    expect(heldError.message).toContain('Revert the change, or rerun');
    expect(heldError.message).not.toContain('version entry');
  });
});
