# @ontrails/drizzle

Keeps a [store](../../packages/store/README.md) in SQLite or Postgres, through [Drizzle](https://orm.drizzle.team). The SQLite binding uses the one that comes with Bun, so there is no server to run. The [Postgres binding](#postgres) is a subpath of its own.

The [Stores guide](../../docs/guides/stores.md) shows the whole task: declare a table, bind it, derive the trails, test them and change the schema later.

## Installation

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact @ontrails/store@0.9.0 @ontrails/drizzle@0.9.0 zod
```

## Usage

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
  url: './data/gists.sqlite',
});
```

`url` is a file path or `':memory:'`. `connectReadOnlyDrizzle()` takes the same definition and offers [reads only](../../packages/store/README.md#read-only-bindings).

## When the database is created

`connectDrizzle()` opens its database on the first query. That query creates the file, the schema and any `seed` rows. Creating the resource only checks that the path is usable, and changes nothing on disk. A problem with the schema or the seed rows therefore surfaces on the first query.

The directory must exist. Tables and indexes that are missing are created.

## When a table already exists

The SQLite binding never alters a table that exists. After you add a field to the schema, add its column yourself, for example with `ALTER TABLE` through `query()` or with a tool such as `drizzle-kit`. Until then, every accessor call on that table fails with a `ValidationError` that names the missing columns. Other tables keep working. The store looks again whenever the database's schema changes, so it needs no restart after the migration. It creates an index on the new column the next time it opens the database.

`query()` has no such check. SQLite reads a quoted name that matches no column as text, so a query on a missing column can return the column's name as its value. Migrate before you read.

The check covers missing columns only. It does not compare column types or constraints. [Change the schema later](../../docs/guides/stores.md#change-the-schema-later) shows what to do for each kind of change. The [Postgres binding](#postgres) has no check of its own, and Postgres reports a missing column.

## SQLite errors

The accessors of the SQLite binding throw these errors. Their messages can name a table or a column, and hold no SQL or row data.

| Error | Cause |
| --- | --- |
| `AlreadyExistsError` | The primary key or another unique value is already in the table |
| `ConflictError` | The expected version is stale, or `remove()` was called on a row that another row refers to |
| `ValidationError` | The input does not fit the schema, a foreign key or check constraint refused it, or the table lacks a column or requires a value that the schema does not have |
| `TimeoutError` | Another connection held a lock for too long |
| `InternalError` | Anything else, such as a stored row that no longer fits the schema |

A field that is `.optional()` is saved as `NULL` when it has no value, and is left out when the row is read. If the field is also `.nullable()`, it reads as `null`. A `NULL` in a field with a default reads as the default, but the row still holds `NULL`, so a `list()` filter on the default does not find it. When you add such a column, give the rows you have a value.

## Shared database files

When another connection holds a lock, a store call waits up to 5 seconds. If the lock is still held, an accessor call fails with a retryable `TimeoutError`, and `query()` throws: the same `TimeoutError` while it opens the database, or the driver's `SQLITE_BUSY` error once it is open. SQLite calls are synchronous, so the wait blocks the whole process: timers and other requests stop, and a lock held by another connection in the same process cannot be released until the call gives up. Keep write transactions short, and use one connection per process for a database file.

## Dry run

A dry run works on an in-memory copy of the database, so reads see real rows plus the changes staged so far, and the file stays as it is. The copy covers the table accessors and the `query()` handle. When there is no file yet, the dry run starts from the schema and `seed` rows, and creates none. The whole database is copied into memory, so expect a dry run of a large one to be slow.

Every trail that writes only through resources like this one gains `--dry-run` with no declaration. If you replace the resource's `create`, return a connection that its original `create` opened. A dry run of any other connection is refused. `connectReadOnlyDrizzle()` marks its resource `access: 'readonly'`, so it never blocks a trail from offering a dry run.

See [Dry Run](../../docs/guides/resources.md#dry-run) for the contract.

## Postgres

`@ontrails/drizzle/postgres` keeps the same store in Postgres, through [node-postgres](https://node-postgres.com) (`pg`). Install `pg` 8.16.3 or later next to the packages above:

```bash
bun add pg
```

```typescript
import { connectPostgres } from '@ontrails/drizzle/postgres';
import { store } from '@ontrails/store';

const definition = store({
  gists: {
    schema: gistSchema,
    identity: 'id',
    generated: ['id', 'createdAt', 'updatedAt'],
  },
});

export const db = connectPostgres(definition, {
  id: 'db.main',
  connection: process.env['DATABASE_URL'] ?? '',
});
```

`connection` is a connection string, which opens a pool, or a function that returns a `pg` pool with your own settings. The connection opens on the first query. The resource owns the pool either way, and ends it when it is disposed. An empty string is refused. So is a session whose `DateStyle` is not `ISO`, the Postgres default, because its dates cannot be read back.

`connectReadOnlyPostgres()` takes the same definition and offers reads only. Its `query()` runs in a read-only transaction.

### Apply the schema

By default the binding creates nothing. `renderPostgresSchemaSql(definition)` returns the SQL for the tables and indexes. Review it, save it as your first migration and apply it with the tool you use:

```typescript
import { renderPostgresSchemaSql } from '@ontrails/drizzle/postgres';
import { store } from '@ontrails/store';

const definition = store({
  gists: { schema: gistSchema, identity: 'id' },
});

await Bun.write(
  'migrations/0001_store.sql',
  renderPostgresSchemaSql(definition)
);
```

The SQL creates what is missing, and never alters a table that exists. Later changes need a migration of your own. Drizzle Kit can write them from [the tables that the resource exports](../../packages/store/README.md#schema-export-for-external-tooling).

For development and tests, `autoCreate: true` runs the same SQL on the first query. `seed` then fills each table that is still empty.

### How values are stored

| Schema | Column |
| --- | --- |
| `z.string()`, `z.enum()` | `text`, or a number column for an enum of numbers |
| `z.number().int()` | `bigint`, counted by Postgres when it is a generated identity |
| `z.number()` | `double precision` |
| `z.boolean()` | `boolean` |
| `z.date()` | `timestamp (3) with time zone` |
| `z.object()`, `z.array()` | `jsonb`, which does not keep the order of keys |

`list()` returns rows in the order of the identity field, so pages do not overlap.

### Postgres errors

| What happened | Error |
| --- | --- |
| The key exists | `AlreadyExistsError` |
| A reference points at nothing, or a row is still referenced | `ValidationError` |
| Postgres cancelled the statement: a lock or statement timeout, a deadlock | `TimeoutError`, retryable |
| The server is unreachable, went away or is full | `NetworkError`, retryable |
| A table or column is missing | `InternalError` that says to apply the schema |

The binding never retries a write that failed on the network, because the write may have been saved. `query()` throws the driver's own errors once the connection is open.

### Limits

- **Dry run:** a trail that uses this resource has no `--dry-run`. Postgres has no cheap private copy to run it on.
- **Mock:** the mock keeps rows in memory and checks references, so tests need no server. Its `query()` throws. Test a trail that uses `query()` against a real database.
- **Cloudflare Workers:** a Worker cannot use a connection again in a later request, and a Trails resource lives longer than one. The subpath imports nothing from Bun, but a resource over Hyperdrive is not supported yet.

### Test the binding

The contract tests in this package run against a real server when `TRAILS_TEST_POSTGRES_URL` is set, and are skipped without it. CI sets it. Each test uses a schema of its own and drops it.

```bash
docker run --rm -d -p 5432:5432 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17
TRAILS_TEST_POSTGRES_URL=postgres://postgres@localhost:5432/postgres bun test src/postgres
```

## Migration

<!-- warden-ignore-next-line -->
This package replaces the old `@ontrails/store/drizzle` subpath.

<!-- warden-ignore-next-line -->
- Before: `import { connectDrizzle } from '@ontrails/store/drizzle'`
- After: `import { connectDrizzle } from '@ontrails/drizzle'`
