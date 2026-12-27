---
description: Keep an app's records in a typed store backed by a SQLite file, derive the create, read, update, delete and list trails, test them without touching the file, and change the schema later.
---

# Stores

At the end of this guide your app keeps a log of climbs in a SQLite file. It has commands to create, read, update, delete and list them, all derived from one schema, and tests that never touch the file.

A store is a set of tables you describe with Zod schemas. Binding it to a backend gives you a [resource](resources.md) with typed read and write methods, a test mock and a dry run, so you write none of those by hand. Use one for records you list and look up. For a single file, a cache or an API client, a [plain resource](resources.md) is simpler.

You need the app from [Getting Started](../start/getting-started.md). You do not need a database server: Bun includes SQLite. Add the store and its SQLite binding, and keep the database out of Git:

```bash
bun add --exact @ontrails/store@0.9.0 @ontrails/drizzle@0.9.0
echo 'logbook.sqlite*' >> .gitignore
```

## Describe the table and bind it

Create `src/resources/ascents.ts`:

```typescript
import { connectDrizzle } from '@ontrails/drizzle';
import { store } from '@ontrails/store';
import { z } from 'zod';

export const ascentSchema = z.object({
  climbedOn: z.iso.date().describe('Date of the climb, such as 2026-07-04'),
  id: z.string(),
  party: z.number().int().positive().describe('Number of climbers'),
  peakId: z.string().describe('Short name of the peak, such as "rainier"'),
});

export const logbook = store({
  ascents: {
    generated: ['id'],
    identity: 'id',
    indexed: ['peakId'],
    schema: ascentSchema,
  },
});

export const logbookStore = connectDrizzle(logbook, {
  description: 'Climbs, kept in logbook.sqlite in the working directory',
  id: 'logbook.store',
  mockSeed: {
    ascents: [
      { climbedOn: '2026-07-04', id: 'first', party: 3, peakId: 'rainier' },
    ],
  },
  url: 'logbook.sqlite',
});
```

`store()` describes the table and opens nothing:

- `schema` is the whole record, as a trail returns it.
- `identity` names the key field.
- `generated` lists fields the caller does not send. Here the store makes the `id`.
- `indexed` adds a database index for a field you filter by.

`connectDrizzle()` makes the resource. `url` is the database file, relative to where the command runs, or `':memory:'` for one that disappears when the process ends. `mockSeed` holds the rows your tests start with.

Fields can be strings, numbers, booleans, dates, enums, arrays and objects. Arrays and objects are saved as JSON. Give a field that may be empty a default, such as `z.string().default('')`. `.nullable().default(null)` works too, but the derived commands have no flag for a nullable field. Do not use `.optional()`: SQLite saves the missing value as `null`, and then every read of that row fails.

## Derive the trails

Create `src/trails/ascents.ts`:

```typescript
import { crud } from '@ontrails/store/trails';

import { logbook, logbookStore } from '../resources/ascents.js';

export const [create, read, update, remove, list] = crud(
  logbook.tables.ascents,
  logbookStore,
  { permit: 'public', permits: { delete: { scopes: ['ascent:delete'] } } }
);
```

`crud()` returns five [trails](../lexicon.md#trail), always in this order, with IDs from `ascents.create` to `ascents.list`. `permit: 'public'` lets anyone call them. `permits` makes an exception for delete, which needs a scope. Leave that out and [Warden](warden.md) reports an error, because a trail that destroys data must not be public.

Register both modules in `src/app.ts`, beside the ones you already pass to `topo()`:

```typescript
import * as logbook from './resources/ascents.js';
import * as ascents from './trails/ascents.js';

export const app = topo('my-app', hello, peak, ascents, logbook);
```

## Try it

```bash
bun bin/cli.ts ascents create --climbed-on 2026-08-01 --party 2 --peak-id whitney
```

```text
{
  "climbedOn": "2026-08-01",
  "id": "01a2b3a2-6bca-7564-98a1-313882b33707",
  "party": 2,
  "peakId": "whitney"
}
```

The first query created `logbook.sqlite`. Use your own `id` in these:

```bash
bun bin/cli.ts ascents list --peak-id whitney
bun bin/cli.ts ascents update 01a2b3a2-6bca-7564-98a1-313882b33707 --party 4
bun bin/cli.ts ascents delete 01a2b3a2-6bca-7564-98a1-313882b33707 --permit '{"id":"me","scopes":["ascent:delete"]}'
```

`list` takes a flag for each field and returns the records that match exactly. `update` changes only the fields you pass. `delete` prints `undefined`, and it succeeds even when no record has that ID. Without the [permit](../lexicon.md#permit) it stops with `Error: No permit provided` and exit code 4.

The schema guards the input. `--climbed-on tomorrow` gives `Error: climbedOn: Invalid ISO date`, and nothing is saved. Add `--dry-run` to a write to see its result without saving it.

## Use the store in your own trail

The bound store is a resource, so any trail can declare it. Add this to `src/trails/ascents.ts`, and import `Result` and `trail` from `@ontrails/core` and `z` from `zod`:

```typescript
export const summary = trail('ascents.summary', {
  args: ['peakId'],
  description: 'Count the climbs of a peak and the people on them',
  examples: [
    {
      expected: { climbers: 3, climbs: 1 },
      input: { peakId: 'rainier' },
      name: 'One climb by three people',
    },
  ],
  implementation: async (input, ctx) => {
    const { ascents } = logbookStore.from(ctx);
    const found = await ascents.list({ peakId: input.peakId });
    const climbers = found.reduce((total, climb) => total + climb.party, 0);
    return Result.ok({ climbers, climbs: found.length });
  },
  input: z.object({ peakId: z.string().describe('Short name of the peak') }),
  intent: 'read',
  output: z.object({ climbers: z.number(), climbs: z.number() }),
  resources: [logbookStore],
});
```

```text
$ bun bin/cli.ts ascents summary whitney
{
  "climbers": 4,
  "climbs": 1
}
```

A table has `get(id)`, `list(filters, { limit, offset })`, `upsert(record)` and `remove(id)`. The Drizzle and D1 bindings add `insert(record)` and `update(id, changes)`. For anything those cannot express, Drizzle also has [`query()`](../../packages/store/README.md#queries-the-accessors-cannot-express).

These methods throw when the database refuses, for example on a duplicate key. The trails from `crud()` turn that into a proper error. In your own trail, [catch it](troubleshooting.md#internal-error-from-a-drizzle-store), or the caller sees only `Internal error`.

## Test it

The example on `ascents.summary` is already a test. It passes because the generated test file uses the resource's mock: a fresh database in memory that holds the `mockSeed` rows.

To test several steps together, create `__tests__/ascents.test.ts` with a [scenario](testing.md):

```typescript
import { ref, scenario } from '@ontrails/testing';

import { app } from '../src/app.js';
import { create, list, read } from '../src/trails/ascents.js';

scenario('Record a climb and find it again', app, [
  {
    as: 'climb',
    compose: create,
    expectedMatch: { party: 2 },
    input: { climbedOn: '2026-08-01', party: 2, peakId: 'whitney' },
  },
  {
    compose: read,
    expectedMatch: { peakId: 'whitney' },
    input: { id: ref('climb.id') },
  },
  {
    compose: list,
    expected: [
      { climbedOn: '2026-07-04', id: 'first', party: 3, peakId: 'rainier' },
    ],
    input: { peakId: 'rainier' },
  },
]);
```

Run `bun test`:

```text
 14 pass
 0 fail
```

The `id` changes on every run, so the first two steps check only the fields you know. The tests use the mock, so they never read or change `logbook.sqlite`. To check, run `bun bin/cli.ts ascents list` before and after the tests: the records are the same.

Compile and commit the [lock](../lexicon.md#trailslock), and then run `bunx trails warden`. It passes with one warning, `orphaned-signal`. Every table announces its changes as [signals](signals.md), and nothing in your app listens yet. You can leave the warning, or add a trail that consumes one. If you came here from [Permits](permits.md), Warden also shows the `pending-force` warning from that guide, and asks whether a scope that only one trail uses is a typo.

## Change the schema later

The Drizzle binding creates tables and indexes that are missing. It never alters a table that exists, and it does not check that the table still matches your schema. That part is yours. For each change, decide what happens to the rows you have:

| Change to the schema | What an existing database does | What to do |
| --- | --- | --- |
| Add a table, or index an existing field | The table or index is created on the next query | Nothing |
| Add a field | Writes fail. Reads fail, or return the column's own name as its value | Add the column first |
| Remove a required field | Writes fail, because the old column must have a value | Drop the column |
| Narrow a field, such as a higher minimum | Reads fail on any row that no longer fits | Update those rows first |

The command shows each failure as `Error: Internal error`.

For example, to record the route, add `route: z.string().default('')` to `ascentSchema`. Before you run the app again, add the column, with a value for the rows you have:

```bash
bun -e "import { Database } from 'bun:sqlite'; new Database('logbook.sqlite').run('ALTER TABLE ascents ADD COLUMN route TEXT NOT NULL DEFAULT \\'\\'')"
```

Existing records now have `"route": ""`, and `ascents create` has a `--route` flag. The scenario's last step compares whole records, so add `route: ''` to what it expects.

Use the column type that matches the field. Strings, dates, enums, arrays and objects are `TEXT` columns. Booleans and `.int()` numbers are `INTEGER`, and other numbers are `REAL`.

Copy the file before you change data you care about. If you do not need the data, delete the file and the store makes a new one. For a tool that writes migrations, [export the Drizzle tables](../../packages/store/README.md#schema-export-for-external-tooling).

Your tests cannot catch a missing column, because the mock always starts with a new database. Run a command against a copy of the real file before you release.

The trails changed too, so compile the lock again. If callers depend on the old shape, see [`Topo contains 1 breaking change(s)`](troubleshooting.md#topo-contains-1-breaking-changes).

## Use JSON files instead

For a small tool on one machine, `jsonFile()` keeps each table in a readable file, such as `data/ascents.json`, and needs only `@ontrails/store`:

```typescript
import { jsonFile } from '@ontrails/store/jsonfile';

export const logbookStore = jsonFile(logbook, {
  dir: './data',
  id: 'logbook.store',
  mockSeed: {
    ascents: [
      { climbedOn: '2026-07-04', id: 'first', party: 3, peakId: 'rainier' },
    ],
  },
});
```

It creates the directory. Keep the `mockSeed` rows, because the tests above read them. The rest of this guide works with it, with these differences:

- It reads a table into memory and writes the whole file on every change. Use it from one process at a time.
- It has `upsert()` but no `insert()` or `update()`. Warden warns about that for `crud()` trails, and `ascents create` prints a log line before the record.
- There are no columns to add. An old record without a new required field stays as it is, and a read then fails with `Output validation failed`. Edit the file, or give the field a default.

## When something goes wrong

- **`Error: Internal error`** The database refused something, and Trails does not show callers the reason. [Troubleshooting](troubleshooting.md#internal-error-from-a-drizzle-store) shows how to print it. Look for a missing directory, which the store does not create, a duplicate key, or a [schema change](#change-the-schema-later).
- **The derived `ascents.create` example fails in `bun test`.** The table has `fixtures`. `crud()` turns them into an example that expects the fixture's own `id`, which a new record does not get. Move the rows to `mockSeed` on the binding.
- **`uses unsupported schema type`** A field has a type that SQLite has no column for, such as a union. Use one of the types [listed above](#describe-the-table-and-bind-it).
- **`Topo validation failed with …`** A trail uses the store and `src/app.ts` does not register it. Import the module from `src/resources/`.

For anything else, see [Troubleshooting](troubleshooting.md).

## Where to go next

- [`@ontrails/store`](../../packages/store/README.md) covers versioned records, references between tables, change signals, read-only access and writing your own binding.
- [`@ontrails/drizzle`](../../adapters/drizzle/README.md) covers when the database is created and what a dry run copies.
- [Packlist](../../examples/packlist/README.md) is a complete app built on a store.

Where this comes from: `packages/store/src/store.ts`, `trails/crud.ts` and `jsonfile/`, `packages/core/src/trails/derive-trail.ts`, `adapters/drizzle/src/runtime.ts` and `schema.ts`, and their tests.
