# @ontrails/drizzle

Drizzle adapter for Trails stores. Use this package to bind a backend-agnostic `store(...)` definition from `@ontrails/store` to a concrete Drizzle runtime.

## Usage

```typescript
import { store } from '@ontrails/store';
import { connectDrizzle } from '@ontrails/drizzle';

const definition = store({
  gists: {
    schema: gistSchema,
    primaryKey: 'id',
    generated: ['id', 'createdAt', 'updatedAt'],
  },
});

export const db = connectDrizzle(definition, {
  id: 'db.main',
  url: ':memory:',
});
```

## When the database is created

`connectDrizzle()` opens its database on the first query. That query creates the file, the schema and any `seed` rows. Creating the resource only checks that the path is usable, and changes nothing on disk. A problem with the schema or the seed rows therefore surfaces on the first query.

## Shared database files

When another connection holds a lock, a store call waits up to 5 seconds. If the lock is still held, an accessor call fails with a retryable `TimeoutError`, and `query()` throws: the same `TimeoutError` while it opens the database, or the driver's `SQLITE_BUSY` error once it is open. SQLite calls are synchronous, so the wait blocks the whole process: timers and other requests stop, and a lock held by another connection in the same process cannot be released until the call gives up. Keep write transactions short, and use one connection per process for a database file.

## Dry run

A dry run works on an in-memory copy of the database, so reads see real rows plus the changes staged so far, and the file stays as it is. The copy covers the table accessors and the `query()` handle. When there is no file yet, the dry run starts from the schema and `seed` rows, and creates none. The whole database is copied into memory, so expect a dry run of a large one to be slow.

Every trail that writes only through resources like this one gains `--dry-run` with no declaration. If you replace the resource's `create`, return a connection that its original `create` opened. A dry run of any other connection is refused. `connectReadOnlyDrizzle()` marks its resource `access: 'readonly'`, so it never blocks a trail from offering a dry run.

See [Dry Run](../../docs/guides/resources.md#dry-run) for the contract.

## Installation

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact @ontrails/store@0.9.0 @ontrails/drizzle@0.9.0 zod
```

## Migration

<!-- warden-ignore-next-line -->
This package replaces the old `@ontrails/store/drizzle` subpath.

<!-- warden-ignore-next-line -->
- Before: `import { connectDrizzle } from '@ontrails/store/drizzle'`
- After: `import { connectDrizzle } from '@ontrails/drizzle'`
