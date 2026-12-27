import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import type { Result } from '@ontrails/core';
import {
  deriveTrailsDbPath,
  executeTrail,
  openReadTrailsDb,
  TimeoutError,
  ValidationError,
} from '@ontrails/core';
import { createDevStore } from '@ontrails/observability/dev';

import { devCleanTrail } from '../trails/dev-clean.js';
import { devResetTrail } from '../trails/dev-reset.js';
import { devStatsTrail } from '../trails/dev-stats.js';
import { guideTrail } from '../trails/guide.js';
import {
  surveyBriefTrail,
  surveyTrail,
  surveyTrailDetailTrail,
} from '../trails/survey.js';
import { compileTrail } from '../trails/compile.js';
import { topoHistoryTrail } from '../trails/topo-history.js';
import { topoPinTrail } from '../trails/topo-pin.js';
import { topoTrail } from '../trails/topo.js';
import { topoUnpinTrail } from '../trails/topo-unpin.js';
import { validateTrail } from '../trails/validate.js';
import { mapTopoExportError } from '../trails/topo-store-support.js';
import { runTrail } from './run-trail.fixture.js';
import { workspaceFixtureRoot } from './workspace-fixture-root.fixture.js';

const repoTempDir = (): string =>
  join(
    workspaceFixtureRoot,
    `topo-dev-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );

let testStateHome: string | undefined;
let originalTrailsStateHome: string | undefined;

const restoreTrailsStateHome = (value: string | undefined): void => {
  if (value === undefined) {
    delete process.env['TRAILS_STATE_HOME'];
    return;
  }
  process.env['TRAILS_STATE_HOME'] = value;
};

beforeEach(() => {
  originalTrailsStateHome = process.env['TRAILS_STATE_HOME'];
  testStateHome = repoTempDir();
  process.env['TRAILS_STATE_HOME'] = testStateHome;
});

afterEach(() => {
  restoreTrailsStateHome(originalTrailsStateHome);
  if (testStateHome !== undefined) {
    rmSync(testStateHome, { force: true, recursive: true });
  }
  testStateHome = undefined;
});

const expectOk = <T>(result: Result<T, Error>): T => {
  if (result.isErr()) {
    throw result.error;
  }
  return result.value;
};

const expectErr = <E extends Error>(result: Result<unknown, E>): E => {
  if (result.isOk()) {
    throw new Error('expected result to be an error');
  }
  return result.error;
};

const moduleInput = { module: './src/app.ts' } as const;

const countTopoSnapshots = (rootDir: string): number => {
  const db = openReadTrailsDb({ rootDir });
  try {
    return (
      db
        .query<{ count: number }, []>(
          'SELECT COUNT(*) as count FROM topo_snapshots'
        )
        .get()?.count ?? 0
    );
  } finally {
    db.close();
  }
};

const writeAppFixture = (
  dir: string,
  options?: { readonly includeAuthTrail?: boolean }
): void => {
  const authTrail = options?.includeAuthTrail
    ? `
const authCheck = trail('auth.check', {
  implementation: async () => Result.ok({ ok: true }),
  input: z.object({}),
  intent: 'read',
  output: z.object({ ok: z.boolean() }),
});
`
    : '';
  const topoMembers = options?.includeAuthTrail
    ? 'authCheck, dbMain, goodbye, hello'
    : 'dbMain, goodbye, hello';
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(
    join(dir, 'src', 'app.ts'),
    `import { Result, resource, topo, trail } from '@ontrails/core';
import { z } from 'zod';

const hello = trail('hello', {
  implementation: async (input) => Result.ok({ message: \`Hello, \${input.name ?? 'world'}!\` }),
  composes: ['goodbye'],
  examples: [{ input: {}, name: 'Default greeting' }],
  input: z.object({ name: z.string().optional() }),
  intent: 'read',
  output: z.object({ message: z.string() }),
  resources: [
    resource('db.main', {
      create: () => Result.ok({ source: 'factory' }),
    }),
  ],
});

const goodbye = trail('goodbye', {
  implementation: async () => Result.ok({ ok: true }),
  input: z.object({}),
  intent: 'write',
  output: z.object({ ok: z.boolean() }),
});

const [dbMain] = hello.resources;
if (!dbMain) {
  throw new Error('expected hello to declare db.main');
}

${authTrail}
export const app = topo('fixture-app', { ${topoMembers} });
`
  );
};

describe('topo and dev trails', () => {
  test('maps sqlite lock failures to a retryable compile timeout', () => {
    const sqliteError = Object.assign(new Error('database is locked'), {
      code: 'SQLITE_BUSY',
    });

    const mapped = mapTopoExportError(sqliteError);

    expect(mapped).toBeInstanceOf(TimeoutError);
    expect(mapped.message).toContain('topo store lock');
    expect((mapped as TimeoutError).category).toBe('timeout');
    expect((mapped as TimeoutError).retryable).toBe(true);
    expect((mapped as TimeoutError).context).toMatchObject({
      operation: 'compile',
      reason: 'sqlite-lock-contention',
      resource: 'trails.db',
    });
  });

  test('topo surfaces current summary, detail, and compile/verify flow', async () => {
    const dir = repoTempDir();

    try {
      writeAppFixture(dir);

      const summary = expectOk(
        await topoTrail.implementation(moduleInput, { cwd: dir } as never)
      );
      expect(summary.app.name).toBe('fixture-app');
      expect(summary.list.count).toBe(2);
      expect(summary.list.resourceCount).toBe(1);
      expect(summary.lockExists).toBe(false);

      const detail = expectOk(
        await surveyTrailDetailTrail.implementation(
          { ...moduleInput, id: 'hello' },
          {
            cwd: dir,
          } as never
        )
      );
      expect(detail).toMatchObject({
        id: 'hello',
        kind: 'trail',
        resources: ['db.main'],
      });
      expect(surveyTrailDetailTrail.output?.safeParse(detail).success).toBe(
        true
      );

      const compileResult = expectOk(
        await runTrail(compileTrail, { ...moduleInput, rootDir: dir }, {
          cwd: dir,
        } as never)
      );
      const snapshotCountAfterExport = countTopoSnapshots(dir);
      expect(compileResult.hash).toHaveLength(64);
      expect(existsSync(join(dir, 'trails.lock'))).toBe(true);
      expect(existsSync(join(dir, '.trails', 'topo.lock'))).toBe(false);
      expect(
        JSON.parse(readFileSync(join(dir, 'trails.lock'), 'utf8'))
      ).toMatchObject({
        topoGraphHash: compileResult.hash,
        version: 5,
      });

      const summaryAfterExport = expectOk(
        await topoTrail.implementation(moduleInput, { cwd: dir } as never)
      );
      expect(summaryAfterExport.lockExists).toBe(true);

      const verifyResult = expectOk(
        await validateTrail.implementation({ ...moduleInput, rootDir: dir }, {
          cwd: dir,
        } as never)
      );
      expect(verifyResult.stale).toBe(false);
      expect(countTopoSnapshots(dir)).toBe(snapshotCountAfterExport);

      writeAppFixture(dir, { includeAuthTrail: true });
      const currentSummary = expectOk(
        await topoTrail.implementation(moduleInput, { cwd: dir } as never)
      );
      expect(currentSummary.list.count).toBe(3);
      expect(currentSummary.list.entries.map((entry) => entry.id)).toContain(
        'auth.check'
      );

      const driftError = expectErr(
        await validateTrail.implementation({ ...moduleInput, rootDir: dir }, {
          cwd: dir,
        } as never)
      );
      expect(driftError.message).toContain('trails.lock is stale');
      expect(countTopoSnapshots(dir)).toBe(snapshotCountAfterExport);

      writeFileSync(
        join(dir, 'trails.lock'),
        `${JSON.stringify({ hash: '1'.repeat(64), version: 2 }, null, 2)}\n`
      );
      const verifyError = expectErr(
        await validateTrail.implementation({ ...moduleInput, rootDir: dir }, {
          cwd: dir,
        } as never)
      );
      expect(verifyError.message).toContain('Restore a verified copy from Git');
      expect(countTopoSnapshots(dir)).toBe(snapshotCountAfterExport);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('survey and guide read current topo state through the shared topo store', async () => {
    const dir = repoTempDir();

    try {
      writeAppFixture(dir);

      const surveyList = expectOk(
        await surveyTrail.implementation({ module: './src/app.ts' }, {
          cwd: dir,
        } as never)
      );
      expect(surveyList).toMatchObject({
        count: 2,
        mode: 'overview',
        resourceCount: 1,
      });

      const surveyBrief = expectOk(
        await surveyBriefTrail.implementation({ module: './src/app.ts' }, {
          cwd: dir,
        } as never)
      );
      expect(surveyBrief).toMatchObject({
        features: {
          examples: true,
          outputSchemas: true,
          resources: true,
        },
        name: 'fixture-app',
        trails: 2,
      });

      const surveyDetail = expectOk(
        await surveyTrail.implementation(
          { id: 'hello', module: './src/app.ts' },
          {
            cwd: dir,
          } as never
        )
      );
      expect(surveyDetail).toMatchObject({
        matches: [
          {
            detail: {
              id: 'hello',
              resources: ['db.main'],
            },
            kind: 'trail',
          },
        ],
        mode: 'lookup',
      });

      const guideList = expectOk(
        await guideTrail.implementation({ module: './src/app.ts' }, {
          cwd: dir,
        } as never)
      );
      expect(guideList).toEqual({
        entries: [
          {
            description: '(no description)',
            exampleCount: 0,
            id: 'goodbye',
            kind: 'trail',
          },
          {
            description: '(no description)',
            exampleCount: 1,
            id: 'hello',
            kind: 'trail',
          },
        ],
        mode: 'list',
      });

      const guideDetail = expectOk(
        await guideTrail.implementation(
          { module: './src/app.ts', trailId: 'hello' },
          {
            cwd: dir,
          } as never
        )
      );
      expect(guideDetail).toMatchObject({
        detail: {
          description: null,
          examples: [
            {
              input: {},
              name: 'Default greeting',
            },
          ],
          id: 'hello',
          kind: 'trail',
        },
        mode: 'detail',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('pinning, history, unpinning, and dev maintenance work against shared trails.db', async () => {
    const dir = repoTempDir();

    try {
      writeAppFixture(dir);

      const firstPin = expectOk(
        await runTrail(
          topoPinTrail,
          { ...moduleInput, name: 'before-auth' },
          { cwd: dir }
        )
      );
      expect(firstPin.snapshot.pinnedAs).toBe('before-auth');

      const firstCompile = expectOk(
        await runTrail(compileTrail, { ...moduleInput, rootDir: dir }, {
          cwd: dir,
        } as never)
      );
      const secondCompile = expectOk(
        await runTrail(compileTrail, { ...moduleInput, rootDir: dir }, {
          cwd: dir,
        } as never)
      );
      expect(firstCompile.hash).toBe(secondCompile.hash);
      expect(
        JSON.parse(readFileSync(join(dir, 'trails.lock'), 'utf8'))
      ).toMatchObject({
        topoGraphHash: secondCompile.hash,
        version: 5,
      });

      const derivedDb = openReadTrailsDb({ rootDir: dir });
      try {
        const pinnedRows = derivedDb
          .query<{ count: number }, [string]>(
            'SELECT COUNT(*) as count FROM topo_trails WHERE snapshot_id = ?'
          )
          .get(firstPin.snapshot.id);
        const exportedRows = derivedDb
          .query<{ count: number }, [string]>(
            'SELECT COUNT(*) as count FROM topo_trails WHERE snapshot_id = ?'
          )
          .get(firstCompile.snapshot.id);
        const derivedSaves = derivedDb
          .query<{ count: number }, []>(
            'SELECT COUNT(DISTINCT snapshot_id) as count FROM topo_trails'
          )
          .get();
        const cachedSchemas = derivedDb
          .query<{ count: number }, []>(
            'SELECT COUNT(*) as count FROM topo_schemas'
          )
          .get();

        expect(pinnedRows?.count).toBe(2);
        expect(exportedRows?.count).toBe(2);
        expect(derivedSaves?.count).toBe(3);
        expect(cachedSchemas?.count).toBeGreaterThanOrEqual(9);
      } finally {
        derivedDb.close();
      }

      const store = createDevStore({ rootDir: dir });
      try {
        store.write({
          attrs: {},
          endedAt: Date.now() - 1000,
          id: 'track-1',
          kind: 'trail',
          name: 'hello',
          rootId: 'track-1',
          startedAt: Date.now() - 10_000,
          status: 'ok',
          surface: 'cli',
          traceId: 'trace-1',
          trailId: 'hello',
        });
        store.write({
          attrs: {},
          endedAt: Date.now() - 500,
          id: 'track-2',
          kind: 'trail',
          name: 'goodbye',
          rootId: 'track-2',
          startedAt: Date.now() - 20_000,
          status: 'err',
          surface: 'cli',
          traceId: 'trace-2',
          trailId: 'goodbye',
        });
      } finally {
        store.close();
      }

      const history = expectOk(
        await topoHistoryTrail.implementation(
          topoHistoryTrail.input.parse({}),
          { cwd: dir } as never
        )
      );
      expect(history.pinnedCount).toBe(1);
      expect(history.snapshotCount).toBeGreaterThanOrEqual(3);
      expect(
        history.snapshots.some(
          (snapshot) => snapshot.id === firstPin.snapshot.id
        )
      ).toBe(true);
      expect(
        history.snapshots.some(
          (snapshot) => snapshot.id === secondCompile.snapshot.id
        )
      ).toBe(true);

      const stats = expectOk(
        await devStatsTrail.implementation(devStatsTrail.input.parse({}), {
          cwd: dir,
        } as never)
      );
      expect(stats.lock.path).toBe(join(dir, 'trails.lock'));
      expect(stats.lock.exists).toBe(true);
      expect(stats.topo.pinnedCount).toBe(1);
      expect(stats.tracing.recordCount).toBe(2);

      const cleanPreview = expectOk(
        await runTrail(
          devCleanTrail,
          { snapshots: 0, traceAgeMs: 0 },
          { cwd: dir, dryRun: true }
        )
      );
      expect(cleanPreview.dryRun).toBe(true);
      expect(cleanPreview.removed.topoSnapshots).toBeGreaterThanOrEqual(2);
      expect(cleanPreview.removed.traceRecords).toBe(2);

      const cleanResult = expectOk(
        await runTrail(
          devCleanTrail,
          { snapshots: 0, traceAgeMs: 0, yes: true },
          { cwd: dir }
        )
      );
      expect(cleanResult.removed.traceRecords).toBe(2);
      expect(cleanResult.remaining.pinnedCount).toBe(1);

      const unpinPreview = expectOk(
        await runTrail(
          topoUnpinTrail,
          { name: 'before-auth' },
          { cwd: dir, dryRun: true }
        )
      );
      expect(unpinPreview.dryRun).toBe(true);
      expect(unpinPreview.removed).toBe(true);

      const unpinResult = expectOk(
        await runTrail(
          topoUnpinTrail,
          { name: 'before-auth', yes: true },
          { cwd: dir }
        )
      );
      expect(unpinResult.removed).toBe(true);

      const resetPreview = expectOk(
        await runTrail(devResetTrail, {}, { cwd: dir, dryRun: true })
      );
      const dbPath = deriveTrailsDbPath({ rootDir: dir });
      expect(resetPreview.dryRun).toBe(true);
      expect(resetPreview.removedFiles).toContain(dbPath);

      const resetResult = expectOk(
        await runTrail(devResetTrail, { yes: true }, { cwd: dir })
      );
      expect(resetResult.removedFiles).toContain(dbPath);
      expect(existsSync(dbPath)).toBe(false);
      expect(
        readFileSync(join(dir, 'trails.lock'), 'utf8').length
      ).toBeGreaterThan(0);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('dev clean stays side-effect free when no local state exists', async () => {
    const dir = repoTempDir();

    try {
      mkdirSync(dir, { recursive: true });

      const preview = expectOk(
        await runTrail(devCleanTrail, {}, { cwd: dir, dryRun: true })
      );
      expect(preview.dryRun).toBe(true);
      expect(preview.removed.topoSnapshots).toBe(0);
      expect(preview.removed.traceRecords).toBe(0);
      expect(existsSync(deriveTrailsDbPath({ rootDir: dir }))).toBe(false);

      const applied = expectOk(
        await runTrail(devCleanTrail, { yes: true }, { cwd: dir })
      );
      expect(applied.dryRun).toBe(false);
      expect(applied.removed.topoSnapshots).toBe(0);
      expect(applied.removed.traceRecords).toBe(0);
      expect(existsSync(deriveTrailsDbPath({ rootDir: dir }))).toBe(false);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test.each([
    ['dev.clean', devCleanTrail, {}],
    ['dev.reset', devResetTrail, {}],
    ['topo.unpin', topoUnpinTrail, { name: 'before' }],
  ] as const)(
    '%s names both flags when given neither',
    async (_id, entry, input) => {
      const result = await executeTrail(entry, input, {
        ctx: {
          permit: { actors: [], id: 't', scopes: ['dev:write', 'topo:write'] },
        },
      });

      const error = expectErr(result);
      expect(error).toBeInstanceOf(ValidationError);
      expect(error.message).toContain('--yes');
      expect(error.message).toContain('--dry-run');
    }
  );
});
