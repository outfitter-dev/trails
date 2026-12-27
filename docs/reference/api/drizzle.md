<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/drizzle` exports

Drizzle SQLite adapter for Trails stores, with typed and read-only bindings.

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
