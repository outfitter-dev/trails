import type { Resource } from '@ontrails/core';
import type {
  AnyStoreDefinition,
  ReadOnlyStoreConnection,
  StoreAccessMode,
  StoreAdapterOptions,
  StoreMockSeed,
  StoreTableConnection,
} from '@ontrails/store';
import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { AnyPgTable, PgDatabase } from 'drizzle-orm/pg-core';
import type { Client, Pool } from 'pg';

/** Drizzle Postgres tables for a store definition, keyed by table name. */
export type PostgresStoreSchema<TStore extends AnyStoreDefinition> = {
  readonly [TName in keyof TStore['tables']]: AnyPgTable<{
    name: Extract<TName, string>;
  }>;
};

/** The `pg` pool or connected client that a store runs its queries on. */
export type PostgresClient = Client | Pool;

/** Drizzle database over node-postgres, or one of its transactions. */
export type PostgresDatabase<
  TStore extends AnyStoreDefinition = AnyStoreDefinition,
> = PgDatabase<NodePgQueryResultHKT, PostgresStoreSchema<TStore>>;

/** Drizzle database and tables passed to a connection's `query` callback. */
export interface PostgresQueryContext<TStore extends AnyStoreDefinition> {
  readonly drizzle: PostgresDatabase<TStore>;
  readonly tables: PostgresStoreSchema<TStore>;
}

/** Options for {@link connectReadOnlyPostgres}. */
export interface ReadOnlyPostgresStoreOptions<
  TDef extends AnyStoreDefinition = AnyStoreDefinition,
> extends StoreAdapterOptions<TDef> {
  /**
   * A connection string, or a function that returns a `pg` pool or a connected
   * client.
   *
   * A string opens a pool. The function runs once, on the first query. Either
   * way the store owns the result, and ends it when the resource is disposed.
   */
  readonly connection:
    | string
    | (() => PostgresClient | Promise<PostgresClient>);
}

/** Options for {@link connectPostgres}. */
export interface PostgresStoreOptions<
  TDef extends AnyStoreDefinition = AnyStoreDefinition,
> extends ReadOnlyPostgresStoreOptions<TDef> {
  /**
   * Create missing tables and indexes on the first query. For development and
   * tests. Defaults to false: apply {@link renderPostgresSchemaSql} or your own
   * migrations instead.
   */
  readonly autoCreate?: boolean | undefined;
  /**
   * Makes the value of a generated text ID. Defaults to `crypto.randomUUID()`.
   */
  readonly generateIdentity?: (() => string) | undefined;
  /**
   * Rows for a table that is empty when the store first uses the database.
   * Requires `autoCreate: true`.
   */
  readonly seed?: StoreMockSeed<TDef> | undefined;
}

/** Read-only store accessors for each table, plus direct Drizzle queries. */
export type ReadOnlyPostgresStoreConnection<TStore extends AnyStoreDefinition> =
  ReadOnlyStoreConnection<TStore> & {
    query<TResult>(
      run: (ctx: PostgresQueryContext<TStore>) => TResult | Promise<TResult>
    ): Promise<TResult>;
  };

/** Read-write store accessors for each table, plus direct Drizzle queries. */
export type PostgresStoreConnection<TStore extends AnyStoreDefinition> =
  StoreTableConnection<TStore> & ReadOnlyPostgresStoreConnection<TStore>;

/** Resource that opens a Postgres-backed store and exposes its definition. */
export type PostgresStoreResource<
  TStore extends AnyStoreDefinition,
  TConnection,
  TAccess extends StoreAccessMode,
> = Resource<TConnection> & {
  readonly access: TAccess;
  readonly signals?: TStore['signals'] | undefined;
  readonly store: TStore;
  readonly tables: PostgresStoreSchema<TStore>;
};
