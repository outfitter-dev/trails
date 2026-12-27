<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/drizzle` exports

Drizzle SQLite and Postgres adapters for Trails stores, with typed and read-only bindings.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../adapters/drizzle) for full types.

## `@ontrails/drizzle`

### `@ontrails/drizzle` functions

| Name | Call | Description |
| --- | --- | --- |
| [`connectDrizzle`](../../../adapters/drizzle/src/runtime.ts) | `connectDrizzle(definition, options)` | Bind a store definition to a Drizzle-backed SQLite resource. |
| [`connectReadOnlyDrizzle`](../../../adapters/drizzle/src/runtime.ts) | `connectReadOnlyDrizzle(definition, options)` | Bind a root store definition to a read-only Drizzle resource. |

### `@ontrails/drizzle` types

| Name | Description |
| --- | --- |
| [`DrizzleQueryContext`](../../../adapters/drizzle/src/types.ts) | Drizzle database and tables passed to a connection's `query` callback. |
| [`DrizzleStoreConnection`](../../../adapters/drizzle/src/types.ts) | Read-write store accessors for each table, plus direct Drizzle queries. |
| [`DrizzleStoreOptions`](../../../adapters/drizzle/src/types.ts) | Options accepted by the Drizzle store adapter. |
| [`DrizzleStoreResource`](../../../adapters/drizzle/src/types.ts) | Resource that opens a Drizzle-backed store and exposes its definition. |
| [`DrizzleStoreSchema`](../../../adapters/drizzle/src/types.ts) | Drizzle SQLite tables for a store definition, keyed by table name. |
| [`ReadOnlyDrizzleStoreConnection`](../../../adapters/drizzle/src/types.ts) | Read-only store accessors for each table, plus direct Drizzle queries. |

## `@ontrails/drizzle/postgres`

### `@ontrails/drizzle/postgres` functions

| Name | Call | Description |
| --- | --- | --- |
| [`connectPostgres`](../../../adapters/drizzle/src/postgres/resource.ts) | `connectPostgres(definition, options)` | Bind a store definition to a writable Postgres resource. |
| [`connectReadOnlyPostgres`](../../../adapters/drizzle/src/postgres/resource.ts) | `connectReadOnlyPostgres(definition, options)` | Bind a store definition to a read-only Postgres resource. |
| [`renderPostgresSchemaSql`](../../../adapters/drizzle/src/postgres/schema.ts) | `renderPostgresSchemaSql(definition): string` | Render the SQL that creates a store's tables and indexes, as a first migration to review and apply. |

### `@ontrails/drizzle/postgres` types

| Name | Description |
| --- | --- |
| [`PostgresClient`](../../../adapters/drizzle/src/postgres/types.ts) | The `pg` pool or connected client that a store runs its queries on. |
| [`PostgresDatabase`](../../../adapters/drizzle/src/postgres/types.ts) | Drizzle database over node-postgres, or one of its transactions. |
| [`PostgresQueryContext`](../../../adapters/drizzle/src/postgres/types.ts) | Drizzle database and tables passed to a connection's `query` callback. |
| [`PostgresStoreConnection`](../../../adapters/drizzle/src/postgres/types.ts) | Read-write store accessors for each table, plus direct Drizzle queries. |
| [`PostgresStoreOptions`](../../../adapters/drizzle/src/postgres/types.ts) | Options for `connectPostgres`. |
| [`PostgresStoreResource`](../../../adapters/drizzle/src/postgres/types.ts) | Resource that opens a Postgres-backed store and exposes its definition. |
| [`PostgresStoreSchema`](../../../adapters/drizzle/src/postgres/types.ts) | Drizzle Postgres tables for a store definition, keyed by table name. |
| [`ReadOnlyPostgresStoreConnection`](../../../adapters/drizzle/src/postgres/types.ts) | Read-only store accessors for each table, plus direct Drizzle queries. |
| [`ReadOnlyPostgresStoreOptions`](../../../adapters/drizzle/src/postgres/types.ts) | Options for `connectReadOnlyPostgres`. |
