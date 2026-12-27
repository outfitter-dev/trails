import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ConflictError } from '@ontrails/core';

import { compileTrail } from '../trails/compile.js';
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

const compileFixture = (dir: string) =>
  runTrail(compileTrail, { module: './src/app.ts', rootDir: dir }, {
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

    expect(held.isErr()).toBe(true);
    expect(held.error).toBeInstanceOf(ConflictError);
    expect(held.error?.message).toContain('- trail ');
    expect(held.error?.message).toContain('enum values removed');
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

    expect(held.isErr()).toBe(true);
    expect(held.error).toBeInstanceOf(ConflictError);
  });

  test('a public trail turned internal stops compile', async () => {
    const dir = newFixtureDir();
    writeFixtureApp(dir, { units: ['metric'] });
    await expectCompiles(dir);

    writeFixtureApp(dir, { units: ['metric'], visibility: 'internal' });
    const held = await compileFixture(dir);

    expect(held.isErr()).toBe(true);
    expect(held.error).toBeInstanceOf(ConflictError);
  });
});
