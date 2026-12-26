---
description: Declare a typed signal, fire it from one trail and consume it in another, check that it arrived, and see what happens when a consumer fails.
---

# Signals

At the end of this guide, adding a peak also writes a line in a journal. `peak.add` does not know about the journal. It fires a [signal](../lexicon.md#signal), and a second trail runs because it listens for that signal.

A signal is a named, typed notification. The trail that fires it is the producer, and a trail that runs because of it is a consumer. Use one when something else should react to a change and the producer does not need the answer. When it does need the answer, [compose](composing-trails.md) instead.

Signals travel inside one process. They are not stored, retried or sent anywhere. If the process stops, a signal it was delivering is gone. For work that must survive that, send it to a [queue](../../packages/queue/README.md).

You need the peaks app as [Composing trails](composing-trails.md) leaves it. If you skipped that page, the only trail you need is `peak.add` from [Resources](resources.md).

## Declare the signal

Create `src/signals/peak-added.ts`:

```typescript
import { signal } from '@ontrails/core';
import { z } from 'zod';

import { peakSchema } from '../resources/peaks.js';

export const peakAdded = signal('peak.added', {
  description: 'A peak was added to the list',
  payload: peakSchema.extend({ id: z.string() }),
});
```

The payload is a schema, so producers and consumers agree on its shape. Name a signal for what happened, in the past tense.

## Consume it

The journal needs somewhere to live. Create `src/resources/journal.ts`, which follows the same pattern as the peak store:

```typescript
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { Result, resource } from '@ontrails/core';
import { z } from 'zod';

const entriesSchema = z.array(z.string());

export interface Journal {
  readonly add: (entry: string) => void;
  readonly all: () => readonly string[];
}

const createMemoryJournal = (entries: readonly string[] = []): Journal => {
  const held = [...entries];
  return { add: (entry) => void held.push(entry), all: () => held };
};

const createFileJournal = (path: string): Journal => {
  const all = () =>
    existsSync(path)
      ? entriesSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
      : [];
  return {
    add: (entry) => writeFileSync(path, JSON.stringify([...all(), entry])),
    all,
  };
};

export const journalStore = resource('journal.store', {
  create: ({ cwd }) =>
    Result.ok(createFileJournal(join(cwd ?? '.', 'journal.json'))),
  description: 'What happened to the list, kept in journal.json',
  mock: () => createMemoryJournal(),
});
```

Now create `src/trails/journal.ts`, with one trail that writes an entry and one that reads them:

```typescript
import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

import { journalStore } from '../resources/journal.js';
import { peakAdded } from '../signals/peak-added.js';

export const record = trail('journal.record', {
  description: 'Write a journal entry for a new peak',
  examples: [
    {
      expected: { entry: 'Added Mount Shasta (4322 m)' },
      input: { elevationM: 4322, id: 'shasta', name: 'Mount Shasta' },
      name: 'New peak',
    },
  ],
  implementation: (input, ctx) => {
    const entry = `Added ${input.name} (${input.elevationM} m)`;
    journalStore.from(ctx).add(entry);
    return Result.ok({ entry });
  },
  input: peakAdded.payload,
  intent: 'write',
  on: [peakAdded],
  output: z.object({ entry: z.string() }),
  permit: 'public',
  resources: [journalStore],
  visibility: 'internal',
});

export const list = trail('journal.list', {
  description: 'List the journal entries, oldest first',
  examples: [{ expected: { entries: [] }, input: {}, name: 'Empty journal' }],
  implementation: (_input, ctx) =>
    Result.ok({ entries: [...journalStore.from(ctx).all()] }),
  input: z.object({}),
  intent: 'read',
  output: z.object({ entries: z.array(z.string()) }),
  resources: [journalStore],
});
```

`on: [peakAdded]` is what makes `journal.record` a consumer. Its input is the signal's payload, so it uses the payload schema as its `input`. It is still an ordinary trail with examples, a permit and resources. `visibility: 'internal'` keeps it off the command line, since only the signal should start it.

## Fire it

In `src/trails/peak.ts`, import the signal and change `peak.add`:

<!-- ropes-disable-next-line code-block-parse -->

```typescript
import { peakAdded } from '../signals/peak-added.js';

fires: [peakAdded],
implementation: async ({ id, ...peak }, ctx) => {
  const peaks = peakStore.from(ctx);
  if (peaks.all().has(id)) {
    return Result.err(
      new AlreadyExistsError(`A peak named "${id}" already exists`)
    );
  }
  peaks.put(id, peak);
  await ctx.fire?.(peakAdded, { id, ...peak });
  return Result.ok(peak);
},
```

`fires` declares the signal and `ctx.fire()` sends it. The implementation is now `async`. `ctx.fire` needs a [topo](../lexicon.md#topo) to find consumers in, and it is `undefined` when a test runs the implementation alone, which is why the call uses `?.`. If a trail must not succeed without firing, check for `ctx.fire` and return a `Result.err()`.

Fire after the change is made, so a consumer never hears about something that did not happen.

## Register everything and try it

The topo needs the signal, the new trails and the new resource. In `src/app.ts`:

```typescript
import * as journalResources from './resources/journal.js';
import * as signals from './signals/peak-added.js';
import * as journal from './trails/journal.js';

export const app = topo(
  'my-app',
  hello,
  peak,
  compare,
  journal,
  signals,
  peaks,
  journalResources
);
```

Pick a peak you have not added yet. If you already added Mount Shasta, delete `peaks.json` first.

```bash
bun bin/cli.ts peak add shasta --name "Mount Shasta" --elevation-m 4322
bun bin/cli.ts journal list
```

```text
{
  "elevationM": 4322,
  "name": "Mount Shasta"
}
{
  "entries": [
    "Added Mount Shasta (4322 m)"
  ]
}
```

The first command wrote the journal entry before it exited. Add `journal.json` to `.gitignore`, as you did with `peaks.json`. With `--dry-run`, the signal is [held](resources.md#dry-run) and the journal does not change.

## Test both ends

### Assert that a trail fires

Add `signals` to the first example on `peak.add`:

<!-- ropes-disable-next-line code-block-parse -->

```typescript
{
  expected: { elevationM: 4322, name: 'Mount Shasta' },
  input: { elevationM: 4322, id: 'shasta', name: 'Mount Shasta' },
  name: 'New peak',
  signals: [{ payloadMatch: { id: 'shasta' }, signal: peakAdded }],
},
```

If the trail stops firing, the example fails with `expected signal signal=peak.added … observed <none>`. Use `payload` for an exact match, and `times` when it should fire more than once. This checks the producer only. It records the signal and runs no consumer.

### Check that the consumer ran

Create `__tests__/journal.test.ts`. The first test follows a new peak into the journal. The second breaks the journal on purpose:

```typescript
import { expect, test } from 'bun:test';

import { run } from '@ontrails/core';

import { app } from '../src/app.js';
import { journalStore } from '../src/resources/journal.js';
import { peakStore } from '../src/resources/peaks.js';

const shasta = { elevationM: 4322, id: 'shasta', name: 'Mount Shasta' };

test('a new peak reaches the journal', async () => {
  const resources = {
    [journalStore.id]: await journalStore.mock?.(),
    [peakStore.id]: await peakStore.mock?.(),
  };
  await run(app, 'peak.add', shasta, { resources });
  const result = await run(app, 'journal.list', {}, { resources });

  expect(result.isOk() && result.value).toEqual({
    entries: ['Added Mount Shasta (4322 m)'],
  });
});

test('a broken journal does not stop a peak from being added', async () => {
  const peaks = await peakStore.mock?.();
  const resources = {
    [journalStore.id]: {
      add: () => {
        throw new Error('disk full');
      },
      all: () => [],
    },
    [peakStore.id]: peaks,
  };
  const result = await run(app, 'peak.add', shasta, { resources });

  expect(result.isOk()).toBe(true);
  expect(peaks?.all().has('shasta')).toBe(true);
});
```

`bun test` passes. It also prints the warning described next, because the second test makes the journal fail.

## Know when consumers run

`ctx.fire()` starts the consumers and returns. It does not wait for them, and it returns nothing. Code after `await ctx.fire()` cannot assume that any consumer has finished.

The trail as a whole does wait. Trails holds the producer's `Result` until every consumer it started has settled. A slow consumer therefore makes the producer's caller wait.

Consumers of one signal run in parallel, in no promised order. Each gets its own context, with the producer's logger, resources, permit, request ID and abort signal. If the order matters, or two steps must succeed together, use `ctx.compose()`.

A consumer can fire signals too. If a signal is fired again further down its own chain, Trails skips that second fire, which stops a loop. The check looks only at signal IDs in the current chain, so it also skips a repeat that would have been harmless. A chain also stops at 16 signals deep. Both cases log a warning.

## Know what happens when a consumer fails

The producer still succeeds. The peak is saved, the caller gets it back with exit code 0, and other consumers of the same signal carry on. The failure is logged as a warning. From the command line it goes to stderr:

```text
{"category":"peak.add","level":"warn","message":"Signal consumer failed","metadata":{"topo":"my-app","trailId":"peak.add","consumerId":"journal.record","signalId":"peak.added","error":"disk full"},"timestamp":"2026-12-26T18:05:09.242Z"}
```

This is the same whether the consumer returns a `Result.err()` or throws. Nothing retries it. To recover inside the consumer, give it a [detour](../concepts/results-and-errors.md#recover-with-a-detour).

A fire that cannot be delivered behaves the same way. If the payload does not match the schema, or the topo does not contain the signal, the producer succeeds, no consumer runs, and the log says `Signal fire skipped` with the reason.

The [observability guide](../../packages/observability/README.md) shows how to send these logs somewhere you will see them, and how to read the trace, where each delivery appears as `signal.fired` and `signal.handler.failed`.

## Listen to only some signals

Give `on` an object with a `where` function to run for some payloads:

<!-- ropes-disable-next-line code-block-parse -->

```typescript
on: [{ source: peakAdded, where: (peak) => peak.elevationM >= 4000 }],
```

Now Mount Adams, at 3743 metres, is added without a journal entry. If `where` throws, that consumer is skipped and the producer is not affected.

`on` also accepts schedules, webhooks and queue messages. The [lexicon](../lexicon.md#signal) says which host runs each one.

## Start from a scaffold

To begin with a signal file and a test for it, run this from the app root, not from an enclosing workspace root:

```bash
bunx trails add signal peak.removed \
  --description 'A peak was taken off the list' \
  --permit '{"id":"local-scaffold","scopes":["project:write"]}'
```

```text
{
  "created": [
    "src/signals/peak-removed.ts",
    "__tests__/signals/peak-removed.test.ts"
  ]
}
```

The file exports `peak_removedSignal`, with a starter payload of `entityId` and `updatedAt` strings for you to replace. The command does not edit your topo or your trails, so register and fire the signal yourself.

These rules apply to `trails add signal` and `trails add resource`:

- The command is available only on the CLI and needs a permit with the `project:write` scope.
- The ID is lowercase segments of letters and digits joined by dots, with an optional [`_draft.`](draft-state.md) prefix. This limit is for file and export names. IDs you write by hand can be broader.
- IDs whose file would look like a declaration or test file, such as `_draft.d`, `_draft.test` and `_draft.spec`, are refused.
- An existing file is never overwritten. Links to directories inside the app are followed, and links that are broken or leave the app are refused.
- All the files are written, or none are. `--dry-run` lists them without writing.

## When something goes wrong

- **`signal-fire-exists` or `signal-on-exists` in a topo validation error** The signal is not registered. Import its module in `src/app.ts` and pass it to `topo()`.
- **The producer succeeds and nothing else happens.** Look for `Signal consumer failed` or `Signal fire skipped` on stderr. If neither is there, check that the consumer is in the topo and has the signal in `on`.
- **Warden reports `signal-graph-coaching`** The signal has a producer and no consumer, or neither. Add the consumer, or remove the signal. Do not invent a connection to quiet the warning.
- **Warden reports `activation-orphan`** A consumer listens for a signal that nothing declares it fires. Add `fires` to the producer. If something outside your trails produces it, name the producer in the signal's `from`, which records where a signal comes from and does not send anything.

For anything else, see [Troubleshooting](troubleshooting.md).

## Where to go next

- [Draft state](draft-state.md) lets you sketch the next trails before their dependencies exist.
- [Warden](warden.md) checks that `fires` and `on` match the code.
- [ADR-0038](../adr/0038-typed-signal-emission.md) and [ADR-0039](../adr/0039-reactive-trail-activation.md) record why signals work this way.

Where this comes from: `packages/core/src/fire.ts`, `execute.ts` and `signal.ts`, `packages/core/src/__tests__/fire.test.ts`, `packages/testing/src/signals.ts`, and `apps/trails/src/trails/add-signal.ts`.
