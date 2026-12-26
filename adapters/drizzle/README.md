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

The directory must exist. Tables and indexes that are missing are created, and a table that exists is never altered. See [Change the schema later](../../docs/guides/stores.md#change-the-schema-later).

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
