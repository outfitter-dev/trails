/**
 * The `local.state` resource: the `trails.db` that keeps topo snapshots and
 * trace records for one root.
 *
 * A trail that changes it through here supports `--dry-run` without a branch of
 * its own, because a dry run gets an in-memory copy.
 */
import { Database } from 'bun:sqlite';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

import {
  deriveTrailsDbPath,
  InternalError,
  openReadTrailsDb,
  openWriteTrailsDb,
  resource,
  Result,
} from '@ontrails/core';

import {
  removeFileIfPresent,
  removeRootRelativeFileIfPresent,
} from './local-state-io.js';

export interface LocalState {
  /** Whether a root has a database yet. */
  readonly exists: (rootDir: string) => boolean;
  /**
   * Edit a root's database, creating it when there is none. The
   * connection is only open during the call.
   */
  readonly change: <T>(
    rootDir: string,
    edit: (db: Database) => Result<T, Error>
  ) => Result<T, Error>;
  /** Delete the database and the files that older versions left behind. */
  readonly remove: (rootDir: string) => Result<readonly string[], Error>;
  /** The same state, with changes that only this copy can see. */
  readonly fork: () => StagedLocalState;
}

export interface StagedLocalState extends LocalState {
  /** Close the in-memory databases. */
  readonly close: () => void;
}

/** What a staged copy starts from. */
interface StateSource {
  readonly exists: (rootDir: string) => boolean;
  /** The database as bytes. Only called when there is one. */
  readonly bytes: (rootDir: string) => Uint8Array;
  /** The files `remove` would delete. */
  readonly files: (rootDir: string) => readonly string[];
}

const withSidecars = (path: string): readonly string[] => [
  path,
  `${path}-shm`,
  `${path}-wal`,
];

/** Paths under the root that older versions used, before the state directory. */
const LEGACY_FILES = [
  ['.trails', 'state', 'trails.db'],
  ['.trails', 'trails.db'],
  ['.trails', 'dev', 'tracing.db'],
].flatMap((segments) => withSidecars(segments.join('/')));

const presentFiles = (rootDir: string): readonly string[] =>
  [...withSidecars(deriveTrailsDbPath({ rootDir })), ...LEGACY_FILES].filter(
    (path) => existsSync(isAbsolute(path) ? path : join(rootDir, path))
  );

const attempt = <T>(
  action: string,
  operation: () => Result<T, Error>
): Result<T, Error> => {
  try {
    return operation();
  } catch (error) {
    return Result.err(
      new InternalError(`Failed to ${action} local state.`, {
        cause: error instanceof Error ? error : new Error(String(error)),
      })
    );
  }
};

/** Whether another connection may hold changes that are not in the file yet. */
const isInUse = (path: string): boolean =>
  existsSync(`${path}-wal`) || existsSync(`${path}-journal`);

/** The file on its own, or undefined when it may not be the whole database. */
const readUnusedFile = (path: string): Uint8Array | undefined => {
  if (isInUse(path)) {
    return undefined;
  }
  const before = statSync(path);
  const bytes = readFileSync(path);
  const after = statSync(path);
  const changed =
    isInUse(path) ||
    before.ino !== after.ino ||
    before.size !== after.size ||
    before.mtimeMs !== after.mtimeMs;
  return changed ? undefined : bytes;
};

const readThroughSqlite = (rootDir: string): Uint8Array => {
  const db = openReadTrailsDb({ rootDir });
  try {
    return db.serialize();
  } finally {
    db.close();
  }
};

const diskSource: StateSource = {
  // SQLite creates `-wal` and `-shm` files even to read, and a read-only
  // connection leaves them behind. Only use one when they are already there.
  bytes: (rootDir) =>
    readUnusedFile(deriveTrailsDbPath({ rootDir })) ??
    readThroughSqlite(rootDir),
  exists: (rootDir) => existsSync(deriveTrailsDbPath({ rootDir })),
  files: presentFiles,
};

const emptySource: StateSource = {
  bytes: () => new Uint8Array(),
  exists: () => false,
  files: () => [],
};

/** Bytes 18 and 19 of a SQLite header say how the file is written. */
const WRITE_VERSION_OFFSET = 18;
const ROLLBACK_JOURNAL = 1;

/** An in-memory database can't use a write-ahead log, so mark it as not having one. */
const openCopy = (bytes: Uint8Array): Database => {
  const copy = Uint8Array.from(bytes);
  copy.fill(ROLLBACK_JOURNAL, WRITE_VERSION_OFFSET, WRITE_VERSION_OFFSET + 2);
  return Database.deserialize(copy);
};

const createStagedState = (source: StateSource): StagedLocalState => {
  const databases = new Map<string, Database>();
  const removed = new Set<string>();

  const exists = (rootDir: string): boolean => {
    const root = resolve(rootDir);
    return databases.has(root) || (!removed.has(root) && source.exists(root));
  };
  const open = (root: string): Database => {
    const opened = databases.get(root);
    if (opened !== undefined) {
      return opened;
    }
    const db = exists(root)
      ? openCopy(source.bytes(root))
      : new Database(':memory:');
    db.run('PRAGMA foreign_keys = ON');
    databases.set(root, db);
    return db;
  };
  const files = (rootDir: string): readonly string[] => {
    const root = resolve(rootDir);
    const before = removed.has(root) ? [] : source.files(root);
    const path = deriveTrailsDbPath({ rootDir: root });
    return databases.has(root) && !before.includes(path)
      ? [path, ...before]
      : before;
  };

  return {
    change: (rootDir, edit) =>
      attempt('change', () => edit(open(resolve(rootDir)))),
    close: () => {
      for (const db of databases.values()) {
        db.close();
      }
      databases.clear();
    },
    exists,
    fork: () =>
      createStagedState({
        bytes: (root) => open(root).serialize(),
        exists,
        files,
      }),
    remove: (rootDir) =>
      attempt('remove', () => {
        const root = resolve(rootDir);
        const paths = files(root);
        databases.get(root)?.close();
        databases.delete(root);
        removed.add(root);
        return Result.ok(paths);
      }),
  };
};

const removeFile = (rootDir: string, path: string): Result<boolean, Error> =>
  isAbsolute(path)
    ? removeFileIfPresent(path)
    : removeRootRelativeFileIfPresent(rootDir, path);

const diskState: LocalState = {
  change: (rootDir, edit) =>
    attempt('change', () => {
      const db = openWriteTrailsDb({ rootDir });
      try {
        return edit(db);
      } finally {
        db.close();
      }
    }),
  exists: diskSource.exists,
  fork: () => createStagedState(diskSource),
  remove: (rootDir) =>
    attempt('remove', () => {
      const removed: string[] = [];
      for (const path of presentFiles(rootDir)) {
        const result = removeFile(rootDir, path);
        if (result.isErr()) {
          return result;
        }
        if (result.value) {
          removed.push(path);
        }
      }
      return Result.ok(removed);
    }),
};

export const localState = resource('local.state', {
  create: () => Result.ok(diskState),
  description: 'Topo snapshots and trace records kept in trails.db',
  dryRun: (live) => {
    const staged = live.fork();
    return Result.ok({ dispose: staged.close, instance: staged });
  },
  mock: (): LocalState => createStagedState(emptySource),
});
