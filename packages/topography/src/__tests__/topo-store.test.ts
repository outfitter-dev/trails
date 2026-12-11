import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import {
  AUTH_LOGIN_META_KEY,
  NotFoundError,
  entity,
  Result,
  ValidationError,
  resource,
  schedule,
  signal,
  surfaceOverlay,
  topo,
  trail,
  webhook,
  deriveTrailsDbPath,
  openWriteTrailsDb,
} from '@ontrails/core';
import type { Layer } from '@ontrails/core';

import { deriveTopoGraphDiff } from '../diff.js';
import { __topoStoreMigrationStats, createTopoStore } from '../topo-store.js';
import {
  LOCK_MANIFEST_SCHEMA_VERSION,
  TOPO_GRAPH_SCHEMA_VERSION,
  topoGraphSchema,
} from '../types.js';
import {
  TOPO_SCHEMA_VERSION,
  ensureTopoSnapshotSchema,
  pinTopoSnapshot,
  pruneUnpinnedSnapshots,
} from '../internal/topo-snapshots.js';
import {
  createTopoSnapshot,
  getStoredTopoExport,
  normalizeActivationEdgeRows,
  normalizeActivationSourceRows,
  normalizeFiresRows,
  normalizeOnRows,
} from '../internal/topo-store.js';

const noop = () => Result.ok({ ok: true });

/** Unwrap a Result in tests, throwing on Err. */
const unwrap = <T>(result: Result<T, Error>): T => {
  if (result.isErr()) {
    throw result.error;
  }
  return result.value;
};

const countRows = (
  db: ReturnType<typeof openWriteTrailsDb>,
  tableName: string,
  snapshotId?: string
): number => {
  const row =
    snapshotId === undefined
      ? db
          .query<{ count: number }, []>(
            `SELECT COUNT(*) as count FROM ${tableName}`
          )
          .get()
      : db
          .query<{ count: number }, [string]>(
            `SELECT COUNT(*) as count FROM ${tableName} WHERE snapshot_id = ?`
          )
          .get(snapshotId);
  return row?.count ?? 0;
};

const tableExists = (
  db: ReturnType<typeof openWriteTrailsDb>,
  tableName: string
): boolean => {
  const row = db
    .query<{ name: string }, [string]>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
    )
    .get(tableName);
  return row?.name === tableName;
};

const indexExists = (
  db: ReturnType<typeof openWriteTrailsDb>,
  indexName: string
): boolean => {
  const row = db
    .query<{ name: string }, [string]>(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?"
    )
    .get(indexName);
  return row?.name === indexName;
};

const tableColumns = (
  db: ReturnType<typeof openWriteTrailsDb>,
  tableName: string
): readonly string[] =>
  db
    .query<{ name: string }, []>(`PRAGMA table_info(${tableName})`)
    .all()
    .map((row) => row.name);

const exampleApp = () => {
  const entityDefinition = entity(
    'entity',
    {
      id: z.string(),
      name: z.string(),
    },
    { identity: 'id' }
  );

  const dbMain = resource('db.main', {
    create: () => Result.ok({ source: 'factory' }),
    description: 'Primary database',
    health: () => Result.ok({ ok: true }),
    mock: () => ({ source: 'mock' }),
  });

  const searchIndex = resource('search.index', {
    create: () => Result.ok({ source: 'factory' }),
    mock: () => ({ source: 'mock' }),
  });

  const entityAdded = signal('entity.added', {
    description: 'An entity was added',
    examples: [{ id: 'ada' }],
    from: ['entity.add'],
    payload: z.object({ id: z.string() }),
  });

  const entityAdd = trail('entity.add', {
    description: 'Add a new entity',
    entities: [entityDefinition],
    examples: [
      {
        expected: { id: 'ada', ok: true },
        expectedMatch: { ok: true },
        input: { name: 'Ada' },
        name: 'Add Ada',
        signals: [
          {
            payloadMatch: { id: 'ada' },
            signal: entityAdded,
          },
        ],
      },
      {
        error: 'ConflictError',
        input: { name: 'Existing' },
        name: 'Conflict on duplicate',
      },
    ],
    implementation: (input: { readonly name: string }) =>
      Result.ok({ id: input.name.toLowerCase(), ok: true }),
    input: z.object({ name: z.string() }),
    meta: {
      ['__proto__']: 'authored fact',
      owner: 'core',
      tags: ['write', 'entity'],
    },
    output: z.object({ id: z.string(), ok: z.boolean() }),
    resources: [dbMain, searchIndex],
  });

  const entityList = trail('entity.list', {
    composes: ['entity.add'],
    description: 'List entities',
    dryRun: true,
    entities: [entityDefinition],
    idempotent: true,
    implementation: () => Result.ok({ items: ['ada'] }),
    input: z.object({}),
    intent: 'read',
    output: z.object({ items: z.array(z.string()) }),
    permit: { scopes: ['entity:read'] },
    resources: [dbMain],
  });

  return topo('derivation-app', {
    dbMain,
    entityAdd,
    entityAdded,
    entityDefinition,
    entityList,
    searchIndex,
  });
};

const readTrailRows = (
  db: ReturnType<typeof openWriteTrailsDb>,
  snapshotId: string
) =>
  db
    .query<
      {
        description: string | null;
        example_count: number;
        has_output: number;
        id: string;
        idempotent: number;
        intent: string;
        meta: string | null;
      },
      [string]
    >(
      `SELECT id, intent, idempotent, has_output, example_count, description, meta
       FROM topo_trails
       WHERE snapshot_id = ?
       ORDER BY id ASC`
    )
    .all(snapshotId);

const readTrailSignalRows = (
  db: ReturnType<typeof openWriteTrailsDb>,
  snapshotId: string
) =>
  db
    .query<{ signal_id: string; trail_id: string }, [string]>(
      `SELECT trail_id, signal_id
       FROM topo_trail_signals
       WHERE snapshot_id = ?`
    )
    .all(snapshotId);

const readActivationSourceRows = (
  db: ReturnType<typeof openWriteTrailsDb>,
  snapshotId: string
) =>
  db
    .query<
      {
        source: string;
        source_id: string;
        source_key: string;
        source_kind: string;
      },
      [string]
    >(
      `SELECT source_key, source_id, source_kind, source
       FROM topo_activation_sources
       WHERE snapshot_id = ?
       ORDER BY source_key ASC`
    )
    .all(snapshotId);

const readActivationEdgeRows = (
  db: ReturnType<typeof openWriteTrailsDb>,
  snapshotId: string
) =>
  db
    .query<
      {
        edge: string;
        has_where: number;
        source_id: string;
        source_key: string;
        source_kind: string;
        trail_id: string;
      },
      [string]
    >(
      `SELECT source_key, source_id, source_kind, trail_id, has_where, edge
       FROM topo_activation_edges
       WHERE snapshot_id = ?
       ORDER BY source_key ASC, trail_id ASC`
    )
    .all(snapshotId);

const readSurfaceRows = (
  db: ReturnType<typeof openWriteTrailsDb>,
  snapshotId: string
) =>
  db
    .query<
      {
        derived_name: string;
        method: string | null;
        surface: string;
        trail_id: string;
      },
      [string]
    >(
      `SELECT trail_id, surface, derived_name, method
       FROM topo_surfaces
       WHERE snapshot_id = ?
       ORDER BY trail_id ASC, surface ASC`
    )
    .all(snapshotId);

const readExampleRows = (
  db: ReturnType<typeof openWriteTrailsDb>,
  snapshotId: string
) =>
  db
    .query<
      {
        error: string | null;
        expected: string | null;
        expected_match: string | null;
        input: string;
        name: string;
        ordinal: number;
        signals: string | null;
      },
      [string]
    >(
      `SELECT ordinal, name, input, expected, expected_match, error, signals
       FROM topo_examples
       WHERE snapshot_id = ?
       ORDER BY ordinal ASC`
    )
    .all(snapshotId);

const readDerivedTrailIds = (
  db: ReturnType<typeof openWriteTrailsDb>,
  snapshotId: string
) =>
  db
    .query<{ id: string }, [string]>(
      'SELECT id FROM topo_trails WHERE snapshot_id = ? ORDER BY id ASC'
    )
    .all(snapshotId)
    .map((row) => row.id);

const requireStoredExport = (
  db: ReturnType<typeof openWriteTrailsDb>,
  snapshotId: string
) => {
  const stored = getStoredTopoExport(db, snapshotId);
  if (stored === undefined) {
    throw new Error(`Expected stored topo export for snapshot "${snapshotId}"`);
  }
  return stored;
};

const hasEntitySurfaceEntry = (entry: unknown, id: string): boolean => {
  if (typeof entry !== 'object' || entry === null) {
    return false;
  }
  const candidate = entry as { id?: string; kind?: string };
  return candidate.id === id && candidate.kind === 'entity';
};

const expectDerivedRowCounts = (
  db: ReturnType<typeof openWriteTrailsDb>,
  snapshotId: string
): void => {
  expect(countRows(db, 'topo_trails', snapshotId)).toBe(2);
  expect(countRows(db, 'topo_composings', snapshotId)).toBe(1);
  expect(countRows(db, 'topo_trail_resources', snapshotId)).toBe(3);
  expect(countRows(db, 'topo_resources', snapshotId)).toBe(2);
  expect(countRows(db, 'topo_signals', snapshotId)).toBe(1);
  expect(countRows(db, 'topo_trail_signals', snapshotId)).toBe(1);
  expect(countRows(db, 'topo_surfaces', snapshotId)).toBe(2);
  expect(countRows(db, 'topo_examples', snapshotId)).toBe(2);
  expect(countRows(db, 'topo_schemas', snapshotId)).toBe(5);
  expect(countRows(db, 'topo_activation_sources', snapshotId)).toBe(0);
  expect(countRows(db, 'topo_activation_edges', snapshotId)).toBe(0);
  expect(countRows(db, 'topo_exports')).toBeGreaterThanOrEqual(1);
};

const expectDerivedFixtureRows = (
  db: ReturnType<typeof openWriteTrailsDb>,
  snapshotId: string
): void => {
  expect(readTrailRows(db, snapshotId)).toEqual([
    {
      description: 'Add a new entity',
      example_count: 2,
      has_output: 1,
      id: 'entity.add',
      idempotent: 0,
      intent: 'write',
      meta: JSON.stringify({
        ['__proto__']: 'authored fact',
        owner: 'core',
        tags: ['write', 'entity'],
      }),
    },
    {
      description: 'List entities',
      example_count: 0,
      has_output: 1,
      id: 'entity.list',
      idempotent: 1,
      intent: 'read',
      meta: null,
    },
  ]);
  expect(readTrailSignalRows(db, snapshotId)).toEqual([
    { signal_id: 'entity.added', trail_id: 'entity.add' },
  ]);
  expect(readSurfaceRows(db, snapshotId)).toEqual([
    {
      derived_name: 'entity add',
      method: null,
      surface: 'cli',
      trail_id: 'entity.add',
    },
    {
      derived_name: 'entity list',
      method: null,
      surface: 'cli',
      trail_id: 'entity.list',
    },
  ]);
  expect(readExampleRows(db, snapshotId)).toEqual([
    {
      error: null,
      expected: JSON.stringify({ id: 'ada', ok: true }),
      expected_match: JSON.stringify({ ok: true }),
      input: JSON.stringify({ name: 'Ada' }),
      name: 'Add Ada',
      ordinal: 0,
      signals: JSON.stringify([
        {
          payloadMatch: { id: 'ada' },
          signalId: 'entity.added',
        },
      ]),
    },
    {
      error: 'ConflictError',
      expected: null,
      expected_match: null,
      input: JSON.stringify({ name: 'Existing' }),
      name: 'Conflict on duplicate',
      ordinal: 1,
      signals: null,
    },
  ]);
};

const simpleDerivedRowsApp = (withList: boolean) =>
  topo('derivation-app', {
    entityAdd: trail('entity.add', {
      implementation: noop,
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
    }),
    ...(withList
      ? {
          entityList: trail('entity.list', {
            implementation: () => Result.ok({ items: ['one'] }),
            input: z.object({}),
            intent: 'read',
            output: z.object({ items: z.array(z.string()) }),
          }),
        }
      : {}),
  });

const expectDisposableSaveCascaded = (
  db: ReturnType<typeof openWriteTrailsDb>,
  disposableId: string
): void => {
  expect(countRows(db, 'topo_trails', disposableId)).toBe(0);
  expect(countRows(db, 'topo_composings', disposableId)).toBe(0);
  expect(countRows(db, 'topo_examples', disposableId)).toBe(0);
  expect(countRows(db, 'topo_schemas', disposableId)).toBe(0);
  expect(countRows(db, 'topo_trail_fires', disposableId)).toBe(0);
  expect(countRows(db, 'topo_trail_on', disposableId)).toBe(0);
  expect(countRows(db, 'topo_activation_sources', disposableId)).toBe(0);
  expect(countRows(db, 'topo_activation_edges', disposableId)).toBe(0);
};

const expectSignalEdgeCounts = (
  db: ReturnType<typeof openWriteTrailsDb>,
  snapshotId: string,
  count: number
): void => {
  expect(countRows(db, 'topo_trail_fires', snapshotId)).toBe(count);
  expect(countRows(db, 'topo_trail_on', snapshotId)).toBe(count);
};

const buildSignalPruneApp = () => {
  const created = signal('entity.created', {
    from: ['entity.create'],
    payload: z.object({ id: z.string() }),
  });
  const createTrail = trail('entity.create', {
    fires: ['entity.created'],
    implementation: () => Result.ok({ id: 'x' }),
    input: z.object({}),
    output: z.object({ id: z.string() }),
  });
  const indexTrail = trail('entity.index', {
    implementation: () => Result.ok({ ok: true }),
    input: z.object({}),
    on: ['entity.created'],
    output: z.object({ ok: z.boolean() }),
  });
  return topo('prune-signal-app', {
    createTrail,
    created,
    indexTrail,
  });
};

const captureReadError = (run: () => unknown): unknown => {
  try {
    run();
    return undefined;
  } catch (error) {
    return error;
  }
};

const withWriteDb = (
  rootDir: string,
  run: (db: ReturnType<typeof openWriteTrailsDb>) => void
): void => {
  const db = openWriteTrailsDb({ rootDir });
  try {
    run(db);
  } finally {
    db.close();
  }
};

const seedCurrentSchemaStore = (rootDir: string): void => {
  const db = openWriteTrailsDb({ rootDir });
  try {
    ensureTopoSnapshotSchema(db);
  } finally {
    db.close();
  }
};

const assertNoWriteEscalationOnReads = (rootDir: string): void => {
  const baselineEscalations = __topoStoreMigrationStats.writeEscalations;
  const baselinePeeks = __topoStoreMigrationStats.peekCalls;

  // First read: peek must happen, no write-mode escalation.
  const caught = captureReadError(() =>
    createTopoStore({ rootDir }).snapshots.latest()
  );
  expect(caught).toBeInstanceOf(NotFoundError);
  expect(__topoStoreMigrationStats.peekCalls).toBe(baselinePeeks + 1);
  expect(__topoStoreMigrationStats.writeEscalations).toBe(baselineEscalations);

  // Second read is served entirely from the memoized identity.
  captureReadError(() => createTopoStore({ rootDir }).snapshots.latest());
  expect(__topoStoreMigrationStats.peekCalls).toBe(baselinePeeks + 1);
  expect(__topoStoreMigrationStats.writeEscalations).toBe(baselineEscalations);
};

const seedHistoryOnlyTopoSchema = (
  db: ReturnType<typeof openWriteTrailsDb>
): void => {
  db.run(
    `INSERT INTO meta_schema_versions (subsystem, version, updated_at)
     VALUES ('topo', 1, ?)`,
    ['2026-04-03T11:00:00.000Z']
  );
  db.run(`CREATE TABLE IF NOT EXISTS topo_saves (
    id TEXT PRIMARY KEY,
    git_sha TEXT,
    git_dirty INTEGER NOT NULL DEFAULT 0,
    trail_count INTEGER NOT NULL DEFAULT 0,
    signal_count INTEGER NOT NULL DEFAULT 0,
    resource_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS topo_pins (
    name TEXT PRIMARY KEY,
    save_id TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  )`);
  db.run(
    `INSERT INTO topo_saves (
      id, git_sha, git_dirty, trail_count, signal_count, resource_count, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ['seed-save', 'seed123', 0, 1, 0, 0, '2026-04-03T11:00:00.000Z']
  );
  db.run('INSERT INTO topo_pins (name, save_id, created_at) VALUES (?, ?, ?)', [
    'seed-pin',
    'seed-save',
    '2026-04-03T11:01:00.000Z',
  ]);
};

/**
 * Seed a pre-v7 derivation store that still uses the `topo_trailheads`
 * table and the `save_id` foreign-key column. The fresh migration should
 * ignore this legacy state and create the snapshot-first schema alongside it.
 */
const seedLegacyDerivedStore = (
  db: ReturnType<typeof openWriteTrailsDb>
): void => {
  db.run(
    `INSERT INTO meta_schema_versions (subsystem, version, updated_at)
     VALUES ('topo', 6, ?)`,
    ['2026-04-03T11:00:00.000Z']
  );
  db.run(`CREATE TABLE IF NOT EXISTS topo_trailheads (
    trail_id TEXT NOT NULL,
    trailhead TEXT NOT NULL,
    derived_name TEXT NOT NULL,
    method TEXT,
    save_id TEXT NOT NULL,
    PRIMARY KEY (trail_id, trailhead, save_id)
  )`);
  db.run(
    `INSERT INTO topo_trailheads (trail_id, trailhead, derived_name, save_id)
     VALUES (?, ?, ?, ?)`,
    ['entity.add', 'cli', 'entity add', 'legacy-save']
  );
};

const replaceStoreWithHistoryOnlyStore = async (
  rootDir: string
): Promise<void> => {
  // Ensure mtime/size differs so the cached identity is invalidated even on
  // filesystems with coarse mtime granularity.
  const dbPath = deriveTrailsDbPath({ rootDir });
  rmSync(dbPath, { force: true });
  rmSync(`${dbPath}-shm`, { force: true });
  rmSync(`${dbPath}-wal`, { force: true });
  await Bun.sleep(10);
  const db = openWriteTrailsDb({ rootDir });
  try {
    seedHistoryOnlyTopoSchema(db);
  } finally {
    db.close();
  }
};

describe('topo store derivation', () => {
  let tmpRoot: string | undefined;
  let testStateHome: string | undefined;
  let originalTrailsStateHome: string | undefined;

  beforeEach(() => {
    originalTrailsStateHome = process.env.TRAILS_STATE_HOME;
    testStateHome = mkdtempSync(join(tmpdir(), 'topo-store-state-'));
    process.env.TRAILS_STATE_HOME = testStateHome;
  });

  afterEach(() => {
    if (originalTrailsStateHome === undefined) {
      delete process.env.TRAILS_STATE_HOME;
    } else {
      process.env.TRAILS_STATE_HOME = originalTrailsStateHome;
    }
    if (tmpRoot) {
      rmSync(tmpRoot, { force: true, recursive: true });
      tmpRoot = undefined;
    }
    if (testStateHome) {
      rmSync(testStateHome, { force: true, recursive: true });
      testStateHome = undefined;
    }
  });

  const makeRoot = (): string => {
    tmpRoot = mkdtempSync(join(tmpdir(), 'topo-store-'));
    return tmpRoot;
  };

  const withDerivedDb = (
    run: (db: ReturnType<typeof openWriteTrailsDb>) => void
  ): void => {
    const db = openWriteTrailsDb({ rootDir: makeRoot() });
    try {
      run(db);
    } finally {
      db.close();
    }
  };

  test('derives a snapshot-scoped relational topo from the established app graph', () => {
    withDerivedDb((db) => {
      const snapshot = unwrap(
        createTopoSnapshot(db, exampleApp(), {
          createdAt: '2026-04-03T12:00:00.000Z',
          gitDirty: false,
          gitSha: 'abc123',
        })
      );
      expectDerivedRowCounts(db, snapshot.id);
      expectDerivedFixtureRows(db, snapshot.id);

      const stored = requireStoredExport(db, snapshot.id);
      const topoGraph = JSON.parse(stored.topoGraphJson);
      const { entries } = topoGraph as { entries?: unknown[] };
      expect(topoGraph).toMatchObject({
        entries: expect.any(Array),
        generatedAt: '2026-04-03T12:00:00.000Z',
        topoGraphSchemaVersion: TOPO_GRAPH_SCHEMA_VERSION,
      });
      expect(Array.isArray(entries)).toBe(true);
      expect(
        entries?.some((entry) => hasEntitySurfaceEntry(entry, 'entity'))
      ).toBe(true);
      const trailEntry = entries?.find(
        (entry) =>
          typeof entry === 'object' &&
          entry !== null &&
          (entry as { id?: unknown }).id === 'entity.add'
      ) as { examples?: unknown; meta?: unknown } | undefined;
      expect(trailEntry?.meta).toEqual({
        ['__proto__']: 'authored fact',
        owner: 'core',
        tags: ['write', 'entity'],
      });
      expect(trailEntry?.examples).toEqual([
        {
          expected: { id: 'ada', ok: true },
          expectedMatch: { ok: true },
          input: { name: 'Ada' },
          kind: 'success',
          name: 'Add Ada',
          provenance: { source: 'trail.examples' },
          signals: [
            {
              payloadMatch: { id: 'ada' },
              signalId: 'entity.added',
            },
          ],
        },
        {
          error: 'ConflictError',
          input: { name: 'Existing' },
          kind: 'error',
          name: 'Conflict on duplicate',
          provenance: { source: 'trail.examples' },
        },
      ]);
      const listEntry = entries?.find(
        (entry) =>
          typeof entry === 'object' &&
          entry !== null &&
          (entry as { id?: unknown }).id === 'entity.list'
      ) as { dryRunCapable?: unknown; permit?: unknown } | undefined;
      expect(listEntry?.dryRunCapable).toBe(true);
      expect(listEntry?.permit).toEqual({ scopes: ['entity:read'] });

      const lock = JSON.parse(stored.lockManifestJson);
      expect(lock).toMatchObject({
        artifacts: [
          { path: 'topo.lock', role: 'topo', sha256: stored.topoGraphHash },
        ],
        scope: { app: 'derivation-app' },
        summary: { entities: 1, resources: 2, signals: 1, trails: 2 },
        version: LOCK_MANIFEST_SCHEMA_VERSION,
      });
    });
  });

  test('stored graph retains allowed surfaces separately from historical hints', () => {
    const app = topo('local-app', {
      login: trail('account.login', {
        allowedSurfaces: ['cli'],
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
        output: z.object({ ok: z.boolean() }),
        surfaces: ['http'],
      }),
      remote: trail('account.status', {
        allowedSurfaces: ['http'],
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
        output: z.object({ ok: z.boolean() }),
      }),
    });
    withDerivedDb((db) => {
      const snapshot = unwrap(
        createTopoSnapshot(db, app, {
          createdAt: '2026-04-03T12:00:00.000Z',
          gitDirty: false,
          gitSha: 'abc123',
        })
      );
      const stored = JSON.parse(
        requireStoredExport(db, snapshot.id).topoGraphJson
      );
      expect(stored.entries).toContainEqual(
        expect.objectContaining({
          allowedSurfaces: ['cli'],
          id: 'account.login',
          surfaces: ['http'],
        })
      );
      expect(stored.library.exports).toEqual([]);
      expect(
        stored.entries.find(
          (entry: { id: string }) => entry.id === 'account.status'
        )?.cli
      ).toBeUndefined();
    });
  });

  test('stored TopoGraph includes trail signal and layer contract fields', () => {
    withDerivedDb((db) => {
      const topoPolicy: Layer = {
        input: z.object({ tenant: z.string() }),
        name: 'topo.policy',
        wrap: (_trail, impl) => impl,
      };
      const trailAudit: Layer = {
        input: z.object({ requestId: z.string() }),
        name: 'trail.audit',
        wrap: (_trail, impl) => impl,
      };
      const created = signal('entity.created', {
        payload: z.object({ id: z.string() }),
      });
      const updated = signal('entity.updated', {
        payload: z.object({ id: z.string() }),
      });
      const process = trail('entity.process', {
        fields: { id: { hint: 'Entity id to process' } },
        fires: [created],
        implementation: () => Result.ok({ ok: true }),
        input: z.object({ id: z.string() }),
        layers: [trailAudit],
        on: [updated],
        output: z.object({ ok: z.boolean() }),
      });

      const snapshot = unwrap(
        createTopoSnapshot(
          db,
          topo(
            'contract-export-app',
            {
              created,
              process,
              updated,
            },
            { layers: [topoPolicy] }
          ),
          { createdAt: '2026-04-03T12:00:00.000Z' }
        )
      );

      const stored = requireStoredExport(db, snapshot.id);
      const topoGraph = JSON.parse(stored.topoGraphJson) as {
        entries: readonly unknown[];
      };
      const entry = topoGraph.entries.find(
        (candidate) =>
          typeof candidate === 'object' &&
          candidate !== null &&
          (candidate as { id?: unknown }).id === 'entity.process'
      ) as
        | {
            fieldOverrides?: unknown;
            fires?: unknown;
            layers?: readonly {
              readonly input?: { readonly properties?: unknown };
              readonly name?: unknown;
              readonly scope?: unknown;
            }[];
            on?: unknown;
          }
        | undefined;

      expect(entry?.fires).toEqual(['entity.created']);
      expect(entry?.on).toEqual(['entity.updated']);
      expect(entry?.layers).toEqual([
        {
          input: expect.objectContaining({
            properties: { tenant: { type: 'string' } },
            type: 'object',
          }),
          name: 'topo.policy',
          scope: 'topo',
        },
        {
          input: expect.objectContaining({
            properties: { requestId: { type: 'string' } },
            type: 'object',
          }),
          name: 'trail.audit',
          scope: 'trail',
        },
      ]);
      expect(entry?.fieldOverrides).toEqual([
        {
          field: 'id',
          overrides: ['hint'],
          provenance: { source: 'trail.fields' },
        },
      ]);

      expect(JSON.parse(stored.lockManifestJson)).toMatchObject({
        artifacts: [
          { path: 'topo.lock', role: 'topo', sha256: stored.topoGraphHash },
        ],
        scope: { app: 'contract-export-app' },
        summary: { entities: 0, resources: 0, signals: 2, trails: 1 },
        version: LOCK_MANIFEST_SCHEMA_VERSION,
      });
    });
  });

  test('stored TopoGraph includes surface-owned CLI alias route facts', () => {
    withDerivedDb((db) => {
      const search = trail('wayfind.search', {
        cli: {
          aliases: ['find'],
        },
        implementation: noop,
        input: z.object({ query: z.string() }),
        output: z.object({ ok: z.boolean() }),
      });

      const snapshot = unwrap(
        createTopoSnapshot(db, topo('contract-export-app', { search }), {
          createdAt: '2026-04-03T12:00:00.000Z',
          overlays: [
            surfaceOverlay({ cli: { 'wf.search': 'wayfind.search' } }),
          ],
        })
      );

      const stored = requireStoredExport(db, snapshot.id);
      const topoGraph = JSON.parse(stored.topoGraphJson) as {
        entries: readonly unknown[];
      };
      const entry = topoGraph.entries.find(
        (candidate) =>
          typeof candidate === 'object' &&
          candidate !== null &&
          (candidate as { id?: unknown }).id === 'wayfind.search'
      ) as
        | {
            cli?: {
              readonly routes?: readonly {
                readonly path?: readonly string[];
                readonly source?: string;
              }[];
            };
          }
        | undefined;

      expect(entry?.cli?.routes).toEqual([
        expect.objectContaining({
          path: ['wayfind', 'search'],
          source: 'derived',
        }),
        expect.objectContaining({
          path: ['wayfind', 'find'],
          source: 'trail',
        }),
        expect.objectContaining({
          path: ['wf', 'search'],
          source: 'surface',
        }),
      ]);
    });
  });

  test('persists declared resource-to-resource dependencies in stored snapshots and lock diffs', () => {
    withDerivedDb((db) => {
      const identityStore = resource('identity.store', {
        create: () => Result.ok({ kind: 'identity' }),
      });
      const cacheStore = resource('cache.store', {
        create: () => Result.ok({ kind: 'cache' }),
      });
      const inboxWithoutDep = resource('inbox.store', {
        create: () => Result.ok({ kind: 'inbox' }),
      });
      const inboxWithDeps = resource('inbox.store', {
        create: ({ resources }) => Result.ok({ resources }),
        resources: { cache: cacheStore, identity: identityStore },
      });

      const beforeSnap = unwrap(
        createTopoSnapshot(
          db,
          topo('resource-dep-lock-app', {
            cacheStore,
            identityStore,
            inboxWithoutDep,
          })
        )
      );
      const afterSnap = unwrap(
        createTopoSnapshot(
          db,
          topo('resource-dep-lock-app', {
            cacheStore,
            identityStore,
            inboxWithDeps,
          })
        )
      );

      const beforeGraph = topoGraphSchema.parse(
        JSON.parse(requireStoredExport(db, beforeSnap.id).topoGraphJson)
      );
      const afterGraph = topoGraphSchema.parse(
        JSON.parse(requireStoredExport(db, afterSnap.id).topoGraphJson)
      );

      const beforeInbox = beforeGraph.entries.find(
        (candidate) =>
          candidate.kind === 'resource' && candidate.id === 'inbox.store'
      );
      const afterInbox = afterGraph.entries.find(
        (candidate) =>
          candidate.kind === 'resource' && candidate.id === 'inbox.store'
      );

      expect(beforeInbox?.resources).toBeUndefined();
      expect(afterInbox?.resources).toEqual(['cache.store', 'identity.store']);

      const diff = deriveTopoGraphDiff(beforeGraph, afterGraph);
      expect(diff.warnings).toContainEqual(
        expect.objectContaining({
          change: 'modified',
          details: ['Resources changed: added "cache.store", "identity.store"'],
          id: 'inbox.store',
          kind: 'resource',
          severity: 'warning',
        })
      );
    });
  });

  test('persists default auth shortcuts in snapshots and omits them when surfaceOverlay opts out', () => {
    withDerivedDb((db) => {
      const login = trail('auth.login', {
        allowedSurfaces: ['cli'],
        implementation: noop,
        input: z.object({}),
        meta: { [AUTH_LOGIN_META_KEY]: { clientId: 'native' } },
        output: z.object({ ok: z.boolean() }),
      });
      const app = topo('auth-shortcut-store-app', { login });

      const withDefault = unwrap(createTopoSnapshot(db, app));
      const defaultGraph = JSON.parse(
        requireStoredExport(db, withDefault.id).topoGraphJson
      ) as {
        entries: readonly {
          id: string;
          cli?: { routes?: readonly unknown[] };
        }[];
      };
      expect(
        defaultGraph.entries.find((e) => e.id === 'auth.login')?.cli?.routes
      ).toEqual([
        {
          kind: 'canonical',
          path: ['auth', 'login'],
          source: 'derived',
          target: 'auth.login',
        },
        {
          kind: 'alias',
          path: ['login'],
          source: 'derived',
          target: 'auth.login',
        },
      ]);

      const optedOut = unwrap(
        createTopoSnapshot(db, app, {
          overlays: [surfaceOverlay({ cliShortcuts: false })],
        })
      );
      const optedOutGraph = JSON.parse(
        requireStoredExport(db, optedOut.id).topoGraphJson
      ) as {
        entries: readonly {
          id: string;
          cli?: { routes?: readonly unknown[] };
        }[];
      };
      expect(
        optedOutGraph.entries.find((e) => e.id === 'auth.login')?.cli?.routes
      ).toEqual([
        {
          kind: 'canonical',
          path: ['auth', 'login'],
          source: 'derived',
          target: 'auth.login',
        },
      ]);
    });
  });

  test('regenerates schema JSON per snapshot instead of serving stale zod-hash cache hits', () => {
    // Regression for TRL-1191: `.describe()` edits and field reorders do not
    // change the zod definition hash, so a warm store used to serve the
    // pre-edit JSON Schema bytes into freshly compiled lock graphs.
    withDerivedDb((db) => {
      const buildApp = (edited: boolean) =>
        topo('schema-freshness-app', {
          read: trail('note.read', {
            implementation: noop,
            input: edited
              ? z.object({
                  count: z.number(),
                  title: z.string().describe('The note title'),
                })
              : z.object({ count: z.number(), title: z.string() }),
            intent: 'read',
            output: z.object({ ok: z.boolean() }),
          }),
        });

      unwrap(
        createTopoSnapshot(db, buildApp(false), {
          createdAt: '2026-04-03T12:00:00.000Z',
        })
      );
      const second = unwrap(
        createTopoSnapshot(db, buildApp(true), {
          createdAt: '2026-04-03T12:05:00.000Z',
        })
      );

      const stored = requireStoredExport(db, second.id);
      expect(stored.topoGraphJson).toContain('The note title');
    });
  });

  test('reordering schema fields is reflected in the stored export from a warm store', () => {
    withDerivedDb((db) => {
      // Shapes are built from entry lists so key order survives lint
      // autofixes that alphabetize inline object literals — the order IS
      // the fixture here.
      const shapeFromEntries = (names: readonly string[]) =>
        z.object(
          Object.fromEntries(
            names.map((name) => [
              name,
              name === 'count' ? z.number() : z.string(),
            ])
          )
        );
      const buildApp = (reordered: boolean) =>
        topo('schema-reorder-app', {
          read: trail('note.read', {
            implementation: noop,
            input: reordered
              ? shapeFromEntries(['title', 'count'])
              : shapeFromEntries(['count', 'title']),
            intent: 'read',
            output: z.object({ ok: z.boolean() }),
          }),
        });

      unwrap(
        createTopoSnapshot(db, buildApp(false), {
          createdAt: '2026-04-03T12:00:00.000Z',
        })
      );
      const second = unwrap(
        createTopoSnapshot(db, buildApp(true), {
          createdAt: '2026-04-03T12:05:00.000Z',
        })
      );

      const stored = requireStoredExport(db, second.id);
      const topoGraph = JSON.parse(stored.topoGraphJson) as {
        entries: readonly { id?: string; input?: { required?: string[] } }[];
      };
      const entry = topoGraph.entries.find(
        (candidate) => candidate.id === 'note.read'
      );
      expect(entry?.input?.required).toEqual(['title', 'count']);
    });
  });

  test('stored TopoGraph rejects surface overlay cli bindings that resolve to no trails', () => {
    withDerivedDb((db) => {
      const search = trail('wayfind.search', {
        implementation: noop,
        input: z.object({ query: z.string() }),
        output: z.object({ ok: z.boolean() }),
      });

      const snapshot = createTopoSnapshot(
        db,
        topo('contract-export-app', { search }),
        {
          createdAt: '2026-04-03T12:00:00.000Z',
          overlays: [surfaceOverlay({ cli: { 'wf.search': 'wayfind.serch' } })],
        }
      );

      expect(snapshot.isErr()).toBe(true);
      if (snapshot.isErr()) {
        expect(snapshot.error).toBeInstanceOf(ValidationError);
        expect(snapshot.error.message).toContain(
          'cli binding "wf.search" resolves to no trails'
        );
      }
    });
  });

  test('keeps derived rows isolated across successive snapshots', () => {
    withDerivedDb((db) => {
      const firstSnapshot = unwrap(
        createTopoSnapshot(db, simpleDerivedRowsApp(false), {
          createdAt: '2026-04-03T12:00:00.000Z',
        })
      );
      const secondSnapshot = unwrap(
        createTopoSnapshot(db, simpleDerivedRowsApp(true), {
          createdAt: '2026-04-03T12:05:00.000Z',
        })
      );

      expect(firstSnapshot.id).not.toBe(secondSnapshot.id);
      expect(countRows(db, 'topo_trails', firstSnapshot.id)).toBe(1);
      expect(countRows(db, 'topo_trails', secondSnapshot.id)).toBe(2);
      expect(readDerivedTrailIds(db, firstSnapshot.id)).toEqual(['entity.add']);
      expect(readDerivedTrailIds(db, secondSnapshot.id)).toEqual([
        'entity.add',
        'entity.list',
      ]);
      expect(requireStoredExport(db, firstSnapshot.id).topoGraphHash).not.toBe(
        requireStoredExport(db, secondSnapshot.id).topoGraphHash
      );
    });
  });

  test("pruning an unpinned snapshot removes only that snapshot's derived rows", () => {
    withDerivedDb((db) => {
      const pinned = unwrap(
        createTopoSnapshot(db, buildSignalPruneApp(), {
          createdAt: '2026-04-03T12:00:00.000Z',
        })
      );
      pinTopoSnapshot(db, { id: pinned.id, name: 'before-auth' });

      const disposable = unwrap(
        createTopoSnapshot(db, buildSignalPruneApp(), {
          createdAt: '2026-04-03T12:05:00.000Z',
        })
      );

      // Pre-prune: both snapshots have fires/on rows so the cascade is non-vacuous.
      expectSignalEdgeCounts(db, pinned.id, 1);
      expectSignalEdgeCounts(db, disposable.id, 1);

      expect(pruneUnpinnedSnapshots(db, { keep: 0 })).toBe(1);

      // Pinned snapshot retains its derived rows, including fires/on edges.
      expect(countRows(db, 'topo_trails', pinned.id)).toBe(2);
      expectSignalEdgeCounts(db, pinned.id, 1);

      expectDisposableSaveCascaded(db, disposable.id);
    });
  });

  test('persists fires and on edges for signal-declaring trails', () => {
    withDerivedDb((db) => {
      const created = signal('entity.created', {
        from: ['entity.create'],
        meta: { owner: 'entity' },
        payload: z.object({ id: z.string() }),
      });
      const updated = signal('entity.updated', {
        from: ['entity.create'],
        payload: z.object({ id: z.string() }),
      });
      const dailyAudit = schedule('schedule.entity.audit', {
        cron: '0 2 * * *',
        input: { id: 'daily' },
        meta: { owner: 'entity' },
        timezone: 'UTC',
      });

      const createTrail = trail('entity.create', {
        fires: ['entity.created', 'entity.updated'],
        implementation: () => Result.ok({ id: 'x' }),
        input: z.object({}),
        output: z.object({ id: z.string() }),
      });
      const indexTrail = trail('entity.index', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
        on: [
          {
            source: created,
            where: (payload) => payload.id.startsWith('idx_'),
          },
        ],
        output: z.object({ ok: z.boolean() }),
      });
      const auditTrail = trail('entity.audit', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
        on: ['entity.created', 'entity.updated'],
        output: z.object({ ok: z.boolean() }),
      });
      const scheduledAuditTrail = trail('entity.scheduled-audit', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({ id: z.string() }),
        on: [dailyAudit],
        output: z.object({ ok: z.boolean() }),
      });

      const snapshot = unwrap(
        createTopoSnapshot(
          db,
          topo('signal-edges-app', {
            auditTrail,
            createTrail,
            created,
            indexTrail,
            scheduledAuditTrail,
            updated,
          })
        )
      );

      const fires = db
        .query<{ signal_id: string; trail_id: string }, [string]>(
          `SELECT trail_id, signal_id
           FROM topo_trail_fires
           WHERE snapshot_id = ?
           ORDER BY trail_id ASC, signal_id ASC`
        )
        .all(snapshot.id);
      expect(fires).toEqual([
        { signal_id: 'entity.created', trail_id: 'entity.create' },
        { signal_id: 'entity.updated', trail_id: 'entity.create' },
      ]);

      const on = db
        .query<{ signal_id: string; trail_id: string }, [string]>(
          `SELECT trail_id, signal_id
           FROM topo_trail_on
           WHERE snapshot_id = ?
           ORDER BY trail_id ASC, signal_id ASC`
        )
        .all(snapshot.id);
      expect(on).toEqual([
        { signal_id: 'entity.created', trail_id: 'entity.audit' },
        { signal_id: 'entity.updated', trail_id: 'entity.audit' },
        { signal_id: 'entity.created', trail_id: 'entity.index' },
      ]);

      expect(readActivationSourceRows(db, snapshot.id)).toEqual([
        {
          source: JSON.stringify({
            cron: '0 2 * * *',
            id: 'schedule.entity.audit',
            input: { id: 'daily' },
            key: 'schedule:schedule.entity.audit',
            kind: 'schedule',
            meta: { owner: 'entity' },
            timezone: 'UTC',
          }),
          source_id: 'schedule.entity.audit',
          source_key: 'schedule:schedule.entity.audit',
          source_kind: 'schedule',
        },
        {
          source: JSON.stringify({
            id: 'entity.created',
            key: 'signal:entity.created',
            kind: 'signal',
          }),
          source_id: 'entity.created',
          source_key: 'signal:entity.created',
          source_kind: 'signal',
        },
        {
          source: JSON.stringify({
            id: 'entity.updated',
            key: 'signal:entity.updated',
            kind: 'signal',
          }),
          source_id: 'entity.updated',
          source_key: 'signal:entity.updated',
          source_kind: 'signal',
        },
      ]);
      expect(readActivationEdgeRows(db, snapshot.id)).toEqual([
        {
          edge: JSON.stringify({
            hasWhere: false,
            sourceId: 'schedule.entity.audit',
            sourceKey: 'schedule:schedule.entity.audit',
            sourceKind: 'schedule',
            trailId: 'entity.scheduled-audit',
          }),
          has_where: 0,
          source_id: 'schedule.entity.audit',
          source_key: 'schedule:schedule.entity.audit',
          source_kind: 'schedule',
          trail_id: 'entity.scheduled-audit',
        },
        {
          edge: JSON.stringify({
            hasWhere: false,
            sourceId: 'entity.created',
            sourceKey: 'signal:entity.created',
            sourceKind: 'signal',
            trailId: 'entity.audit',
          }),
          has_where: 0,
          source_id: 'entity.created',
          source_key: 'signal:entity.created',
          source_kind: 'signal',
          trail_id: 'entity.audit',
        },
        {
          edge: JSON.stringify({
            hasWhere: true,
            sourceId: 'entity.created',
            sourceKey: 'signal:entity.created',
            sourceKind: 'signal',
            trailId: 'entity.index',
            where: { predicate: true },
          }),
          has_where: 1,
          source_id: 'entity.created',
          source_key: 'signal:entity.created',
          source_kind: 'signal',
          trail_id: 'entity.index',
        },
        {
          edge: JSON.stringify({
            hasWhere: false,
            sourceId: 'entity.updated',
            sourceKey: 'signal:entity.updated',
            sourceKind: 'signal',
            trailId: 'entity.audit',
          }),
          has_where: 0,
          source_id: 'entity.updated',
          source_key: 'signal:entity.updated',
          source_kind: 'signal',
          trail_id: 'entity.audit',
        },
      ]);

      const topoGraph = JSON.parse(
        requireStoredExport(db, snapshot.id).topoGraphJson
      ) as {
        activationGraph: {
          edges: readonly Record<string, unknown>[];
          sourceKeys: readonly string[];
        };
        activationSources: Record<string, Record<string, unknown>>;
        entries: readonly Record<string, unknown>[];
      };
      const createdLockEntry = topoGraph.entries.find(
        (entry) => entry.id === 'entity.created'
      );
      const indexLockEntry = topoGraph.entries.find(
        (entry) => entry.id === 'entity.index'
      );
      expect(createdLockEntry).toMatchObject({
        consumers: ['entity.audit', 'entity.index'],
        diagnostics: expect.objectContaining({
          codes: expect.arrayContaining(['signal.invalid']),
          strictMode: true,
        }),
        from: ['entity.create'],
        governance: {
          consumers: 'trail.on',
          payload: 'signal.payload',
          producers: 'trail.fires',
        },
        meta: { owner: 'entity' },
        producers: ['entity.create'],
      });
      expect(createdLockEntry?.payload).toEqual(createdLockEntry?.input);
      expect(topoGraph.activationSources).toMatchObject({
        'schedule:schedule.entity.audit': {
          cron: '0 2 * * *',
          id: 'schedule.entity.audit',
          input: { id: 'daily' },
          key: 'schedule:schedule.entity.audit',
          kind: 'schedule',
          meta: { owner: 'entity' },
          timezone: 'UTC',
        },
        'signal:entity.created': {
          id: 'entity.created',
          key: 'signal:entity.created',
          kind: 'signal',
        },
      });
      expect(topoGraph.activationGraph).toMatchObject({
        edgeCount: 4,
        sourceCount: 3,
        sourceKeys: [
          'schedule:schedule.entity.audit',
          'signal:entity.created',
          'signal:entity.updated',
        ],
        trailIds: ['entity.audit', 'entity.index', 'entity.scheduled-audit'],
      });
      expect(indexLockEntry?.activationSources).toEqual([
        {
          source: {
            id: 'entity.created',
            key: 'signal:entity.created',
            kind: 'signal',
          },
          where: { predicate: true },
        },
      ]);
    });
  });

  test('activation source derivation records source payload and parse schemas', () => {
    withDerivedDb((db) => {
      const webhookSource = webhook('webhook.user.upsert', {
        method: 'post',
        parse: {
          output: z.object({
            email: z.string().optional(),
            userId: z.string(),
          }),
        },
        path: '/webhooks/users/upsert',
        payload: z.object({ userId: z.string() }),
        verify: () => Result.ok(),
      });
      const receiver = trail('user.webhook.receive', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({ userId: z.string() }),
        on: [webhookSource],
        output: z.object({ ok: z.boolean() }),
      });

      const snapshot = unwrap(
        createTopoSnapshot(db, topo('webhook-app', { receiver }))
      );
      const topoGraph = JSON.parse(
        requireStoredExport(db, snapshot.id).topoGraphJson
      ) as {
        activationSources: Record<string, Record<string, unknown>>;
      };
      const source = topoGraph.activationSources['webhook:webhook.user.upsert'];

      expect(source).toMatchObject({
        hasParse: true,
        hasPayloadSchema: true,
        hasVerify: true,
        id: 'webhook.user.upsert',
        key: 'webhook:webhook.user.upsert',
        kind: 'webhook',
        method: 'POST',
        parseOutputSchema: {
          properties: {
            userId: { type: 'string' },
          },
          type: 'object',
        },
        path: '/webhooks/users/upsert',
        payloadSchema: {
          properties: {
            userId: { type: 'string' },
          },
          type: 'object',
        },
      });
    });
  });

  test('rejects signal edges that are not in the signal namespace before derivation', () => {
    withDerivedDb((db) => {
      const producer = trail('entity.produce', {
        fires: ['entity.missing'],
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
        output: z.object({ ok: z.boolean() }),
      });
      const consumer = trail('entity.consume', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
        on: ['entity.missing'],
        output: z.object({ ok: z.boolean() }),
      });

      const result = createTopoSnapshot(
        db,
        topo('signal-edges-app', {
          consumer,
          producer,
        })
      );

      expect(result.isErr()).toBe(true);
      const issues =
        (result.isErr()
          ? (
              result.error as {
                context?: { issues?: readonly { readonly rule: string }[] };
              }
            ).context?.issues
          : undefined) ?? [];
      expect(issues.map((issue) => issue.rule)).toEqual(
        expect.arrayContaining(['signal-fire-exists', 'signal-on-exists'])
      );
      expect(tableExists(db, 'topo_snapshots')).toBe(false);
      expect(tableExists(db, 'topo_trail_fires')).toBe(false);
      expect(tableExists(db, 'topo_trail_on')).toBe(false);
    });
  });

  describe('snapshot schema migration guardrails', () => {
    test('createTopoStore skips write-mode escalation when schema is current', () => {
      const rootDir = makeRoot();
      seedCurrentSchemaStore(rootDir);
      assertNoWriteEscalationOnReads(rootDir);
    });

    test('createTopoStore ignores a legacy history-only store during cutover', () => {
      const rootDir = makeRoot();
      withWriteDb(rootDir, (db) => {
        seedHistoryOnlyTopoSchema(db);
      });

      const caught = captureReadError(() =>
        createTopoStore({ rootDir }).snapshots.latest()
      );
      expect(caught).toBeInstanceOf(NotFoundError);

      withWriteDb(rootDir, (db) => {
        expect(tableExists(db, 'topo_snapshots')).toBe(true);
        expect(tableExists(db, 'topo_trails')).toBe(true);
        expect(tableExists(db, 'topo_resources')).toBe(true);
        expect(tableExists(db, 'topo_surfaces')).toBe(true);
        expect(tableExists(db, 'topo_saves')).toBe(true);
        expect(tableExists(db, 'topo_pins')).toBe(true);
        expect(tableExists(db, 'topo_trailheads')).toBe(false);
        expect(
          db
            .query<{ version: number }, []>(
              "SELECT version FROM meta_schema_versions WHERE subsystem = 'topo'"
            )
            .get()?.version
        ).toBe(TOPO_SCHEMA_VERSION);
        expect(countRows(db, 'topo_snapshots')).toBe(0);
      });
    });

    test('createTopoSnapshot succeeds alongside a legacy derivation store', () => {
      withDerivedDb((db) => {
        seedLegacyDerivedStore(db);

        const snapshot = unwrap(
          createTopoSnapshot(db, exampleApp(), {
            createdAt: '2026-04-03T12:00:00.000Z',
          })
        );

        expect(tableExists(db, 'topo_trailheads')).toBe(true);
        expect(countRows(db, 'topo_snapshots')).toBe(1);
        expectDerivedRowCounts(db, snapshot.id);
      });
    });

    test('ensureTopoSnapshotSchema migrates v8 example assertion columns', () => {
      withDerivedDb((db) => {
        db.run(
          `INSERT INTO meta_schema_versions (subsystem, version, updated_at)
           VALUES ('topo', 8, ?)`,
          ['2026-04-03T11:00:00.000Z']
        );
        db.run(`CREATE TABLE topo_examples (
          id TEXT PRIMARY KEY,
          trail_id TEXT NOT NULL,
          ordinal INTEGER NOT NULL,
          name TEXT NOT NULL,
          description TEXT,
          input TEXT NOT NULL,
          expected TEXT,
          error TEXT,
          snapshot_id TEXT NOT NULL
        )`);

        ensureTopoSnapshotSchema(db);

        expect(tableColumns(db, 'topo_examples')).toEqual(
          expect.arrayContaining(['expected_match', 'signals'])
        );
        expect(
          db
            .query<{ version: number }, []>(
              "SELECT version FROM meta_schema_versions WHERE subsystem = 'topo'"
            )
            .get()?.version
        ).toBe(TOPO_SCHEMA_VERSION);
      });
    });

    test('ensureTopoSnapshotSchema migrates v11 export artifact columns', () => {
      withDerivedDb((db) => {
        db.run(
          `INSERT INTO meta_schema_versions (subsystem, version, updated_at)
           VALUES ('topo', 11, ?)`,
          ['2026-05-11T11:00:00.000Z']
        );
        db.run(`CREATE TABLE topo_exports (
          snapshot_id TEXT PRIMARY KEY,
          surface_map TEXT NOT NULL,
          surface_hash TEXT NOT NULL,
          serialized_lock TEXT NOT NULL
        )`);

        ensureTopoSnapshotSchema(db);

        expect(tableColumns(db, 'topo_exports')).toEqual(
          expect.arrayContaining([
            'topo_graph',
            'topo_graph_hash',
            'lock_manifest',
          ])
        );
        expect(tableColumns(db, 'topo_exports')).not.toEqual(
          expect.arrayContaining([
            'surface_map',
            'surface_hash',
            'serialized_lock',
          ])
        );
        expect(
          db
            .query<{ version: number }, []>(
              "SELECT version FROM meta_schema_versions WHERE subsystem = 'topo'"
            )
            .get()?.version
        ).toBe(TOPO_SCHEMA_VERSION);
      });
    });

    test('ensureTopoSnapshotSchema migrates v12 compositions table to composings', () => {
      withDerivedDb((db) => {
        db.run(
          `INSERT INTO meta_schema_versions (subsystem, version, updated_at)
           VALUES ('topo', 12, ?)`,
          ['2026-05-25T11:00:00.000Z']
        );
        db.run(`CREATE TABLE topo_crossings (
          source_id TEXT NOT NULL,
          target_id TEXT NOT NULL,
          snapshot_id TEXT NOT NULL,
          PRIMARY KEY (source_id, target_id, snapshot_id)
        )`);
        db.run(
          'CREATE INDEX idx_topo_crossings_snapshot_id ON topo_crossings(snapshot_id)'
        );
        db.run(
          'INSERT INTO topo_crossings (source_id, target_id, snapshot_id) VALUES (?, ?, ?)',
          ['entity.root', 'entity.child', 'snapshot-1']
        );

        ensureTopoSnapshotSchema(db);

        expect(tableExists(db, 'topo_crossings')).toBe(false);
        expect(tableExists(db, 'topo_composings')).toBe(true);
        expect(indexExists(db, 'idx_topo_crossings_snapshot_id')).toBe(false);
        expect(indexExists(db, 'idx_topo_composings_snapshot_id')).toBe(true);
        expect(countRows(db, 'topo_composings', 'snapshot-1')).toBe(1);
        expect(
          db
            .query<{ version: number }, []>(
              "SELECT version FROM meta_schema_versions WHERE subsystem = 'topo'"
            )
            .get()?.version
        ).toBe(TOPO_SCHEMA_VERSION);
      });
    });

    test('createTopoStore re-migrates after trails.db is replaced at the same path', async () => {
      const rootDir = makeRoot();

      // Round 1: seed a current-schema store and read through createTopoStore
      // to prime the migration cache.
      seedCurrentSchemaStore(rootDir);
      captureReadError(() => createTopoStore({ rootDir }).snapshots.latest());
      const baselineEscalations = __topoStoreMigrationStats.writeEscalations;

      await replaceStoreWithHistoryOnlyStore(rootDir);

      // Round 2: a fresh createTopoStore call must detect the file swap,
      // re-run the migration, and keep surfacing the empty-store NotFound.
      const caught = captureReadError(() =>
        createTopoStore({ rootDir }).snapshots.latest()
      );
      expect(caught).toBeInstanceOf(NotFoundError);
      expect(__topoStoreMigrationStats.writeEscalations).toBe(
        baselineEscalations + 1
      );
      withWriteDb(rootDir, (db) => {
        expect(tableExists(db, 'topo_snapshots')).toBe(true);
        expect(countRows(db, 'topo_snapshots')).toBe(0);
      });
    });
  });

  test('history-only topo stores are ignored instead of translated into snapshots', () => {
    withDerivedDb((db) => {
      seedHistoryOnlyTopoSchema(db);
      ensureTopoSnapshotSchema(db);
      expect(
        db
          .query<{ version: number }, []>(
            "SELECT version FROM meta_schema_versions WHERE subsystem = 'topo'"
          )
          .get()?.version
      ).toBe(TOPO_SCHEMA_VERSION);
      for (const table of [
        'topo_activation_edges',
        'topo_activation_sources',
        'topo_snapshots',
        'topo_trails',
        'topo_composings',
        'topo_examples',
        'topo_exports',
        'topo_schemas',
        'topo_surfaces',
        'topo_trail_fires',
        'topo_trail_on',
      ]) {
        expect(tableExists(db, table)).toBe(true);
      }
      expect(countRows(db, 'topo_snapshots')).toBe(0);
      // Legacy history tables are left untouched during the migration and are
      // simply ignored by the snapshot-first readers.
      expect(tableExists(db, 'topo_saves')).toBe(true);
      expect(tableExists(db, 'topo_pins')).toBe(true);
      expect(tableExists(db, 'topo_trailheads')).toBe(false);
    });
  });
});

describe('signal edge normalizers', () => {
  const makeTrail = (
    id: string,
    opts: {
      readonly fires?: readonly string[];
      readonly on?: readonly string[];
    }
  ) =>
    trail(id, {
      implementation: () => Result.ok({ ok: true }),
      ...(opts.fires ? { fires: opts.fires } : {}),
      input: z.object({}),
      ...(opts.on ? { on: opts.on } : {}),
      output: z.object({ ok: z.boolean() }),
    });

  test('normalizeFiresRows produces one row per (trail, signal) pair', () => {
    const trails = [
      makeTrail('t.one', { fires: ['s.a', 's.b'] }),
      makeTrail('t.two', { fires: ['s.a'] }),
    ];
    expect(normalizeFiresRows(trails, 'snap-1')).toEqual([
      { signalId: 's.a', snapshotId: 'snap-1', trailId: 't.one' },
      { signalId: 's.b', snapshotId: 'snap-1', trailId: 't.one' },
      { signalId: 's.a', snapshotId: 'snap-1', trailId: 't.two' },
    ]);
  });

  test('normalizeOnRows produces one row per (trail, signal) pair', () => {
    const trails = [
      makeTrail('t.one', { on: ['s.a', 's.b'] }),
      makeTrail('t.two', { on: ['s.b'] }),
    ];
    expect(normalizeOnRows(trails, 'snap-1')).toEqual([
      { signalId: 's.a', snapshotId: 'snap-1', trailId: 't.one' },
      { signalId: 's.b', snapshotId: 'snap-1', trailId: 't.one' },
      { signalId: 's.b', snapshotId: 'snap-1', trailId: 't.two' },
    ]);
  });

  test('trails without fires/on produce no rows', () => {
    const trails = [makeTrail('t.plain', {})];
    expect(normalizeFiresRows(trails, 'snap-1')).toEqual([]);
    expect(normalizeOnRows(trails, 'snap-1')).toEqual([]);
  });

  test('deduplicates and sorts signal ids', () => {
    const trails = [makeTrail('t.one', { fires: ['s.b', 's.a', 's.b'] })];
    expect(normalizeFiresRows(trails, 'snap-1')).toEqual([
      { signalId: 's.a', snapshotId: 'snap-1', trailId: 't.one' },
      { signalId: 's.b', snapshotId: 'snap-1', trailId: 't.one' },
    ]);
  });

  test('normalizeActivationSourceRows catalogues generic activation sources', () => {
    const nightly = schedule('schedule.nightly', {
      cron: '0 * * * *',
      input: { id: 'n1' },
      timezone: 'UTC',
    });
    const trails = [
      trail('t.one', {
        implementation: noop,
        input: z.object({ id: z.string() }),
        on: [
          nightly,
          {
            source: 's.a',
            where: () => true,
          },
          's.a',
        ],
      }),
    ];

    expect(normalizeActivationSourceRows(trails, 'snap-1')).toEqual([
      {
        snapshotId: 'snap-1',
        source: JSON.stringify({
          cron: '0 * * * *',
          id: 'schedule.nightly',
          input: { id: 'n1' },
          key: 'schedule:schedule.nightly',
          kind: 'schedule',
          timezone: 'UTC',
        }),
        sourceId: 'schedule.nightly',
        sourceKey: 'schedule:schedule.nightly',
        sourceKind: 'schedule',
      },
      {
        snapshotId: 'snap-1',
        source: JSON.stringify({
          id: 's.a',
          key: 'signal:s.a',
          kind: 'signal',
        }),
        sourceId: 's.a',
        sourceKey: 'signal:s.a',
        sourceKind: 'signal',
      },
    ]);
  });

  test('normalizeActivationEdgeRows derives deduped source-to-trail edges', () => {
    const nightly = schedule('schedule.nightly', {
      cron: '0 * * * *',
      input: { id: 'n1' },
    });
    const trails = [
      trail('t.one', {
        implementation: noop,
        input: z.object({ id: z.string() }),
        on: [
          nightly,
          {
            source: 's.a',
            where: () => true,
          },
          's.a',
        ],
      }),
      trail('t.two', {
        implementation: noop,
        input: z.object({}),
        on: ['s.a'],
      }),
    ];

    expect(normalizeActivationEdgeRows(trails, 'snap-1')).toEqual([
      {
        edge: JSON.stringify({
          hasWhere: false,
          sourceId: 'schedule.nightly',
          sourceKey: 'schedule:schedule.nightly',
          sourceKind: 'schedule',
          trailId: 't.one',
        }),
        hasWhere: 0,
        snapshotId: 'snap-1',
        sourceId: 'schedule.nightly',
        sourceKey: 'schedule:schedule.nightly',
        sourceKind: 'schedule',
        trailId: 't.one',
      },
      {
        edge: JSON.stringify({
          hasWhere: true,
          sourceId: 's.a',
          sourceKey: 'signal:s.a',
          sourceKind: 'signal',
          trailId: 't.one',
          where: { predicate: true },
        }),
        hasWhere: 1,
        snapshotId: 'snap-1',
        sourceId: 's.a',
        sourceKey: 'signal:s.a',
        sourceKind: 'signal',
        trailId: 't.one',
      },
      {
        edge: JSON.stringify({
          hasWhere: false,
          sourceId: 's.a',
          sourceKey: 'signal:s.a',
          sourceKind: 'signal',
          trailId: 't.two',
        }),
        hasWhere: 0,
        snapshotId: 'snap-1',
        sourceId: 's.a',
        sourceKey: 'signal:s.a',
        sourceKind: 'signal',
        trailId: 't.two',
      },
    ]);
  });
});
