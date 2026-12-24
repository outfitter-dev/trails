<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/store` exports

Every name the package exports, by import path. See the [API reference](../../api-reference.md) for the other packages, and the [package source](../../../packages/store) for full types.

## `@ontrails/store`

### `@ontrails/store` functions

| Name | Call | Description |
| --- | --- | --- |
| [`store`](../../../packages/store/src/store.ts) | `store(tables, options?): StoreDefinition<TTables>` | Declare a backend-agnostic store definition from entity schemas and persistence metadata. |

### `@ontrails/store` values

| Name | Kind | Description |
| --- | --- | --- |
| [`crudAccessorExpectations`](../../../packages/store/src/crud-doctrine.ts) | constant | The store accessor each CRUD operation prefers, and its fallback. |
| [`crudOperations`](../../../packages/store/src/crud-doctrine.ts) | constant | The CRUD operations in their canonical order. |
| [`versionFieldName`](../../../packages/store/src/store.ts) | `'version'` | Name of the framework-managed version column used by versioned tables for optimistic concurrency control. |

### `@ontrails/store` types

| Name | Description |
| --- | --- |
| [`AnyStoreDefinition`](../../../packages/store/src/types.ts) | Structural view of any normalized store definition. |
| [`AnyStoreTable`](../../../packages/store/src/types.ts) | Structural view of any normalized store table. |
| [`CrudAccessorExpectation`](../../../packages/store/src/crud-doctrine.ts) | |
| [`CrudOperation`](../../../packages/store/src/crud-doctrine.ts) | |
| [`EntityOf`](../../../packages/store/src/types.ts) | Full entity type represented by one store table. |
| [`FiltersOf`](../../../packages/store/src/types.ts) | Typed filter shape for list operations. |
| [`FixtureInputOf`](../../../packages/store/src/types.ts) | Fixture seed input accepted for one table. |
| [`FixtureOf`](../../../packages/store/src/types.ts) | Normalized fixture row available on one table. |
| [`FixturesOfInput`](../../../packages/store/src/types.ts) | Preserve fixtures when present, otherwise normalize to an empty tuple. |
| [`GeneratedFieldsOfInput`](../../../packages/store/src/types.ts) | Preserve generated fields when present, otherwise normalize to an empty tuple. |
| [`GeneratedKeysOf`](../../../packages/store/src/types.ts) | Server-managed fields for one store table. |
| [`IdentityFieldOfInput`](../../../packages/store/src/types.ts) | Preserve the authored identity field. |
| [`IdentityOf`](../../../packages/store/src/types.ts) | Identity field name for one store entity. |
| [`IndexFieldsOfInput`](../../../packages/store/src/types.ts) | Backward-compatible alias for code that still uses the SQL-shaped name. |
| [`IndexedFieldsOfInput`](../../../packages/store/src/types.ts) | Preserve indexed fields when present, otherwise normalize to an empty tuple. |
| [`InsertOf`](../../../packages/store/src/types.ts) | Insert shape: entity minus generated fields, with defaulted fields optional. |
| [`ReadOnlyStoreConnection`](../../../packages/store/src/types.ts) | Connection shape exposed by a read-only bound store. |
| [`ReadOnlyStoreTableAccessor`](../../../packages/store/src/types.ts) | Read-only table operations that every bound store must expose. |
| [`ReferencesOfInput`](../../../packages/store/src/types.ts) | Preserve references when present, otherwise normalize to an empty object. |
| [`StoreAccessMode`](../../../packages/store/src/types.ts) | Access mode for a bound store connection or resource. |
| [`StoreAccessor`](../../../packages/store/src/types.ts) | Backend-agnostic writable operations layered on top of the read contract. |
| [`StoreAdapterOptions`](../../../packages/store/src/types.ts) | Shared adapter options every store backend accepts. |
| [`StoreConnection`](../../../packages/store/src/types.ts) | Backend-agnostic connection shape exposed by a writable bound store. |
| [`StoreDefinition`](../../../packages/store/src/types.ts) | Full store definition returned by `store(...)`. |
| [`StoreFieldKey`](../../../packages/store/src/types.ts) | String field names available on a store-backed entity schema. |
| [`StoreFixtureInput`](../../../packages/store/src/types.ts) | Seed row accepted for one table fixture. |
| [`StoreFixtureRow`](../../../packages/store/src/types.ts) | Normalized fixture row after schema validation and default application. |
| [`StoreIdentifierOf`](../../../packages/store/src/types.ts) | Shared identifier type for read/write accessors. |
| [`StoreKind`](../../../packages/store/src/types.ts) | Backend-agnostic persistence shapes that an adapter can interpret. |
| [`StoreListOptions`](../../../packages/store/src/types.ts) | Common pagination controls for store list operations. |
| [`StoreMockSeed`](../../../packages/store/src/types.ts) | Optional fixture overrides used when building a mock store connection. |
| [`StoreObjectSchema`](../../../packages/store/src/types.ts) | Object schema accepted by the store definition layer. |
| [`StoreOptions`](../../../packages/store/src/types.ts) | Store-level options applied to the authored definition. |
| [`StoreSearchDefinition`](../../../packages/store/src/types.ts) | Adapter-owned search metadata. |
| [`StoreTable`](../../../packages/store/src/types.ts) | Generated store table contract derived from authored metadata. |
| [`StoreTableAccessor`](../../../packages/store/src/types.ts) | Tabular writable operations layered on top of the backend-agnostic contract. |
| [`StoreTableConnection`](../../../packages/store/src/types.ts) | Tabular connection shape exposed by adapters that distinguish insert and patch operations from the generalized `upsert` contract. |
| [`StoreTableInput`](../../../packages/store/src/types.ts) | Authored metadata for one store entity. |
| [`StoreTableSignals`](../../../packages/store/src/types.ts) | Change signals derived from one store entity definition. |
| [`StoreTablesInput`](../../../packages/store/src/types.ts) | Record of authored tables passed to `store(...)`. |
| [`UpdateOf`](../../../packages/store/src/types.ts) | Update shape: partial insert minus the primary key (immutable identifier). |
| [`UpsertOf`](../../../packages/store/src/types.ts) | Upsert shape: entity payload with generated fields remaining optional. |

## `@ontrails/store/adapter-support`

### `@ontrails/store/adapter-support` functions

| Name | Call | Description |
| --- | --- | --- |
| [`bindStoreDefinition`](../../../packages/store/src/adapter-support.ts) | `bindStoreDefinition(definition, scope): TStore` | Bind the derived signals of a store definition to a resource scope. |
| [`composeStoreSignalId`](../../../packages/store/src/adapter-support.ts) | `composeStoreSignalId(scope, tableName, change): string` | |
| [`createStoreTableSignals`](../../../packages/store/src/adapter-support.ts) | `createStoreTableSignals(tableName, payload): StoreTableSignals<TPayload>` | |
| [`isValidResourceId`](../../../packages/store/src/adapter-support.ts) | `isValidResourceId(resourceId): boolean` | Verifies that a resource id is safe to compose into a scoped signal id. |

### `@ontrails/store/adapter-support` types

| Name | Description |
| --- | --- |
| [`StoreSignalChange`](../../../packages/store/src/adapter-support.ts) | |

## `@ontrails/store/jsonfile`

### `@ontrails/store/jsonfile` functions

| Name | Call | Description |
| --- | --- | --- |
| [`connectJsonFile`](../../../packages/store/src/jsonfile/runtime.ts) | `connectJsonFile(definition, options): Promise<JsonFileConnection<TStore['tables']>>` | Connect to a JSON-file-backed store. |
| [`jsonFile`](../../../packages/store/src/jsonfile/runtime.ts) | `jsonFile(definition, options): JsonFileStoreResource<TStore['tables']>` | Create a JSON-file-backed store resource. |
| [`store`](../../../packages/store/src/jsonfile/runtime.ts) | `store(definition, options): JsonFileStoreResource<TStore['tables']>` | Create a JSON-file-backed store resource. |

### `@ontrails/store/jsonfile` types

| Name | Description |
| --- | --- |
| [`JsonFileConnection`](../../../packages/store/src/jsonfile/types.ts) | Connection shape: one StoreAccessor per table name. |
| [`JsonFileStoreOptions`](../../../packages/store/src/jsonfile/types.ts) | Options for creating a jsonfile store. |
| [`JsonFileStoreResource`](../../../packages/store/src/jsonfile/types.ts) | Resource type for a jsonfile store. |

## `@ontrails/store/testing`

### `@ontrails/store/testing` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createStoreAccessorContractCases`](../../../packages/store/src/testing.ts) | `createStoreAccessorContractCases(options): readonly StoreAccessorContractCase[]` | Shared contract cases for backend-agnostic writable store accessors. |

### `@ontrails/store/testing` types

| Name | Description |
| --- | --- |
| [`StoreAccessorContractCase`](../../../packages/store/src/testing.ts) | |
| [`StoreAccessorContractOptions`](../../../packages/store/src/testing.ts) | |
| [`StoreAccessorContractSubject`](../../../packages/store/src/testing.ts) | |

## `@ontrails/store/trails`

### `@ontrails/store/trails` functions

| Name | Call | Description |
| --- | --- | --- |
| [`crud`](../../../packages/store/src/trails/crud.ts) | `crud(table, resource, options?): CrudTrails<TTable>` | Produce the standard CRUD trail tuple for one normalized store table. |
| [`reconcile`](../../../packages/store/src/trails/reconcile.ts) | `reconcile(options): Trail<UpsertOf<TTable>, EntityOf<TTable>>` | Produce one trail that retries a versioned upsert with a conflict strategy when the incoming entity is stale. |
| [`sync`](../../../packages/store/src/trails/sync.ts) | `sync(options): Trail<IdentityInputOf<TSourceTable>, EntityOf<TTargetTable>>` | Produce one trail that reads one source entity and writes the transformed result into a target store resource. |

### `@ontrails/store/trails` values

| Name | Kind | Description |
| --- | --- | --- |
| [`crudAccessorExpectations`](../../../packages/store/src/crud-doctrine.ts) | constant | The store accessor each CRUD operation prefers, and its fallback. |
| [`crudOperations`](../../../packages/store/src/crud-doctrine.ts) | constant | The CRUD operations in their canonical order. |

### `@ontrails/store/trails` types

| Name | Description |
| --- | --- |
| [`CrudAccessorExpectation`](../../../packages/store/src/crud-doctrine.ts) | |
| [`CrudImplementationOverrides`](../../../packages/store/src/trails/crud.ts) | |
| [`CrudOperation`](../../../packages/store/src/crud-doctrine.ts) | |
| [`CrudOptions`](../../../packages/store/src/trails/crud.ts) | |
| [`CrudTrails`](../../../packages/store/src/trails/crud.ts) | |
| [`ReconcileConflict`](../../../packages/store/src/trails/reconcile.ts) | |
| [`ReconcileOptions`](../../../packages/store/src/trails/reconcile.ts) | |
| [`ReconcileStrategy`](../../../packages/store/src/trails/reconcile.ts) | |
| [`SyncEndpoint`](../../../packages/store/src/trails/sync.ts) | |
| [`SyncOptions`](../../../packages/store/src/trails/sync.ts) | |
| [`SyncTransform`](../../../packages/store/src/trails/sync.ts) | |
| [`TableEntity`](../../../packages/store/src/trails/utils.ts) | The entity type produced by `createTableEntity` for a given store table. |
