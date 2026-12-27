import type { EventEmitter } from 'node:events';

import { InternalError, ValidationError } from '@ontrails/core';
import type { AnyStoreDefinition, StoreMockSeed } from '@ontrails/store';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgTable } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';

import { applyGeneratedInsertFields } from '../entities.js';
import type { GenerateIdentity } from '../entities.js';
import { collectFixtures, topologicalTableOrder } from '../seeds.js';
import { advanceCountedKey } from './accessor.js';
import { mapConnectionError } from './errors.js';
import { derivePostgresSchemaStatements, isCountedKey } from './schema.js';
import type {
  PostgresClient,
  PostgresDatabase,
  PostgresStoreSchema,
  ReadOnlyPostgresStoreOptions,
} from './types.js';

/** A server that never answers must not hold a call forever. */
const CONNECTION_TIMEOUT_MS = 10_000;

/** Any number works, as long as every process uses the same one. */
const SETUP_LOCK_KEY = 7_872_457;

/** A Postgres connection that is opened the first time it is used. */
export interface PostgresHandle {
  readonly open: () => Promise<PostgresDatabase>;
  readonly close: () => Promise<void>;
}

const openClient = async (
  connection: ReadOnlyPostgresStoreOptions['connection']
): Promise<PostgresClient> => {
  const client =
    typeof connection === 'string'
      ? new Pool({
          connectionString: connection,
          connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
        })
      : await connection();
  // Without a listener, a connection that drops while idle ends the process.
  // The pool replaces it, and a query on a lost client reports its own error.
  const events: EventEmitter = client;
  events.on('error', (error: Error) => {
    console.warn(`[drizzle] idle Postgres connection failed: ${error.message}`);
  });
  return client;
};

/** Open the connection, and run `prepare` once, on the first call. */
export const createPostgresHandle = (options: {
  readonly connection: ReadOnlyPostgresStoreOptions['connection'];
  readonly prepare?: (db: PostgresDatabase) => Promise<void>;
  readonly tables: PostgresStoreSchema<AnyStoreDefinition>;
}): PostgresHandle => {
  let client: Promise<PostgresClient> | undefined;
  let ready: Promise<PostgresDatabase> | undefined;
  let closed = false;

  const openOnce = async (): Promise<PostgresClient> => {
    client ??= openClient(options.connection);
    try {
      return await client;
    } catch (error) {
      client = undefined;
      throw error;
    }
  };

  const connect = async (): Promise<PostgresDatabase> => {
    const db = drizzle({
      client: await openOnce(),
      schema: options.tables as Record<string, unknown>,
    }) as unknown as PostgresDatabase;
    await options.prepare?.(db);
    return db;
  };

  return {
    close: async () => {
      closed = true;
      const open = client;
      client = undefined;
      ready = undefined;
      const [opened] = await Promise.allSettled([open]);
      if (opened.status === 'fulfilled') {
        await opened.value?.end();
      }
    },
    open: async () => {
      if (closed) {
        throw new InternalError('Drizzle store connection is closed');
      }
      ready ??= connect();
      const current = ready;
      try {
        return await current;
      } catch (error) {
        // Let the next call try again.
        if (ready === current) {
          ready = undefined;
        }
        throw mapConnectionError(error);
      }
    },
  };
};

export const checkConnection = async (
  handle: PostgresHandle
): Promise<void> => {
  const db = await handle.open();
  await db.execute(sql`SELECT 1`);
};

const seedEmptyTables = async <TStore extends AnyStoreDefinition>(
  db: PostgresDatabase,
  definition: TStore,
  tables: PostgresStoreSchema<TStore>,
  seed: StoreMockSeed<TStore>,
  generateIdentity: GenerateIdentity
): Promise<void> => {
  const rowsByTable = collectFixtures(definition, seed);
  for (const tableName of topologicalTableOrder(definition)) {
    const definitionTable = definition.tables[tableName];
    const table = tables[tableName] as PgTable | undefined;
    // Only the rows named in `seed`, not the table's own test fixtures.
    const rows =
      seed[tableName] === undefined ? [] : (rowsByTable.get(tableName) ?? []);
    if (definitionTable === undefined || table === undefined) {
      continue;
    }
    if (rows.length === 0 || (await db.$count(table)) > 0) {
      continue;
    }
    for (const row of rows) {
      if (
        isCountedKey(definitionTable) &&
        (row as Record<string, unknown>)[definitionTable.primaryKey] ===
          undefined
      ) {
        await advanceCountedKey(db, definitionTable, table);
      }
      await db
        .insert(table)
        .values(
          applyGeneratedInsertFields(
            definitionTable,
            row as Record<string, unknown>,
            generateIdentity
          )
        );
    }
  }
};

/**
 * Create missing tables and indexes, then seed the tables that are empty.
 *
 * `CREATE TABLE IF NOT EXISTS` fails when two connections run it at once, so
 * processes that start together take turns.
 */
export const createMissingSchema =
  <TStore extends AnyStoreDefinition>(
    definition: TStore,
    tables: PostgresStoreSchema<TStore>,
    seed: StoreMockSeed<TStore> | undefined,
    generateIdentity: GenerateIdentity
  ) =>
  async (db: PostgresDatabase): Promise<void> => {
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(${sql.raw(String(SETUP_LOCK_KEY))})`
      );
      for (const statement of derivePostgresSchemaStatements(definition)) {
        await tx.execute(sql.raw(statement));
      }
      if (seed !== undefined) {
        await seedEmptyTables(tx, definition, tables, seed, generateIdentity);
      }
    });
  };

/** `pg` reads an empty string as "use the defaults", which is another server. */
export const rejectEmptyConnection = (
  connection: ReadOnlyPostgresStoreOptions['connection']
): ValidationError | undefined =>
  typeof connection === 'string' && connection.trim() === ''
    ? new ValidationError(
        'The Postgres connection string is empty. Check the environment variable it comes from.'
      )
    : undefined;
