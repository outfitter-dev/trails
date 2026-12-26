import type { Resource } from '@ontrails/core';
import type {
  AnyStoreDefinition,
  ReadOnlyStoreConnection,
  StoreAccessMode,
  StoreAdapterOptions,
  StoreMockSeed,
  StoreTableConnection,
} from '@ontrails/store';
import type { BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';
import type { AnySQLiteTable } from 'drizzle-orm/sqlite-core';

/** Drizzle SQLite tables for a store definition, keyed by table name. */
export type DrizzleStoreSchema<TStore extends AnyStoreDefinition> = {
  readonly [TName in keyof TStore['tables']]: AnySQLiteTable<{
    name: Extract<TName, string>;
  }>;
};

/** Drizzle database and tables passed to a connection's `query` callback. */
export interface DrizzleQueryContext<TStore extends AnyStoreDefinition> {
  readonly drizzle: BunSQLiteDatabase<DrizzleStoreSchema<TStore>>;
  readonly tables: DrizzleStoreSchema<TStore>;
}

/**
 * Options accepted by the Drizzle store adapter.
 *
 * Extends {@link StoreAdapterOptions} with drizzle-specific fields. The
 * read-only vs writable distinction is enforced by the factory that consumes
 * these options, not by the options type itself.
 */
export interface DrizzleStoreOptions<
  TDef extends AnyStoreDefinition = AnyStoreDefinition,
> extends StoreAdapterOptions<TDef> {
  /** Path to the SQLite database file. Use `":memory:"` for ephemeral runs. */
  readonly url: string;
  /**
   * Optional fixture overrides applied when the writable runtime database is
   * first created.
   *
   * Mirrors {@link StoreAdapterOptions.mockSeed} but for the `create`
   * (runtime) path: when supplied, the adapter seeds these rows into the
   * writable database right after its schema, on first use. Use this for
   * demo/dogfood apps that want commands and examples to find pre-loaded
   * entities on a fresh `:memory:` boot. Defaults to `undefined` — runtime
   * databases are not auto-seeded from `table.fixtures`.
   *
   * Has no effect on the read-only adapter, which receives runtime data
   * from disk rather than from fixtures.
   */
  readonly seed?: StoreMockSeed<TDef>;
}

/** Read-only store accessors for each table, plus direct Drizzle queries. */
export type ReadOnlyDrizzleStoreConnection<TStore extends AnyStoreDefinition> =
  ReadOnlyStoreConnection<TStore> & {
    query<TResult>(
      run: (ctx: DrizzleQueryContext<TStore>) => TResult | Promise<TResult>
    ): Promise<Awaited<TResult>>;
  };

/** Read-write store accessors for each table, plus direct Drizzle queries. */
export type DrizzleStoreConnection<TStore extends AnyStoreDefinition> =
  StoreTableConnection<TStore> & ReadOnlyDrizzleStoreConnection<TStore>;

export interface DrizzleStoreResourceShape<
  TStore extends AnyStoreDefinition,
  TConnection,
  TAccess extends StoreAccessMode,
> {
  readonly access: TAccess;
  readonly signals?: TStore['signals'] | undefined;
  readonly store: TStore;
  readonly tables: DrizzleStoreSchema<TStore>;
  from(ctx: Parameters<Resource<TConnection>['from']>[0]): TConnection;
  readonly kind: 'resource';
}

/** Resource that opens a Drizzle-backed store and exposes its definition. */
export type DrizzleStoreResource<
  TStore extends AnyStoreDefinition,
  TConnection,
  TAccess extends StoreAccessMode,
> = Resource<TConnection> &
  DrizzleStoreResourceShape<TStore, TConnection, TAccess>;
