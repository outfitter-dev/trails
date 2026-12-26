import { Database, SQLiteError } from 'bun:sqlite';
import { accessSync, constants, existsSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

import { InternalError, TimeoutError } from '@ontrails/core';

/** Matches core's local state databases (packages/core/src/trails-db.ts:23). */
const BUSY_TIMEOUT_MS = 5000;

/** Wait for another connection's lock instead of failing at once. */
export const waitForLocks = (client: Database): void => {
  client.run(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
};

/** A retryable error when SQLite gave up waiting for a lock. */
export const lockTimeoutError = (error: unknown): TimeoutError | undefined => {
  if (
    !(error instanceof SQLiteError) ||
    !error.code?.startsWith('SQLITE_BUSY')
  ) {
    return undefined;
  }
  return new TimeoutError(
    'Drizzle store timed out waiting for another connection to release the SQLite database',
    { cause: error }
  );
};

/**
 * A writable SQLite database that is set up the first time it is used.
 *
 * Creating a store resource must not change anything, because a dry run also
 * creates the live instance. So the file, its schema and its seed rows wait for
 * the first query.
 */
export interface StoreDatabase {
  /** The open database, set up on the first call. */
  readonly open: () => Database;
  /** Throw when the database can't be opened. Changes nothing. */
  readonly check: () => void;
  /** An in-memory copy. Neither the file nor this database changes. */
  readonly fork: () => StoreDatabase;
  readonly close: () => void;
}

export interface StoreDatabaseOptions {
  readonly url: string;
  /** Create the schema and seed rows. Runs once, on a freshly opened client. */
  readonly prepare: (client: Database) => void;
}

const isInMemory = (url: string): boolean => url === ':memory:' || url === '';

/** Bytes 18 and 19 of a SQLite header say how the file is written. */
const WRITE_VERSION_OFFSET = 18;
const ROLLBACK_JOURNAL = 1;

/** An in-memory database can't use a write-ahead log, so mark it as not having one. */
const openCopy = (bytes: Uint8Array): Database => {
  const copy = Uint8Array.from(bytes);
  copy.fill(ROLLBACK_JOURNAL, WRITE_VERSION_OFFSET, WRITE_VERSION_OFFSET + 2);
  return Database.deserialize(copy);
};

const hasLoggedRows = (url: string): boolean =>
  (statSync(`${url}-wal`, { throwIfNoEntry: false })?.size ?? 0) > 0;

/**
 * Read an existing file through a short-lived client, without changing it.
 *
 * A `-wal` file can hold rows a writer never moved into the database, and the
 * last writable client to close would move them. So that file is opened
 * read-only. Without one there is nothing to move, and a writable client is
 * the one that cleans up the `-wal` and `-shm` files SQLite makes to read.
 */
const withExistingFile = <T>(url: string, read: (client: Database) => T): T => {
  const client = new Database(
    url,
    hasLoggedRows(url) ? { readonly: true } : { create: false, readwrite: true }
  );
  try {
    waitForLocks(client);
    client.query('SELECT count(*) FROM sqlite_master').get();
    return read(client);
  } finally {
    client.close();
  }
};

/** Check that a new file can be created, without creating it. */
const assertCanCreateIn = (directory: string): void => {
  if (!existsSync(directory)) {
    throw new InternalError(`Directory "${directory}" does not exist`);
  }
  if (!statSync(directory).isDirectory()) {
    throw new InternalError(`"${directory}" is not a directory`);
  }
  accessSync(directory, constants.W_OK);
};

const openWritableFile = (url: string): Database => {
  const client = new Database(url, { create: true });
  waitForLocks(client);
  client.run('PRAGMA journal_mode = WAL');
  client.run('PRAGMA synchronous = NORMAL');
  return client;
};

/** Where a database comes from before its first use. */
interface DatabaseSource {
  readonly check: () => void;
  readonly open: () => Database;
  readonly prepare: (client: Database) => void;
  /** The database as bytes, or undefined when there is none yet. */
  readonly snapshot: () => Uint8Array | undefined;
}

const noChange = (): void => undefined;

const memorySource = (
  bytes: Uint8Array | undefined,
  prepare: DatabaseSource['prepare']
): DatabaseSource => ({
  check: noChange,
  open: () =>
    bytes === undefined ? new Database(':memory:') : openCopy(bytes),
  prepare,
  snapshot: () => bytes,
});

const fileSource = ({
  prepare,
  url,
}: StoreDatabaseOptions): DatabaseSource => ({
  check: () => {
    if (existsSync(url)) {
      withExistingFile(url, noChange);
      return;
    }
    assertCanCreateIn(dirname(url));
  },
  open: () => openWritableFile(url),
  prepare,
  snapshot: () =>
    existsSync(url)
      ? withExistingFile(url, (client) => client.serialize())
      : undefined,
});

const openSource = ({ open, prepare }: DatabaseSource): Database => {
  const client = open();
  try {
    client.run('PRAGMA foreign_keys = ON');
    prepare(client);
    return client;
  } catch (error) {
    client.close();
    throw error;
  }
};

const createDatabase = (source: DatabaseSource): StoreDatabase => {
  let client: Database | undefined;
  let closed = false;

  return {
    check: () => {
      if (client === undefined) {
        source.check();
        return;
      }
      client.query('SELECT 1').get();
    },
    close: () => {
      client?.close();
      client = undefined;
      closed = true;
    },
    // A database in use is already set up, so its copy is too.
    fork: () =>
      createDatabase(
        client === undefined
          ? memorySource(source.snapshot(), source.prepare)
          : memorySource(client.serialize(), noChange)
      ),
    open: () => {
      if (closed) {
        throw new InternalError('Drizzle store connection is closed');
      }
      try {
        client ??= openSource(source);
      } catch (error) {
        throw lockTimeoutError(error) ?? error;
      }
      return client;
    },
  };
};

export const createStoreDatabase = (
  options: StoreDatabaseOptions
): StoreDatabase =>
  createDatabase(
    isInMemory(options.url)
      ? memorySource(undefined, options.prepare)
      : fileSource(options)
  );
