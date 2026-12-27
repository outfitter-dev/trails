import {
  InternalError,
  resource,
  Result,
  ValidationError,
} from '@ontrails/core';
import type { Resource, TrailContext } from '@ontrails/core';
import { bindStoreDefinition } from '@ontrails/store/adapter-support';
import type {
  AnyStoreDefinition,
  AnyStoreTable,
  StoreAccessMode,
  StoreTableAccessor,
} from '@ontrails/store';
import type { PgTable } from 'drizzle-orm/pg-core';

import type { GenerateIdentity } from '../entities.js';
import { definedTables } from '../fields.js';
import { bindWritableAccessorSignals } from '../signals.js';
import { createReadOnlyAccessor, createWritableAccessor } from './accessor.js';
import type { TableSource } from './accessor.js';
import {
  rejectEmptyConnection,
  checkConnection,
  createMissingSchema,
  createPostgresHandle,
} from './database.js';
import type { PostgresHandle } from './database.js';
import { mapConnectionError } from './errors.js';
import { createMemoryAccessors, refuseMockQuery } from './mock.js';
import { derivePostgresTables } from './schema.js';
import type {
  PostgresQueryContext,
  PostgresStoreConnection,
  PostgresStoreOptions,
  PostgresStoreResource,
  PostgresStoreSchema,
  ReadOnlyPostgresStoreConnection,
  ReadOnlyPostgresStoreOptions,
} from './types.js';

const defaultResourceId = 'store';
const defaultGenerateIdentity: GenerateIdentity = () => crypto.randomUUID();
const connectionHandles = new WeakMap<object, PostgresHandle>();

type RunQuery<TStore extends AnyStoreDefinition> = <TResult>(
  run: (ctx: PostgresQueryContext<TStore>) => TResult | Promise<TResult>
) => Promise<TResult>;

/** A connection holds one accessor for each table, next to `query`. */
const buildConnection = <TConnection extends object>(
  definition: AnyStoreDefinition,
  query: unknown,
  accessorFor: (table: AnyStoreTable) => unknown
): TConnection => {
  const connection = { query };
  for (const table of definedTables(definition)) {
    Object.defineProperty(connection, table.name, {
      enumerable: true,
      value: accessorFor(table),
    });
  }
  return Object.freeze(connection) as TConnection;
};

const tableSource = (
  definition: AnyStoreTable,
  tables: PostgresStoreSchema<AnyStoreDefinition>,
  handle: PostgresHandle
): TableSource<AnyStoreTable> => ({
  definition,
  open: handle.open,
  table: tables[definition.name] as PgTable,
});

const bindSignals = <TStore extends AnyStoreDefinition>(
  definition: TStore,
  connection: PostgresStoreConnection<TStore>,
  fire: TrailContext['fire']
): PostgresStoreConnection<TStore> =>
  fire === undefined
    ? connection
    : buildConnection(definition, connection.query, (table) =>
        bindWritableAccessorSignals(
          table,
          connection[
            table.name as keyof typeof connection
          ] as StoreTableAccessor<AnyStoreTable>,
          fire
        )
      );

const buildResourceShape = <
  TStore extends AnyStoreDefinition,
  TConnection,
  TAccess extends StoreAccessMode,
>(
  value: Resource<TConnection>,
  store: TStore,
  tables: PostgresStoreSchema<TStore>,
  access: TAccess,
  from: (ctx: TrailContext) => TConnection
): PostgresStoreResource<TStore, TConnection, TAccess> =>
  Object.freeze({
    ...value,
    access,
    from,
    role: 'store' as const,
    ...(access === 'readwrite' ? { signals: store.signals } : {}),
    store,
    tables,
  });

const checkHealth = async (
  connection: object
): Promise<Result<{ readonly ok: true }, Error>> => {
  const handle = connectionHandles.get(connection);
  if (handle === undefined) {
    return Result.err(
      new InternalError(
        'Drizzle store connection is missing its Postgres client'
      )
    );
  }
  try {
    await checkConnection(handle);
    return Result.ok({ ok: true });
  } catch (error) {
    return Result.err(mapConnectionError(error));
  }
};

const closeConnection = async (connection: object): Promise<void> => {
  await connectionHandles.get(connection)?.close();
};

/**
 * Bind a store definition to a writable Postgres resource.
 *
 * The connection opens on the first query. The resource ends it when it is
 * disposed. The mock keeps rows in memory and needs no server.
 *
 * @example
 * ```ts
 * const db = connectPostgres(definition, {
 *   connection: process.env['DATABASE_URL'] ?? '',
 * });
 * ```
 */
export const connectPostgres = <const TStore extends AnyStoreDefinition>(
  definition: TStore,
  options: PostgresStoreOptions<TStore>
): PostgresStoreResource<
  TStore,
  PostgresStoreConnection<TStore>,
  'readwrite'
> => {
  if (options.seed !== undefined && options.autoCreate !== true) {
    throw new ValidationError(
      'The Postgres store option "seed" needs "autoCreate: true"'
    );
  }
  const scope = options.id ?? defaultResourceId;
  const store = bindStoreDefinition(definition, scope) as TStore;
  const tables = derivePostgresTables(store);
  const generateIdentity = options.generateIdentity ?? defaultGenerateIdentity;

  const value = resource<PostgresStoreConnection<TStore>>(scope, {
    create: () => {
      const invalid = rejectEmptyConnection(options.connection);
      if (invalid !== undefined) {
        return Result.err(invalid);
      }
      const handle = createPostgresHandle({
        connection: options.connection,
        tables,
        ...(options.autoCreate === true
          ? {
              prepare: createMissingSchema(
                store,
                tables,
                options.seed,
                generateIdentity
              ),
            }
          : {}),
      });
      const query: RunQuery<TStore> = async (run) =>
        await run({
          drizzle:
            (await handle.open()) as unknown as PostgresQueryContext<TStore>['drizzle'],
          tables,
        });
      const connection = buildConnection<PostgresStoreConnection<TStore>>(
        store,
        query,
        (table) =>
          createWritableAccessor(
            tableSource(table, tables, handle),
            generateIdentity
          )
      );
      connectionHandles.set(connection, handle);
      return Result.ok(connection);
    },
    description:
      options.description ??
      'Postgres-backed writable store bound from an @ontrails/store definition.',
    dispose: closeConnection,
    health: checkHealth,
    meta: options.meta,
    mock: () => {
      const accessors = createMemoryAccessors(
        store,
        options.mockSeed,
        generateIdentity
      );
      return buildConnection<PostgresStoreConnection<TStore>>(
        store,
        refuseMockQuery,
        (table) => accessors.get(table.name)
      );
    },
  });

  return buildResourceShape(value, store, tables, 'readwrite', (ctx) =>
    bindSignals(store, value.from(ctx), ctx.fire)
  );
};

/**
 * Bind a store definition to a read-only Postgres resource.
 *
 * It has no write methods, and `query` runs in a read-only transaction. Give
 * it a database role that can only read when the limit must also hold for
 * code that opens its own connection.
 */
export const connectReadOnlyPostgres = <
  const TStore extends AnyStoreDefinition,
>(
  definition: TStore,
  options: ReadOnlyPostgresStoreOptions<TStore>
): PostgresStoreResource<
  TStore,
  ReadOnlyPostgresStoreConnection<TStore>,
  'readonly'
> => {
  const scope = options.id ?? defaultResourceId;
  const store = bindStoreDefinition(definition, scope) as TStore;
  const tables = derivePostgresTables(store);

  const value = resource<ReadOnlyPostgresStoreConnection<TStore>>(scope, {
    access: 'readonly',
    create: () => {
      const invalid = rejectEmptyConnection(options.connection);
      if (invalid !== undefined) {
        return Result.err(invalid);
      }
      const handle = createPostgresHandle({
        connection: options.connection,
        tables,
      });
      const query: RunQuery<TStore> = async (run) => {
        const db = await handle.open();
        return await db.transaction(
          async (tx) =>
            await run({
              drizzle: tx as unknown as PostgresQueryContext<TStore>['drizzle'],
              tables,
            }),
          { accessMode: 'read only' }
        );
      };
      const connection = buildConnection<
        ReadOnlyPostgresStoreConnection<TStore>
      >(store, query, (table) =>
        createReadOnlyAccessor(tableSource(table, tables, handle))
      );
      connectionHandles.set(connection, handle);
      return Result.ok(connection);
    },
    description:
      options.description ??
      'Postgres-backed read-only store bound from an @ontrails/store definition.',
    dispose: closeConnection,
    health: checkHealth,
    meta: options.meta,
    mock: () => {
      const accessors = createMemoryAccessors(
        store,
        options.mockSeed,
        defaultGenerateIdentity
      );
      return buildConnection<ReadOnlyPostgresStoreConnection<TStore>>(
        store,
        refuseMockQuery,
        (table) => {
          const accessor = accessors.get(table.name);
          return Object.freeze({ get: accessor?.get, list: accessor?.list });
        }
      );
    },
  });

  return buildResourceShape(value, store, tables, 'readonly', (ctx) =>
    value.from(ctx)
  );
};
