# @ontrails/drizzle

Keeps a [store](../../packages/store/README.md) in SQLite, through [Drizzle](https://orm.drizzle.team). It uses the SQLite that comes with Bun, so there is no server to run.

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

A table that exists is never altered. After you add a field to the schema, add its column yourself, for example with `ALTER TABLE` through `query()` or with a tool such as `drizzle-kit`. Until then, every accessor call on that table fails with a `ValidationError` that names the missing columns. Other tables keep working. The store looks again whenever the database's schema changes, so it needs no restart after the migration. It creates an index on the new column the next time it opens the database.

`query()` has no such check. SQLite reads a quoted name that matches no column as text, so a query on a missing column can return the column's name as its value. Migrate before you read.

The check covers missing columns only. It does not compare column types or constraints. [Change the schema later](../../docs/guides/stores.md#change-the-schema-later) shows what to do for each kind of change.

## Errors

The accessors throw these errors. Their messages can name a table or a column, and hold no SQL or row data.

| Error | Cause |
| --- | --- |
| `AlreadyExistsError` | The primary key or another unique value is already in the table |
| `ConflictError` | The expected version is stale, or `remove()` was called on a row that another row refers to |
| `ValidationError` | The input does not fit the schema, a foreign key or check constraint refused it, or the table lacks a column or requires a value that the schema does not have |
| `TimeoutError` | Another connection held a lock for too long |
| `InternalError` | Anything else, such as a stored row that no longer fits the schema |

A field that is `.optional()` is saved as `NULL` when it has no value, and is left out when the row is read. If the field is also `.nullable()`, it reads as `null`.

## Shared database files

When another connection holds a lock, a store call waits up to 5 seconds. If the lock is still held, an accessor call fails with a retryable `TimeoutError`, and `query()` throws: the same `TimeoutError` while it opens the database, or the driver's `SQLITE_BUSY` error once it is open. SQLite calls are synchronous, so the wait blocks the whole process: timers and other requests stop, and a lock held by another connection in the same process cannot be released until the call gives up. Keep write transactions short, and use one connection per process for a database file.

## Dry run

A dry run works on an in-memory copy of the database, so reads see real rows plus the changes staged so far, and the file stays as it is. The copy covers the table accessors and the `query()` handle. When there is no file yet, the dry run starts from the schema and `seed` rows, and creates none. The whole database is copied into memory, so expect a dry run of a large one to be slow.

Every trail that writes only through resources like this one gains `--dry-run` with no declaration. If you replace the resource's `create`, return a connection that its original `create` opened. A dry run of any other connection is refused. `connectReadOnlyDrizzle()` marks its resource `access: 'readonly'`, so it never blocks a trail from offering a dry run.

See [Dry Run](../../docs/guides/resources.md#dry-run) for the contract.

## Migration

<!-- warden-ignore-next-line -->
This package replaces the old `@ontrails/store/drizzle` subpath.

<!-- warden-ignore-next-line -->
- Before: `import { connectDrizzle } from '@ontrails/store/drizzle'`
- After: `import { connectDrizzle } from '@ontrails/drizzle'`
