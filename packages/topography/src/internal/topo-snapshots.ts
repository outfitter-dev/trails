import type { Database, SQLQueryBindings } from 'bun:sqlite';

import { ensureSubsystemSchema } from '@ontrails/core';

import type { TopoGraphOverlayRegistration } from '../types.js';

const TOPO_SUBSYSTEM = 'topo';
const TOPO_TABLE_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS topo_snapshots (
    id TEXT PRIMARY KEY,
    git_sha TEXT,
    git_dirty INTEGER NOT NULL DEFAULT 0,
    trail_count INTEGER NOT NULL DEFAULT 0,
    signal_count INTEGER NOT NULL DEFAULT 0,
    resource_count INTEGER NOT NULL DEFAULT 0,
    pinned_as TEXT,
    app_name TEXT,
    source_fingerprint TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS topo_trails (
    id TEXT NOT NULL,
    intent TEXT,
    idempotent INTEGER NOT NULL DEFAULT 0,
    has_output INTEGER NOT NULL DEFAULT 0,
    has_examples INTEGER NOT NULL DEFAULT 0,
    example_count INTEGER NOT NULL DEFAULT 0,
    description TEXT,
    pattern TEXT,
    meta TEXT,
    snapshot_id TEXT NOT NULL,
    PRIMARY KEY (id, snapshot_id),
    FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS topo_composings (
    source_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    snapshot_id TEXT NOT NULL,
    PRIMARY KEY (source_id, target_id, snapshot_id),
    FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS topo_trail_resources (
    trail_id TEXT NOT NULL,
    resource_id TEXT NOT NULL,
    snapshot_id TEXT NOT NULL,
    PRIMARY KEY (trail_id, resource_id, snapshot_id),
    FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS topo_resources (
    id TEXT NOT NULL,
    has_mock INTEGER NOT NULL DEFAULT 0,
    has_health INTEGER NOT NULL DEFAULT 0,
    snapshot_id TEXT NOT NULL,
    PRIMARY KEY (id, snapshot_id),
    FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS topo_signals (
    id TEXT NOT NULL,
    description TEXT,
    snapshot_id TEXT NOT NULL,
    PRIMARY KEY (id, snapshot_id),
    FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS topo_trail_signals (
    trail_id TEXT NOT NULL,
    signal_id TEXT NOT NULL,
    snapshot_id TEXT NOT NULL,
    PRIMARY KEY (trail_id, signal_id, snapshot_id),
    FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS topo_surfaces (
    trail_id TEXT NOT NULL,
    surface TEXT NOT NULL,
    derived_name TEXT NOT NULL,
    method TEXT,
    snapshot_id TEXT NOT NULL,
    PRIMARY KEY (trail_id, surface, snapshot_id),
    FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS topo_examples (
    id TEXT PRIMARY KEY,
    trail_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    input TEXT NOT NULL,
    expected TEXT,
    expected_match TEXT,
    error TEXT,
    signals TEXT,
    snapshot_id TEXT NOT NULL,
    FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS topo_schemas (
    owner_id TEXT NOT NULL,
    owner_kind TEXT NOT NULL,
    schema_kind TEXT NOT NULL,
    zod_hash TEXT NOT NULL,
    json_schema TEXT NOT NULL,
    snapshot_id TEXT NOT NULL,
    PRIMARY KEY (owner_id, owner_kind, schema_kind, snapshot_id),
    FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS topo_exports (
    snapshot_id TEXT PRIMARY KEY,
    topo_graph TEXT NOT NULL,
    topo_graph_hash TEXT NOT NULL,
    lock_manifest TEXT NOT NULL,
    FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS topo_trail_fires (
    trail_id TEXT NOT NULL,
    signal_id TEXT NOT NULL,
    snapshot_id TEXT NOT NULL,
    PRIMARY KEY (trail_id, signal_id, snapshot_id),
    FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS topo_trail_on (
    trail_id TEXT NOT NULL,
    signal_id TEXT NOT NULL,
    snapshot_id TEXT NOT NULL,
    PRIMARY KEY (trail_id, signal_id, snapshot_id),
    FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS topo_activation_sources (
    source_key TEXT NOT NULL,
    source_id TEXT NOT NULL,
    source_kind TEXT NOT NULL,
    source TEXT NOT NULL,
    snapshot_id TEXT NOT NULL,
    PRIMARY KEY (source_key, snapshot_id),
    FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS topo_activation_edges (
    source_key TEXT NOT NULL,
    source_id TEXT NOT NULL,
    source_kind TEXT NOT NULL,
    trail_id TEXT NOT NULL,
    has_where INTEGER NOT NULL DEFAULT 0,
    edge TEXT NOT NULL,
    snapshot_id TEXT NOT NULL,
    PRIMARY KEY (source_key, trail_id, snapshot_id),
    FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
  )`,
] as const;
const TOPO_INDEX_STATEMENTS = [
  'CREATE INDEX IF NOT EXISTS idx_topo_snapshots_created_at ON topo_snapshots(created_at DESC)',
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_topo_snapshots_pinned_as
   ON topo_snapshots(pinned_as) WHERE pinned_as IS NOT NULL`,
  'CREATE INDEX IF NOT EXISTS idx_topo_trails_snapshot_id ON topo_trails(snapshot_id)',
  'CREATE INDEX IF NOT EXISTS idx_topo_composings_snapshot_id ON topo_composings(snapshot_id)',
  'CREATE INDEX IF NOT EXISTS idx_topo_trail_resources_snapshot_id ON topo_trail_resources(snapshot_id)',
  'CREATE INDEX IF NOT EXISTS idx_topo_resources_snapshot_id ON topo_resources(snapshot_id)',
  'CREATE INDEX IF NOT EXISTS idx_topo_signals_snapshot_id ON topo_signals(snapshot_id)',
  'CREATE INDEX IF NOT EXISTS idx_topo_trail_signals_snapshot_id ON topo_trail_signals(snapshot_id)',
  'CREATE INDEX IF NOT EXISTS idx_topo_surfaces_snapshot_id ON topo_surfaces(snapshot_id)',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_topo_examples_snapshot_trail_ordinal ON topo_examples(snapshot_id, trail_id, ordinal)',
  'CREATE INDEX IF NOT EXISTS idx_topo_schemas_snapshot_id ON topo_schemas(snapshot_id)',
  `CREATE INDEX IF NOT EXISTS idx_topo_schemas_lookup
   ON topo_schemas(owner_id, owner_kind, schema_kind, zod_hash)`,
  'CREATE INDEX IF NOT EXISTS idx_topo_trail_fires_snapshot_id ON topo_trail_fires(snapshot_id)',
  'CREATE INDEX IF NOT EXISTS idx_topo_trail_on_snapshot_id ON topo_trail_on(snapshot_id)',
  'CREATE INDEX IF NOT EXISTS idx_topo_activation_sources_snapshot_id ON topo_activation_sources(snapshot_id)',
  'CREATE INDEX IF NOT EXISTS idx_topo_activation_edges_snapshot_id ON topo_activation_edges(snapshot_id)',
  'CREATE INDEX IF NOT EXISTS idx_topo_activation_edges_trail ON topo_activation_edges(snapshot_id, trail_id)',
] as const;
interface TopoSnapshotRow {
  readonly app_name: string | null;
  readonly created_at: string;
  readonly git_dirty: number;
  readonly git_sha: string | null;
  readonly id: string;
  readonly pinned_as: string | null;
  readonly resource_count: number;
  readonly signal_count: number;
  readonly source_fingerprint: string | null;
  readonly trail_count: number;
}

/**
 * A saved record of a topo at one point in time, with its counts, Git state,
 * and pin name.
 */
export interface TopoSnapshot {
  /**
   * Optional name of the app the snapshot was captured for.
   *
   * Workspace-aware tooling sets this so a single trails-db can host
   * snapshots from multiple apps without losing attribution. Legacy
   * single-app snapshots leave this `undefined`.
   */
  readonly appName?: string;
  readonly createdAt: string;
  readonly gitDirty: boolean;
  readonly gitSha?: string;
  readonly id: string;
  readonly pinnedAs?: string;
  readonly resourceCount: number;
  readonly signalCount: number;
  /**
   * Content fingerprint of the app source set the snapshot was derived
   * from. Consumers serving stored exports compare it against a freshly
   * derived fingerprint and treat a mismatch as stale.
   */
  readonly sourceFingerprint?: string;
  readonly trailCount: number;
}

/**
 * Details to record with a new topo snapshot, such as the app name and Git
 * state. `id` defaults to a new UUID and `createdAt` to the current time.
 */
export interface CreateTopoSnapshotInput {
  readonly appName?: string;
  readonly createdAt?: string;
  readonly gitDirty?: boolean;
  readonly gitSha?: string;
  readonly id?: string;
  readonly resourceCount?: number;
  readonly overlays?: readonly TopoGraphOverlayRegistration[] | undefined;
  readonly signalCount?: number;
  readonly sourceFingerprint?: string;
  readonly trailCount?: number;
}

/**
 * Filters for listing topo snapshots by pin state, position, and count.
 * `before` is a snapshot ID, and only snapshots older than it are listed.
 */
export interface ListTopoSnapshotsOptions {
  readonly before?: string;
  readonly limit?: number;
  readonly pinned?: boolean;
}

const rowToSnapshot = (row: TopoSnapshotRow): TopoSnapshot => ({
  createdAt: row.created_at,
  gitDirty: row.git_dirty === 1,
  id: row.id,
  resourceCount: row.resource_count,
  signalCount: row.signal_count,
  trailCount: row.trail_count,
  ...(row.app_name === null ? {} : { appName: row.app_name }),
  ...(row.git_sha === null ? {} : { gitSha: row.git_sha }),
  ...(row.pinned_as === null ? {} : { pinnedAs: row.pinned_as }),
  ...(row.source_fingerprint === null
    ? {}
    : { sourceFingerprint: row.source_fingerprint }),
});

const tableExists = (db: Database, tableName: string): boolean => {
  const row = db
    .query<{ name: string }, [string]>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
    )
    .get(tableName);
  return row?.name === tableName;
};

const columnExists = (
  db: Database,
  tableName: string,
  columnName: string
): boolean =>
  db
    .query<{ name: string }, []>(`PRAGMA table_info(${tableName})`)
    .all()
    .some((row) => row.name === columnName);

const addColumnIfMissing = (
  db: Database,
  tableName: string,
  columnName: string,
  definition: string
): void => {
  if (tableExists(db, tableName) && !columnExists(db, tableName, columnName)) {
    db.run(`ALTER TABLE ${tableName} ADD COLUMN ${definition}`);
  }
};

const renameColumnIfNeeded = (
  db: Database,
  tableName: string,
  from: string,
  to: string
): void => {
  if (
    tableExists(db, tableName) &&
    columnExists(db, tableName, from) &&
    !columnExists(db, tableName, to)
  ) {
    db.run(`ALTER TABLE ${tableName} RENAME COLUMN ${from} TO ${to}`);
  }
};

const renameTableIfNeeded = (db: Database, from: string, to: string): void => {
  if (tableExists(db, from) && !tableExists(db, to)) {
    db.run(`ALTER TABLE ${from} RENAME TO ${to}`);
  }
};

const dropIndexIfExists = (db: Database, indexName: string): void => {
  db.run(`DROP INDEX IF EXISTS ${indexName}`);
};

const runStatements = (db: Database, statements: readonly string[]): void => {
  for (const statement of statements) {
    db.run(statement);
  }
};

const createAllTopoTables = (db: Database): void => {
  runStatements(db, TOPO_TABLE_STATEMENTS);
  runStatements(db, TOPO_INDEX_STATEMENTS);
};

/**
 * Current topo subsystem schema version.
 *
 * Version 14 adds optional `source_fingerprint` provenance to
 * `topo_snapshots` so consumers serving stored exports can detect that the
 * app source set changed since the snapshot was taken (TRL-1196).
 *
 * Version 13 renames `topo_crossings` to `topo_composings`.
 *
 * Version 12 renames the serialized export columns from surface-era names to
 * topo-graph artifact-family names: `topo_graph`, `topo_graph_hash`, and
 * `lock_manifest`.
 *
 * Version 11 adds optional `app_name` attribution to `topo_snapshots` so a
 * single trails-db can host snapshots from multiple apps in workspace-aware
 * tooling. Older snapshots remain valid with `app_name IS NULL`.
 *
 * Version 10 adds generic activation source catalog and activation edge tables.
 *
 * Version 9 adds structured example assertion columns to `topo_examples`.
 *
 * Version 8 adds `pattern TEXT` column to `topo_trails`.
 *
 * Version 7 defined the snapshot-first topo tables (`topo_snapshots`,
 * `topo_surfaces`, and `snapshot_id` foreign keys) as the only supported
 * schema. Older pre-release tables are ignored in place; we create the current
 * tables and advance the subsystem version without translating or deleting
 * legacy rows.
 */
export const TOPO_SCHEMA_VERSION = 14;

export const ensureTopoSnapshotSchema = (db: Database): void => {
  ensureSubsystemSchema(db, {
    migrate: (currentVersion) => {
      if (currentVersion >= 7 && currentVersion < 13) {
        renameTableIfNeeded(db, 'topo_crossings', 'topo_composings');
        dropIndexIfExists(db, 'idx_topo_crossings_snapshot_id');
      }
      createAllTopoTables(db);
      if (currentVersion === 7) {
        addColumnIfMissing(db, 'topo_trails', 'pattern', 'pattern TEXT');
      }
      if (currentVersion >= 7 && currentVersion < 9) {
        addColumnIfMissing(
          db,
          'topo_examples',
          'expected_match',
          'expected_match TEXT'
        );
        addColumnIfMissing(db, 'topo_examples', 'signals', 'signals TEXT');
      }
      if (currentVersion >= 7 && currentVersion < 11) {
        addColumnIfMissing(db, 'topo_snapshots', 'app_name', 'app_name TEXT');
      }
      if (currentVersion < 12) {
        renameColumnIfNeeded(db, 'topo_exports', 'surface_map', 'topo_graph');
        renameColumnIfNeeded(
          db,
          'topo_exports',
          'surface_hash',
          'topo_graph_hash'
        );
        renameColumnIfNeeded(
          db,
          'topo_exports',
          'serialized_lock',
          'lock_manifest'
        );
      }
      if (currentVersion >= 7 && currentVersion < 14) {
        addColumnIfMissing(
          db,
          'topo_snapshots',
          'source_fingerprint',
          'source_fingerprint TEXT'
        );
      }
    },
    subsystem: TOPO_SUBSYSTEM,
    version: TOPO_SCHEMA_VERSION,
  });
};

const snapshotRecordFromInput = (
  input?: CreateTopoSnapshotInput
): TopoSnapshot => ({
  createdAt: input?.createdAt ?? new Date().toISOString(),
  gitDirty: input?.gitDirty ?? false,
  id: input?.id ?? Bun.randomUUIDv7(),
  resourceCount: input?.resourceCount ?? 0,
  signalCount: input?.signalCount ?? 0,
  trailCount: input?.trailCount ?? 0,
  ...(input?.appName === undefined ? {} : { appName: input.appName }),
  ...(input?.gitSha === undefined ? {} : { gitSha: input.gitSha }),
  ...(input?.sourceFingerprint === undefined
    ? {}
    : { sourceFingerprint: input.sourceFingerprint }),
});

export const insertTopoSnapshotRecord = (
  db: Database,
  input?: CreateTopoSnapshotInput
): TopoSnapshot => {
  const record = snapshotRecordFromInput(input);

  db.run(
    `INSERT INTO topo_snapshots (
      id, git_sha, git_dirty, trail_count, signal_count, resource_count, pinned_as, app_name, source_fingerprint, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.id,
      record.gitSha ?? null,
      record.gitDirty ? 1 : 0,
      record.trailCount,
      record.signalCount,
      record.resourceCount,
      null,
      record.appName ?? null,
      record.sourceFingerprint ?? null,
      record.createdAt,
    ]
  );

  return record;
};

const normalizeLimit = (limit?: number): number | undefined => {
  if (limit === undefined) {
    return undefined;
  }
  return Math.max(0, Math.trunc(limit));
};

export const readTopoSnapshot = (
  db: Database,
  id: string
): TopoSnapshot | undefined => {
  if (!tableExists(db, 'topo_snapshots')) {
    return undefined;
  }
  const row = db
    .query<TopoSnapshotRow, [string]>(
      `SELECT id, git_sha, git_dirty, trail_count, signal_count, resource_count, pinned_as, app_name, source_fingerprint, created_at
       FROM topo_snapshots
       WHERE id = ?`
    )
    .get(id);
  return row === null || row === undefined ? undefined : rowToSnapshot(row);
};

export const readPinnedTopoSnapshot = (
  db: Database,
  name: string
): TopoSnapshot | undefined => {
  if (!tableExists(db, 'topo_snapshots')) {
    return undefined;
  }
  const row = db
    .query<TopoSnapshotRow, [string]>(
      `SELECT id, git_sha, git_dirty, trail_count, signal_count, resource_count, pinned_as, app_name, source_fingerprint, created_at
       FROM topo_snapshots
       WHERE pinned_as = ?
       LIMIT 1`
    )
    .get(name);
  return row === null || row === undefined ? undefined : rowToSnapshot(row);
};

const applyBeforeSnapshotClause = (
  db: Database,
  beforeId: string | undefined,
  bindings: SQLQueryBindings[],
  conditions: string[]
): boolean => {
  if (beforeId === undefined) {
    return true;
  }

  const before = readTopoSnapshot(db, beforeId);
  if (before === undefined) {
    return false;
  }

  conditions.push('(created_at < ? OR (created_at = ? AND id < ?))');
  bindings.push(before.createdAt, before.createdAt, before.id);
  return true;
};

const applyPinnedSnapshotClause = (
  pinned: boolean | undefined,
  conditions: string[]
): void => {
  if (pinned === true) {
    conditions.push('pinned_as IS NOT NULL');
    return;
  }

  if (pinned === false) {
    conditions.push('pinned_as IS NULL');
  }
};

const buildSnapshotWhereClause = (conditions: readonly string[]): string =>
  conditions.length === 0 ? '' : ` WHERE ${conditions.join(' AND ')}`;

const buildSnapshotLimitClause = (
  limit: number | undefined,
  bindings: SQLQueryBindings[]
): string => {
  if (limit === undefined) {
    return '';
  }

  bindings.push(limit);
  return ' LIMIT ?';
};

const listSnapshotRows = (
  db: Database,
  options?: ListTopoSnapshotsOptions
): readonly TopoSnapshotRow[] => {
  if (!tableExists(db, 'topo_snapshots')) {
    return [];
  }

  const bindings: SQLQueryBindings[] = [];
  const conditions: string[] = [];
  if (!applyBeforeSnapshotClause(db, options?.before, bindings, conditions)) {
    return [];
  }

  applyPinnedSnapshotClause(options?.pinned, conditions);
  const whereClause = buildSnapshotWhereClause(conditions);
  const limitClause = buildSnapshotLimitClause(
    normalizeLimit(options?.limit),
    bindings
  );

  return db
    .query<TopoSnapshotRow, SQLQueryBindings[]>(
      `SELECT id, git_sha, git_dirty, trail_count, signal_count, resource_count, pinned_as, app_name, source_fingerprint, created_at
       FROM topo_snapshots${whereClause}
       ORDER BY created_at DESC, id DESC${limitClause}`
    )
    .all(...bindings);
};

export const listTopoSnapshots = (
  db: Database,
  options?: ListTopoSnapshotsOptions
): readonly TopoSnapshot[] => listSnapshotRows(db, options).map(rowToSnapshot);

const countSnapshots = (db: Database, whereClause?: string): number => {
  const query =
    whereClause === undefined
      ? 'SELECT COUNT(*) as count FROM topo_snapshots'
      : `SELECT COUNT(*) as count FROM topo_snapshots WHERE ${whereClause}`;
  const row = db.query<{ count: number }, []>(query).get();
  return row?.count ?? 0;
};

/**
 * Count all topo snapshots in an open `trails.db`, pinned or not. Returns 0
 * when the snapshot table does not exist.
 */
export const countTopoSnapshots = (db: Database): number => {
  if (!tableExists(db, 'topo_snapshots')) {
    return 0;
  }
  return countSnapshots(db);
};

/**
 * Count the pinned topo snapshots in an open `trails.db`. Returns 0 when the
 * snapshot table does not exist.
 */
export const countPinnedSnapshots = (db: Database): number => {
  if (!tableExists(db, 'topo_snapshots')) {
    return 0;
  }
  return countSnapshots(db, 'pinned_as IS NOT NULL');
};

/**
 * Count the unpinned topo snapshots left over after keeping the newest `keep`.
 * Returns 0 when the snapshot table does not exist.
 */
export const countPrunableSnapshots = (
  db: Database,
  options: { readonly keep: number }
): number => {
  if (!tableExists(db, 'topo_snapshots')) {
    return 0;
  }
  const row = db
    .query<{ count: number }, [number]>(
      `SELECT COUNT(*) as count
       FROM (
         SELECT id
         FROM topo_snapshots
         WHERE pinned_as IS NULL
         ORDER BY created_at DESC, id DESC
         LIMIT -1 OFFSET ?
       )`
    )
    .get(options.keep);
  return row?.count ?? 0;
};

export const createTopoSnapshot = (
  db: Database,
  input?: CreateTopoSnapshotInput
): TopoSnapshot => {
  ensureTopoSnapshotSchema(db);
  return insertTopoSnapshotRecord(db, input);
};

/**
 * Pin a topo snapshot under a name in an open `trails.db`. The name moves off
 * any snapshot that already has it. Returns undefined when the snapshot does
 * not exist.
 */
export const pinTopoSnapshot = (
  db: Database,
  input: { readonly id: string; readonly name: string }
): TopoSnapshot | undefined => {
  ensureTopoSnapshotSchema(db);

  return db.transaction(() => {
    const snapshot = readTopoSnapshot(db, input.id);
    if (snapshot === undefined) {
      return;
    }

    db.run('UPDATE topo_snapshots SET pinned_as = NULL WHERE pinned_as = ?', [
      input.name,
    ]);
    db.run('UPDATE topo_snapshots SET pinned_as = ? WHERE id = ?', [
      input.name,
      input.id,
    ]);

    return readTopoSnapshot(db, input.id);
  })();
};

/**
 * Remove the pin from a topo snapshot, found by pin name or snapshot ID, in an
 * open `trails.db`. Returns undefined when no pinned snapshot matches.
 */
export const unpinTopoSnapshot = (
  db: Database,
  nameOrId: string
): TopoSnapshot | undefined => {
  ensureTopoSnapshotSchema(db);

  return db.transaction(() => {
    const snapshot =
      readPinnedTopoSnapshot(db, nameOrId) ?? readTopoSnapshot(db, nameOrId);
    if (snapshot?.pinnedAs === undefined) {
      return;
    }

    db.run('UPDATE topo_snapshots SET pinned_as = NULL WHERE id = ?', [
      snapshot.id,
    ]);

    return readTopoSnapshot(db, snapshot.id);
  })();
};

/**
 * Delete unpinned topo snapshots except the newest `keep`, and return how many
 * were deleted.
 */
export const pruneUnpinnedSnapshots = (
  db: Database,
  options: { readonly keep: number }
): number => {
  if (!tableExists(db, 'topo_snapshots')) {
    return 0;
  }
  if (countPrunableSnapshots(db, options) === 0) {
    return 0;
  }

  db.run(
    `DELETE FROM topo_snapshots
     WHERE id IN (
       SELECT id
       FROM topo_snapshots
       WHERE pinned_as IS NULL
       ORDER BY created_at DESC, id DESC
       LIMIT -1 OFFSET ?
     )`,
    [options.keep]
  );

  return (
    db.query<{ changes: number }, []>('SELECT changes() as changes').get()
      ?.changes ?? 0
  );
};
