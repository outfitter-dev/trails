import type { Database } from 'bun:sqlite';

import { ensureSubsystemSchema, openWriteTrailsDb } from '@ontrails/core';

import type { DevStoreOptions } from '../store.js';

/** Number of trace records the dev store keeps unless `maxRecords` is set. */
export const DEFAULT_MAX_RECORDS = 10_000;
/**
 * Maximum age of a stored trace record, in milliseconds, unless `maxAge` is
 * set.
 */
export const DEFAULT_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
export const TRACK_SUBSYSTEM = 'track';
export const TRACK_TABLE = 'track_records';

const CREATE_TABLE_SQL = `CREATE TABLE IF NOT EXISTS ${TRACK_TABLE} (
  id TEXT PRIMARY KEY,
  trace_id TEXT NOT NULL,
  root_id TEXT NOT NULL,
  parent_id TEXT,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  trail_id TEXT,
  surface TEXT,
  intent TEXT,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  status TEXT NOT NULL,
  error_category TEXT,
  permit_id TEXT,
  permit_issuer TEXT,
  permit_actors TEXT,
  permit_tenant_id TEXT,
  attrs TEXT
)`;

const CREATE_INDEXES_SQL = [
  `CREATE INDEX IF NOT EXISTS idx_${TRACK_TABLE}_trail_id ON ${TRACK_TABLE}(trail_id)`,
  `CREATE INDEX IF NOT EXISTS idx_${TRACK_TABLE}_trace_id ON ${TRACK_TABLE}(trace_id)`,
  `CREATE INDEX IF NOT EXISTS idx_${TRACK_TABLE}_status ON ${TRACK_TABLE}(status)`,
  `CREATE INDEX IF NOT EXISTS idx_${TRACK_TABLE}_started_at ON ${TRACK_TABLE}(started_at)`,
];

/**
 * Trace record counts from a cleanup: removed by age, by count, and remaining.
 */
export interface TraceCleanupReport {
  readonly removedByAge: number;
  readonly removedByCount: number;
  readonly removedTotal: number;
  readonly remaining: number;
}

const traceTableExists = (db: Database): boolean => {
  const row = db
    .query<{ name: string }, [string]>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
    )
    .get(TRACK_TABLE);
  return row?.name === TRACK_TABLE;
};

/**
 * Create or upgrade the trace table in a dev store database.
 *
 * Records in a version that cannot be upgraded are dropped.
 */
export const ensureTraceSchema = (db: Database): void => {
  ensureSubsystemSchema(db, {
    migrate: (currentVersion) => {
      if (currentVersion === 2) {
        // The subsystem owner applies this with the version write atomically.
        // NULL retains unknown historical actors; it must not become known-empty [].
        db.run(`ALTER TABLE ${TRACK_TABLE} ADD COLUMN permit_issuer TEXT`);
        db.run(`ALTER TABLE ${TRACK_TABLE} ADD COLUMN permit_actors TEXT`);
      } else {
        if (currentVersion > 0) {
          db.run(`DROP TABLE IF EXISTS ${TRACK_TABLE}`);
        }
        db.run(CREATE_TABLE_SQL);
      }
      for (const sql of CREATE_INDEXES_SQL) {
        db.run(sql);
      }
    },
    subsystem: TRACK_SUBSYSTEM,
    version: 3,
  });
};

/**
 * Count the trace records in a dev store database.
 *
 * Returns 0 when the trace table does not exist.
 */
export const countTraceRecords = (db: Database): number => {
  if (!traceTableExists(db)) {
    return 0;
  }
  const result = db
    .query<{ count: number }, []>(
      `SELECT COUNT(*) as count FROM ${TRACK_TABLE}`
    )
    .get();
  return result?.count ?? 0;
};

const countOldTracks = (db: Database, maxAge: number): number => {
  if (!traceTableExists(db)) {
    return 0;
  }
  const threshold = Date.now() - maxAge;
  const row = db
    .query<{ count: number }, [number]>(
      `SELECT COUNT(*) as count FROM ${TRACK_TABLE} WHERE started_at < ?`
    )
    .get(threshold);
  return row?.count ?? 0;
};

const countOverflowTracks = (
  db: Database,
  maxRecords: number,
  maxAge: number
): number => {
  const total = countTraceRecords(db);
  const remainingAfterAge = total - countOldTracks(db, maxAge);
  return Math.max(remainingAfterAge - maxRecords, 0);
};

const deleteOldTracks = (db: Database, maxAge: number): number => {
  const threshold = Date.now() - maxAge;
  const result = db.run(`DELETE FROM ${TRACK_TABLE} WHERE started_at < ?`, [
    threshold,
  ]);
  return result.changes;
};

const deleteOverflowTracks = (db: Database, maxRecords: number): number => {
  const excess = Math.max(countTraceRecords(db) - maxRecords, 0);
  if (excess === 0) {
    return 0;
  }

  const result = db.run(
    `DELETE FROM ${TRACK_TABLE} WHERE id IN (
      SELECT id FROM ${TRACK_TABLE} ORDER BY started_at ASC LIMIT ?
    )`,
    [excess]
  );
  return result.changes;
};

const toCleanupReport = (
  db: Database,
  removedByAge: number,
  removedByCount: number
): TraceCleanupReport => ({
  remaining: countTraceRecords(db),
  removedByAge,
  removedByCount,
  removedTotal: removedByAge + removedByCount,
});

/**
 * Report what `applyTraceCleanup` would remove, without deleting anything.
 *
 * `remaining` is the current record count, not the count after cleanup.
 */
export const previewTraceCleanup = (
  db: Database,
  options?: Pick<DevStoreOptions, 'maxAge' | 'maxRecords'>
): TraceCleanupReport => {
  const maxRecords = options?.maxRecords ?? DEFAULT_MAX_RECORDS;
  const maxAge = options?.maxAge ?? DEFAULT_MAX_AGE;
  const removedByAge = countOldTracks(db, maxAge);
  const removedByCount = countOverflowTracks(db, maxRecords, maxAge);
  return toCleanupReport(db, removedByAge, removedByCount);
};

/**
 * Delete trace records that are too old or exceed the record limit.
 *
 * Removes by age first, then the oldest records over the limit.
 */
export const applyTraceCleanup = (
  db: Database,
  options?: Pick<DevStoreOptions, 'maxAge' | 'maxRecords'>
): TraceCleanupReport => {
  if (!traceTableExists(db)) {
    return toCleanupReport(db, 0, 0);
  }
  const maxRecords = options?.maxRecords ?? DEFAULT_MAX_RECORDS;
  const maxAge = options?.maxAge ?? DEFAULT_MAX_AGE;
  const removedByAge = deleteOldTracks(db, maxAge);
  const removedByCount = deleteOverflowTracks(db, maxRecords);
  return toCleanupReport(db, removedByAge, removedByCount);
};

/**
 * Open the dev store database, pass it to a function, then close it.
 *
 * Creates the database and trace table when missing. `run` must be synchronous,
 * because the database closes as soon as it returns.
 */
export const withTraceStoreDb = <T>(
  options: Pick<DevStoreOptions, 'path' | 'rootDir'> | undefined,
  run: (db: Database) => T
): T => {
  const db = openWriteTrailsDb({
    ...(options?.path === undefined ? {} : { path: options.path }),
    ...(options?.rootDir === undefined ? {} : { rootDir: options.rootDir }),
  });

  try {
    ensureTraceSchema(db);
    return run(db);
  } finally {
    db.close();
  }
};
