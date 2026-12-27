# @ontrails/store

Describe an app's records once, as Zod schemas, and get typed persistence from that description. `store(...)` declares the tables and opens nothing. A binding turns the declaration into a [resource](../../docs/guides/resources.md) that trails can use.

The [Stores guide](../../docs/guides/stores.md) builds one from start to finish: declare a table, bind it, derive the CRUD trails, test with the mock, and change the schema later. This page covers what the guide leaves out.

| Import | What it is for |
| --- | --- |
| `@ontrails/store` | `store()` and its types |
| `@ontrails/store/jsonfile` | `jsonFile()`, a binding that keeps each table in a JSON file |
| `@ontrails/store/trails` | `crud()`, `sync()` and `reconcile()` |
| `@ontrails/store/testing` | contract tests for a binding you write |
| `@ontrails/store/adapter-support` | signal and stored-row helpers for a binding you write |

[`@ontrails/drizzle`](../../adapters/drizzle/README.md) is a separate package that binds a store to SQLite or Postgres.

## Installation

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact @ontrails/store@0.9.0 zod
```

## Declare more than one table

```typescript
import { store } from '@ontrails/store';

export const definition = store({
  gists: {
    schema: gistSchema,
    identity: 'id',
    generated: ['id', 'createdAt', 'updatedAt'],
    indexed: ['ownerId', 'createdAt'],
    versioned: true,
  },
  files: {
    schema: fileSchema,
    identity: 'id',
    generated: ['id'],
    references: { gistId: 'gists' },
  },
});
```

`references` names the table a field points to. `versioned: true` adds a `version` field that the store maintains. From each table the store derives an insert, an update and a fixture schema. The [API reference](../../docs/reference/api-reference.md#ontrailsstore) lists them.

The examples below use a bound store called `db`, with the ID `db.main`.

## Typed accessors

Every writable table on a bound connection has the same four methods, whatever the backend:

```typescript
const conn = db.from(ctx);

const created = await conn.gists.upsert({
  ownerId: 'matt',
  description: 'Hello, Trails',
});

const found = await conn.gists.get(created.id);
const page = await conn.gists.list(
  { ownerId: 'matt' },
  { limit: 20, offset: 0 }
);
const updated = await conn.gists.upsert({
  description: 'Updated description',
  id: created.id,
  ownerId: 'matt',
});
const removed = await conn.gists.remove(created.id);
```

Types are derived from the Zod schema:

- `upsert()` uses the fixture/entity shape with generated fields optional
- `get()` returns `Entity | null`
- `list()` accepts typed partial filters and pagination options
- `versioned: true` adds a framework-managed `version` field to returned entities and lets `upsert()` accept an expected `version` for optimistic concurrency

Tabular adapters such as `@ontrails/drizzle`, and the D1 store in `@ontrails/cloudflare/d1`, also expose `insert()` and `update()` as convenience methods for a create that must not replace a row and for a change to some of its fields.

## Change signals

Each table also derives typed change signals from the same schema:

```typescript
const createdHandle = definition.tables.gists.signals.created;
const updatedHandle = definition.tables.gists.signals.updated;
const removedHandle = definition.tables.gists.signals.removed;
```

These pre-bind handles preserve payload shape, but the canonical signal id materializes only when an adapter binds the store to a resource. The bound form is always `resource:table.change`. With the Drizzle binding, use its adapter-specific `db.store` handle:

```typescript
const created = db.store.tables.gists.signals.created;

created.id;
// "db.main:gists.created"
```

The JSON file binding exposes bound signals through the resource's optional `signals` array, not a `db.store` property or typed per-table handles. Look up the scoped id and handle an absent result:

```typescript
const created = db.signals?.find(
  (signal) => signal.id === 'db.main:gists.created'
);

if (created !== undefined) {
  created.id;
  // "db.main:gists.created"
}
```

For typed `on:` declarations, use the definition's pre-bind handle. Topo assembly resolves it to the scoped signal when the definition is bound once in that topo:

```typescript
const onCreated = trail('gist.created', {
  input: gistSchema,
  on: [definition.tables.gists.signals.created],
  implementation: (input) => Result.ok(input),
});
```

Writable bindings fire those canonical scoped signals automatically when you access the resource through `db.from(ctx)` inside a trail context.

For JSON-file resources, `upsert()` emits `created` for a new entity and `updated` when the persisted entity changes. `remove()` emits `removed` with the deleted entity. Failed writes, unchanged upserts, and missing removals emit nothing. Version increments count as changes.

Emission is awaited after persistence and outside the table's write lock, so consumers can write to the same table. A thrown emission error is logged on a best-effort basis; neither emission nor diagnostic failures mask the successful write. Raw `connectJsonFile()` connections and contexts without `ctx.fire` remain silent.

See [Store Signal Identity Migration](../../docs/migration/store-signal-identity.md) when updating existing `on:` clauses, topo graph fixtures, or custom resource wrappers from bare ids to scoped ids.

## Dry run

The JSON file and SQLite bindings support dry run, so CRUD trails and any other trail that writes only through a store show `--dry-run` with no declaration. A dry run reads real rows, sees its own changes, and keeps them to itself. The JSON file binding works on a copy of its rows. `@ontrails/drizzle` works on an [in-memory copy of the database](../../adapters/drizzle/README.md#dry-run). Its [Postgres binding](../../adapters/drizzle/README.md#postgres) has no dry run.

Neither one creates its file when the resource is created. The JSON file binding writes a table's file on its first change, and `connectDrizzle()` creates its database on the first query.

Two store definitions in one process can open the same JSON file table. They share its rows, and each fills defaults and reads dates by its own schema. An update leaves the saved text of a date it does not set as it was, so a time zone offset survives. Connecting throws a `ConflictError` when they disagree on the identity field, the generated fields, versioning or the identity generator.

An adapter you write supports dry run when its resource defines `dryRun`. See [Dry Run](../../docs/guides/resources.md#dry-run).

## Trail factories

`@ontrails/store/trails` derives trails from a store table and its bound resource: `crud()` returns create, read, update, delete, and list trails, `sync()` copies one source entity into a target table (without the source's `version`; a `version` that a `transform` returns is the version it expects of the target), and `reconcile()` upserts a versioned entity with conflict recovery. See the [API reference](../../docs/reference/api-reference.md) for their options.

## Fixtures and mocks

Rows for tests can live in two places. `mockSeed` on the binding fills that binding's mock. `fixtures` on a table belong to the declaration, so they feed the mock of every binding:

```typescript
export const db = store({
  gists: {
    schema: gistSchema,
    identity: 'id',
    generated: ['id', 'createdAt', 'updatedAt'],
    fixtures: [{ id: 'g_1', ownerId: 'matt', description: 'Seed gist' }],
  },
});
```

Every fixture needs its identity field. `crud()` also turns fixtures into trail examples. `testAll(app)` runs them against the mock, which starts with the same fixtures. An example leaves out the values that only the store knows, such as a generated ID or a version. When callers choose the ID, the `create` example uses one that no fixture has.

The derived `delete` answers `{ deleted: true }`. An ID that no record has is not an error, and answers `{ deleted: false }`.

## Read-only bindings

Use the Drizzle adapter's read-only binding when a trail should inspect persisted state without exposing writes:

```typescript
import { connectReadOnlyDrizzle } from '@ontrails/drizzle';

const analytics = connectReadOnlyDrizzle(definition, {
  id: 'analytics.db',
  url: './data/analytics.sqlite',
});
```

Read-only bindings expose `get()`, `list()`, and `query()`, but not `upsert()`, `remove()`, `insert()`, or `update()`. The resource is `access: 'readonly'`.

## Queries the accessors cannot express

Complex queries use the adapter-native query builder through `query()`:

```typescript
const conn = db.from(ctx);

const rows = await conn.query(({ drizzle, tables }) =>
  drizzle.select().from(tables.gists)
);
```

The JSON file binding has no `query()`.

## Tables that already exist

No binding changes data that is already stored when you change a schema. The JSON file and D1 bindings save whole records, so they have no columns to add. D1 fills in the default of a field that an older record lacks. The JSON file binding returns the record as it was saved. The SQLite and Postgres bindings have a column for each field, and never alter a table that exists. Calls on a table that lacks a column fail until you add it. See [When a table already exists](../../adapters/drizzle/README.md#when-a-table-already-exists).

## Schema export for external tooling

If you need the raw derived Drizzle tables for tooling such as `drizzle-kit`, read them from the bound resource's `tables` field:

```typescript
import { connectDrizzle } from '@ontrails/drizzle';
import { store } from '@ontrails/store';

const definition = store({
  gists: {
    schema: gistSchema,
    identity: 'id',
    generated: ['id', 'createdAt', 'updatedAt'],
  },
});

const db = connectDrizzle(definition, { url: ':memory:' });
const schema = db.tables;
```

## Accessor contract testing

Adapters can reuse the shared writable-accessor contract tests from `@ontrails/store/testing`:

```typescript
import { createStoreAccessorContractCases } from '@ontrails/store/testing';
```

That helper provides reusable cases for the baseline `get()`, `list()`, `upsert()`, and `remove()` behavior so adapter suites only need to wrap them with their normal `test(...)` calls and add backend-specific coverage on top. A versioned table adds a case for an expected version on a missing row. Pass `partialInput` to add a case for updates that leave fields out.

`createSavedValueContractCases(connect)` checks that the store runs a schema's transforms once, on the values a write supplies, and never on a value it already saved. `connect` returns an accessor over an empty table of `savedValueStore`, which the subpath also exports. These cases need `insert` and `update`.

## Adapter Support Subpath

Adapter authors who bind a `store(...)` definition to a concrete backend should import helpers from `@ontrails/store/adapter-support`:

```typescript
import { bindStoreDefinition } from '@ontrails/store/adapter-support';
```

The subpath owns `bindStoreDefinition`, `createStoreTableSignals`, `composeStoreSignalId`, `isValidResourceId`, `mergeStoredEntity`, `readStoredEntity`, `reviveStoredDates`, `StoredEntityResult`, and `StoreSignalChange`.

Parse the values a write supplies with the table's schemas, and never parse a stored row with them: that would run each transform again. `readStoredEntity(table.schema, row)` turns a stored row back into the entity that was saved. It brings back dates that JSON turned into text, fills in the defaults of fields added later, and checks the result. Where a union has transforms in its branches and a stored value fits several of them, the value is kept as it was saved. `mergeStoredEntity(table.schema, entity, supplied)` puts new values on top of a stored entity and transforms only those. `reviveStoredDates(table.schema, value)` only brings back dates. The root package stays focused on backend-agnostic store contracts.

## Migration

The Drizzle binding now lives in `@ontrails/drizzle`.

<!-- warden-ignore-next-line -->
- Replace `import { ... } from '@ontrails/store/drizzle'` with `import { ... } from '@ontrails/drizzle'`
- Keep backend-agnostic store declarations on `@ontrails/store`
