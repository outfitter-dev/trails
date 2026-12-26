import type { Database } from 'bun:sqlite';

import { NotFoundError } from './errors.js';
import { loadRuntimeBuiltin } from './runtime-builtins.js';
import { sha256Hex } from './sha256.js';

// Altitude ruling (TRL-1198, ADR-0051 lens): trails-db stays core-owned
// shared framework infrastructure (ADR-0014) and stays on the barrel —
// topography, tracing, warden, wayfinder, and the operator app all
// consume it from `@ontrails/core`. What it may NOT do is assume runtime
// capabilities eagerly: `bun:sqlite` and the node builtins load lazily at
// first use so the barrel's module graph stays execution-portable.
const sqlite = () => loadRuntimeBuiltin('bun:sqlite');
const fs = () => loadRuntimeBuiltin('node:fs');
const os = () => loadRuntimeBuiltin('node:os');
const nodePath = () => loadRuntimeBuiltin('node:path');

const TRAILS_DIR = '.trails';
const TRAILS_DB_FILE = 'trails.db';
const TRAILS_STORE_DIR = 'trails';
const TRAILS_PROJECTS_DIR = 'projects';
const SCHEMA_VERSION_TABLE = 'meta_schema_versions';
const SQLITE_BUSY_TIMEOUT_MS = 5000;
const BUSY_RETRY_MIN_MS = 5;
const BUSY_RETRY_JITTER_MS = 20;
const PROJECT_KEY_HASH_LENGTH = 16;
const PROJECT_KEY_NAME_FALLBACK = 'project';

/**
 * Legacy no-op compatibility export.
 *
 * `.trails/` is committed project control, not disposable cache/state. New
 * code should not write a `.trails/.gitignore`; keep this export available for
 * older callers during the pre-1.0 cutover.
 */
export const WORKSPACE_GITIGNORE_LINES = [] as const;

/**
 * Legacy no-op compatibility export. See {@link WORKSPACE_GITIGNORE_LINES}.
 */
export const WORKSPACE_GITIGNORE_CONTENT = '';

/**
 * Options that decide where Trails keeps its database and state. `path`
 * overrides the database file, and `rootDir` defaults to the current directory.
 */
export interface TrailsDbLocationOptions {
  readonly env?: Record<string, string | undefined>;
  readonly path?: string;
  readonly rootDir?: string;
}

/**
 * Schema version and migration for one subsystem's tables in the Trails
 * database.
 */
export interface EnsureSubsystemSchemaOptions {
  readonly migrate: (currentVersion: number) => void;
  readonly subsystem: string;
  readonly version: number;
}

interface SchemaVersionRow {
  readonly version: number;
}

const deriveRootDir = (rootDir?: string): string =>
  nodePath().resolve(rootDir ?? process.cwd());

const sanitizeProjectKeyName = (name: string): string => {
  const normalized = name.replaceAll(/[^a-zA-Z0-9._-]+/g, '-');
  return normalized.length > 0 ? normalized : PROJECT_KEY_NAME_FALLBACK;
};

const projectHash = (rootDir: string): string =>
  sha256Hex(rootDir).slice(0, PROJECT_KEY_HASH_LENGTH);

/**
 * Derive the directory name that identifies an app root in the per-user Trails
 * state. It joins the root's base name and a hash of its full path.
 */
export const deriveTrailsProjectKey = (
  options?: TrailsDbLocationOptions
): string => {
  const rootDir = deriveRootDir(options?.rootDir);
  return `${sanitizeProjectKeyName(nodePath().basename(rootDir))}-${projectHash(rootDir)}`;
};

const presentEnvValue = (value: string | undefined): string | undefined =>
  value === undefined || value.trim().length === 0 ? undefined : value;

/**
 * Derive the base directory for per-user state. Uses `TRAILS_STATE_HOME`, then
 * an absolute `XDG_STATE_HOME`, then `~/.local/state`. A blank variable counts
 * as unset.
 */
export const deriveTrailsStateHome = (
  options?: TrailsDbLocationOptions
): string => {
  const env = options?.env ?? process.env;
  // A blank variable counts as unset: resolving '' would put state in the
  // current directory. The XDG specification also says to ignore a relative
  // XDG_STATE_HOME, as `userConfigPath` does for XDG_CONFIG_HOME.
  const explicit = presentEnvValue(env['TRAILS_STATE_HOME']);
  const xdg = presentEnvValue(env['XDG_STATE_HOME']);
  return nodePath().resolve(
    explicit ??
      (xdg !== undefined && nodePath().isAbsolute(xdg) ? xdg : undefined) ??
      nodePath().join(os().homedir(), '.local', 'state')
  );
};

/** Derive the per-user directory that holds Trails state for an app root. */
export const deriveTrailsStateDir = (
  options?: TrailsDbLocationOptions
): string =>
  nodePath().join(
    deriveTrailsStateHome(options),
    TRAILS_STORE_DIR,
    TRAILS_PROJECTS_DIR,
    deriveTrailsProjectKey(options)
  );

/** Derive the path of the `.trails` directory in an app root. */
export const deriveTrailsDir = (options?: TrailsDbLocationOptions): string =>
  nodePath().join(deriveRootDir(options?.rootDir), TRAILS_DIR);

/** Derive the path of the Trails database file for an app root. */
export const deriveTrailsDbPath = (
  options?: TrailsDbLocationOptions
): string =>
  options?.path
    ? nodePath().resolve(options.path)
    : nodePath().join(deriveTrailsStateDir(options), TRAILS_DB_FILE);

const ensureDbParentDir = (dbPath: string): void => {
  fs().mkdirSync(nodePath().dirname(dbPath), { recursive: true });
};

/**
 * Bootstrap the `.trails/` workspace at `rootDir`.
 *
 * Creates only the committed-control directory. Derived cache and observed
 * state live in the per-user Trails store, so this helper intentionally does
 * not create `.trails/cache`, `.trails/state`, or `.trails/.gitignore`.
 */
export const ensureTrailsWorkspace = (rootDir: string): void => {
  const trailsDir = deriveTrailsDir({ rootDir });
  fs().mkdirSync(trailsDir, { recursive: true });
};

const initializeWritePragmas = (db: Database): void => {
  db.run(`PRAGMA busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS.toString()}`);
  db.run('PRAGMA journal_mode = WAL');
  db.run('PRAGMA synchronous = NORMAL');
  db.run('PRAGMA foreign_keys = ON');
};

const isBusyError = (error: unknown): boolean =>
  error instanceof Error &&
  'code' in error &&
  typeof error.code === 'string' &&
  error.code.startsWith('SQLITE_BUSY');

const pauseSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/**
 * Run `work`, trying again while SQLite reports the database busy.
 *
 * `busy_timeout` covers a writer waiting for another writer. It does not cover
 * two connections that both hold a read lock and both want to write, which is
 * what happens when several processes open a new database at once: SQLite
 * refuses one of them straight away. Waiting briefly and trying again lets the
 * other finish.
 */
const retryWhileBusy = (work: () => void): void => {
  const deadline = Date.now() + SQLITE_BUSY_TIMEOUT_MS;
  for (;;) {
    try {
      work();
      return;
    } catch (error) {
      if (!isBusyError(error) || Date.now() >= deadline) {
        throw error;
      }
      pauseSync(BUSY_RETRY_MIN_MS + Math.random() * BUSY_RETRY_JITTER_MS);
    }
  }
};

const initializeReadPragmas = (db: Database): void => {
  db.run(`PRAGMA busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS.toString()}`);
  db.run('PRAGMA foreign_keys = ON');
};

const ensureSchemaVersionTable = (db: Database): void => {
  db.run(`CREATE TABLE IF NOT EXISTS ${SCHEMA_VERSION_TABLE} (
    subsystem TEXT PRIMARY KEY,
    version INTEGER NOT NULL,
    updated_at TEXT NOT NULL
  )`);
};

const readSubsystemVersion = (db: Database, subsystem: string): number => {
  const row = db
    .query<SchemaVersionRow, [string]>(
      `SELECT version FROM ${SCHEMA_VERSION_TABLE} WHERE subsystem = ?`
    )
    .get(subsystem);
  return row?.version ?? 0;
};

const writeSubsystemVersion = (
  db: Database,
  subsystem: string,
  version: number
): void => {
  db.run(
    `INSERT INTO ${SCHEMA_VERSION_TABLE} (subsystem, version, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(subsystem) DO UPDATE SET
       version = excluded.version,
       updated_at = excluded.updated_at`,
    [subsystem, version, new Date().toISOString()]
  );
};

/**
 * Open the Trails database for writing, creating the file and its directory if
 * needed.
 */
export const openWriteTrailsDb = (
  options?: TrailsDbLocationOptions
): Database => {
  const rootDir = deriveRootDir(options?.rootDir);
  const locationOptions: TrailsDbLocationOptions = {
    ...(options?.env === undefined ? {} : { env: options.env }),
    ...(options?.path === undefined ? {} : { path: options.path }),
    rootDir,
  };
  const dbPath = deriveTrailsDbPath(locationOptions);

  ensureDbParentDir(dbPath);

  const db = new (sqlite().Database)(dbPath, { create: true });
  try {
    retryWhileBusy(() => {
      initializeWritePragmas(db);
      ensureSchemaVersionTable(db);
    });
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
};

/**
 * Open an existing Trails database in read-only mode. Throws `NotFoundError`
 * when the file does not exist.
 */
export const openReadTrailsDb = (
  options?: TrailsDbLocationOptions
): Database => {
  const dbPath = deriveTrailsDbPath(options);
  if (!fs().existsSync(dbPath)) {
    throw new NotFoundError(
      `Trails database not found at "${dbPath}". Run a write operation first to initialize it.`
    );
  }
  const db = new (sqlite().Database)(dbPath, { readonly: true });
  initializeReadPragmas(db);
  return db;
};

/**
 * Run a subsystem's migration when its stored schema version is behind. The
 * migration receives the stored version, or `0` when there is none, and runs in
 * a transaction.
 */
export const ensureSubsystemSchema = (
  db: Database,
  options: EnsureSubsystemSchemaOptions
): void => {
  retryWhileBusy(() => {
    ensureSchemaVersionTable(db);
  });
  if (readSubsystemVersion(db, options.subsystem) >= options.version) {
    return;
  }

  // Take the write lock before reading the version again. A transaction that
  // read first and wrote later would fail when another connection migrated in
  // between, instead of waiting for it.
  db.transaction(() => {
    const currentVersion = readSubsystemVersion(db, options.subsystem);
    if (currentVersion >= options.version) {
      return;
    }

    options.migrate(currentVersion);
    writeSubsystemVersion(db, options.subsystem, options.version);
  }).immediate();
};
