# @ontrails/store

Schema-derived persistence for Trails.

The root package owns the backend-agnostic `store(...)` declaration. External adapter packages such as `@ontrails/drizzle` bind that declaration to a concrete runtime, and first-party built-ins such as `@ontrails/store/jsonfile` live as opt-in subpaths on the same package.

## The two layers

### 1. Declare the store contract

```typescript
import { store } from '@ontrails/store';

export const db = store({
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

This declaration is pure metadata:

- full entity schema
- insert schema
- update schema
- fixture schema
- derived change-signal handles (`table.signals.created|updated|removed`)
- identity field
- generated-field metadata
- optional framework-managed version tracking
- indexed markers
- references

No database connection is opened here. The returned value is the durable authored source of truth.

### 2. Bind it to a concrete runtime

```typescript
import { store } from '@ontrails/store';
import { connectDrizzle } from '@ontrails/drizzle';

const definition = store({
  gists: {
    schema: gistSchema,
    identity: 'id',
    generated: ['id', 'createdAt', 'updatedAt'],
  },
});

export const db = connectDrizzle(definition, {
  id: 'db.main',
  url: ':memory:',
});
```

The bound store is a resource. Use it directly in trails:

```typescript
export const list = trail('gist.list', {
  resources: [db],
  intent: 'read',
  implementation: async (_input, ctx) => {
    const conn = db.from(ctx);
    const gists = await conn.gists.list();
    return Result.ok(gists);
  },
});
```

### Built-in local backend

For a zero-extra-package local backend, use the first-party JSON file binding:

```typescript
import { store } from '@ontrails/store';
import { jsonFile } from '@ontrails/store/jsonfile';

const definition = store({
  gists: {
    schema: gistSchema,
    identity: 'id',
    generated: ['id', 'createdAt', 'updatedAt'],
  },
});

export const db = jsonFile(definition, {
  dir: './data',
  id: 'db.main',
});
```

## Typed accessors

Every writable table on a bound connection exposes the backend-agnostic accessor contract:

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

Each normalized table also derives typed change signals from the same schema:

```typescript
const createdHandle = definition.tables.gists.signals.created;
const updatedHandle = definition.tables.gists.signals.updated;
const removedHandle = definition.tables.gists.signals.removed;
```

These pre-bind handles preserve payload shape, but the canonical signal id materializes only when an adapter binds the store to a resource. The bound form is always `resource:table.change`. With the Drizzle binding above, use its adapter-specific `db.store` handle:

```typescript
const created = db.store.tables.gists.signals.created;

created.id;
// "db.main:gists.created"
```

The JSON-file binding above exposes bound signals through the resource's optional `signals` array, not a `db.store` property or typed per-table handles. Look up the scoped id and handle an absent result:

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

## Adapter Support Subpath

Adapter authors who bind a `store(...)` definition to a concrete backend should import signal-binding helpers from `@ontrails/store/adapter-support`:

```typescript
import { bindStoreDefinition } from '@ontrails/store/adapter-support';
```

The subpath owns `bindStoreDefinition`, `createStoreTableSignals`, `composeStoreSignalId`, `isValidResourceId`, `reviveStoredDates`, and `StoreSignalChange`. An adapter that stores entities as JSON calls `reviveStoredDates(table.schema, value)` on each stored row, so `z.date()` fields come back as dates. The root package stays focused on backend-agnostic store contracts.

Writable bindings fire those canonical scoped signals automatically when you access the resource through `db.from(ctx)` inside a trail context.

For JSON-file resources, `upsert()` emits `created` for a new entity and `updated` when the persisted entity changes. `remove()` emits `removed` with the deleted entity. Failed writes, unchanged upserts, and missing removals emit nothing. Version increments count as changes.

Emission is awaited after persistence and outside the table's write lock, so consumers can write to the same table. A thrown emission error is logged on a best-effort basis; neither emission nor diagnostic failures mask the successful write. Raw `connectJsonFile()` connections and contexts without `ctx.fire` remain silent.

See [Store Signal Identity Migration](../../docs/migration/store-signal-identity.md) when updating existing `on:` clauses, topo graph fixtures, or custom resource wrappers from bare ids to scoped ids.

Tabular adapters such as `@ontrails/drizzle` also expose `insert()` and `update()` as convenience methods when the backend natively distinguishes create and patch operations.

## Dry run

Both first-party bindings support dry run, so CRUD trails and any other trail that writes only through a store show `--dry-run` with no declaration. A dry run reads real rows, sees its own changes, and keeps them to itself. The JSON file binding works on a copy of its rows. `@ontrails/drizzle` works on an [in-memory copy of the database](../../adapters/drizzle/README.md#dry-run).

Neither one creates its file when the resource is created. The JSON file binding writes a table's file on its first change, and `connectDrizzle()` creates its database on the first query.

An adapter you write supports dry run when its resource defines `dryRun`. See [Dry Run](../../docs/guides/resources.md#dry-run).

## Trail factories

`@ontrails/store/trails` derives trails from a store table and its bound resource: `crud()` returns create, read, update, delete, and list trails, `sync()` copies one source entity into a target table (without the source's `version`; a `version` that a `transform` returns is the version it expects of the target), and `reconcile()` upserts a versioned entity with conflict recovery. See the [API reference](../../docs/reference/api-reference.md) for their options.

## Fixtures and mocks

Fixtures belong on the root definition:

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

When an adapter binds the store, those fixtures feed the resource mock automatically. Adapter options can also add or override seed data for tests.

That means `testAll(app)` can auto-resolve adapter-bound store resources without extra ceremony, as long as the resource is registered in the topo.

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

## Accessor contract testing

Adapters can reuse the shared writable-accessor contract tests from `@ontrails/store/testing`:

```typescript
import { createStoreAccessorContractCases } from '@ontrails/store/testing';
```

That helper provides reusable cases for the baseline `get()`, `list()`, `upsert()`, and `remove()` behavior so adapter suites only need to wrap them with their normal `test(...)` calls and add backend-specific coverage on top. A versioned table adds a case for an expected version on a missing row. Pass `partialInput` to add a case for updates that leave fields out.

## Drizzle escape hatch

Complex queries use the adapter-native query builder through `query()`:

```typescript
const conn = db.from(ctx);

const rows = await conn.query(({ drizzle, tables }) =>
  drizzle.select().from(tables.gists)
);
```

This keeps the default happy path derived and typed, while still giving you full access to the underlying adapter when the CRUD accessors are not enough.

## Adapter binding

`@ontrails/drizzle` keeps the durable `store(...)` declaration in `@ontrails/store` and binds it to a concrete runtime:

```typescript
import { connectDrizzle, connectReadOnlyDrizzle } from '@ontrails/drizzle';
import { store } from '@ontrails/store';

const definition = store({
  gists: {
    schema: gistSchema,
    identity: 'id',
    generated: ['id', 'createdAt', 'updatedAt'],
  },
});

export const writable = connectDrizzle(definition, { url: ':memory:' });

export const readonly = connectReadOnlyDrizzle(definition, {
  url: './data/gists.sqlite',
});
```

The root package still owns the authored persistence model; adapter packages render that model into runnable resources.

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

## Installation

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact @ontrails/store@0.9.0 zod
```

Add Drizzle only when you want the external SQLite/ORM adapter:

```bash
bun add --exact @ontrails/drizzle@0.9.0
```

## Migration

The Drizzle binding now lives in `@ontrails/drizzle`.

<!-- warden-ignore-next-line -->
- Replace `import { ... } from '@ontrails/store/drizzle'` with `import { ... } from '@ontrails/drizzle'`
- Keep backend-agnostic store declarations on `@ontrails/store`
