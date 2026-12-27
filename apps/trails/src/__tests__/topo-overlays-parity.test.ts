import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createTopoStore,
  deriveTopoGraphHash,
  readTopoGraph,
} from '@ontrails/topography';

import { compileTrail } from '../trails/compile.js';
import { surveyDiffTrail } from '../trails/survey.js';
import { topoPinTrail } from '../trails/topo-pin.js';
import { runTrail } from './run-trail.fixture.js';
import { workspaceFixtureRoot } from './workspace-fixture-root.fixture.js';

const fixtureParent = workspaceFixtureRoot;

let fixtureDir: string | undefined;
let testStateHome: string | undefined;
let originalTrailsStateHome: string | undefined;

beforeEach(() => {
  originalTrailsStateHome = process.env['TRAILS_STATE_HOME'];
  testStateHome = mkdtempSync(join(tmpdir(), 'topo-overlays-parity-state-'));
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

/** An app whose overlay binds a CLI name and groups a trail under a trailhead. */
const writeFixtureApp = (dir: string): void => {
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(
    join(dir, 'src', 'app.ts'),
    `import { Result, surfaceOverlay, topo, trail } from '@ontrails/core';
import { z } from 'zod';

const hello = trail('hello', {
  implementation: async () => Result.ok({ message: 'hi' }),
  input: z.object({ name: z.string().optional() }),
  intent: 'read',
  output: z.object({ message: z.string() }),
});

export const app = topo('topo-overlays-parity-fixture', { hello });

export const trailsOverlays = [
  surfaceOverlay({ cli: { hi: 'hello' }, mcp: { greetings: ['hello'] } }),
];
`
  );
};

const newFixtureDir = (): string => {
  fixtureDir = join(
    fixtureParent,
    `topo-overlays-parity-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  writeFixtureApp(fixtureDir);
  return fixtureDir;
};

const compileFixture = async (dir: string): Promise<void> => {
  const compiled = await runTrail(
    compileTrail,
    { module: './src/app.ts', rootDir: dir },
    { cwd: dir } as never
  );
  if (compiled.isErr()) {
    throw compiled.error;
  }
};

describe('saved and current topo read the same overlays', () => {
  test('a diff right after compile reports no change', async () => {
    const dir = newFixtureDir();
    await compileFixture(dir);

    const result = await runTrail(
      surveyDiffTrail,
      { against: 'saved', module: './src/app.ts', rootDir: dir },
      { cwd: dir } as never
    );

    expect(result.isOk()).toBe(true);
    expect(result.unwrap()).toMatchObject({
      breaking: [],
      hasBreaking: false,
      info: [],
      warnings: [],
    });
  });

  test('a pin records the graph and source fingerprint that compile recorded', async () => {
    const dir = newFixtureDir();
    await compileFixture(dir);
    const saved = await readTopoGraph({ dir });
    expect(saved).not.toBeNull();
    const savedHash = saved === null ? undefined : deriveTopoGraphHash(saved);
    const store = createTopoStore({ rootDir: dir });
    const compiled = store.exports.get();

    const pinned = await runTrail(
      topoPinTrail,
      { module: './src/app.ts', name: 'baseline', rootDir: dir },
      { cwd: dir } as never
    );

    expect(pinned.isOk()).toBe(true);
    const { snapshot } = pinned.unwrap();
    expect(snapshot.sourceFingerprint).toBeDefined();
    const pinnedExport = store.exports.get({ pin: 'baseline' });
    expect(pinnedExport?.topoGraphHash).toBe(compiled?.topoGraphHash);
    expect(pinnedExport?.topoGraphHash).toBe(savedHash);
    expect(store.exports.get()?.topoGraphHash).toBe(savedHash);
  });

  test('a diff against a pin of the same topo reports no change', async () => {
    const dir = newFixtureDir();
    await compileFixture(dir);
    const pinned = await runTrail(
      topoPinTrail,
      { module: './src/app.ts', name: 'baseline', rootDir: dir },
      { cwd: dir } as never
    );
    expect(pinned.isOk()).toBe(true);

    const result = await runTrail(
      surveyDiffTrail,
      { against: 'baseline', module: './src/app.ts', rootDir: dir },
      { cwd: dir } as never
    );

    expect(result.isOk()).toBe(true);
    expect(result.unwrap()).toMatchObject({
      breaking: [],
      info: [],
      warnings: [],
    });
  });
});
