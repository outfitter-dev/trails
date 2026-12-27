---
description: Sketch trails before their dependencies exist with the _draft. marker, keep the sketch out of your surfaces and lock, and promote it when it works.
---

# Draft state

At the end of this guide you will have designed a trail from the top down: written it, pointed it at another trail that did not exist yet, tested both as drafts, and promoted them into the app. Your CLI, your other surfaces and `trails.lock` keep working the whole time.

Trails normally refuses to build an app that refers to something missing. That is what you want in a finished app, and it gets in the way while you are still deciding what the pieces are. An ID that starts with `_draft.` marks a piece as a sketch.

You need the peaks app as [Signals](signals.md) leaves it.

## Sketch a trail

Suppose the app should report how often you have climbed a peak. Write the trail you want first. Create `src/trails/_draft.climb.ts`:

```typescript
import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

import { show } from './peak.js';

const countSchema = z.object({ climbs: z.number() });

export const summary = trail('_draft.climb.summary', {
  composes: [show, '_draft.climb.count'],
  description: 'Say how many times you climbed a peak',
  examples: [
    {
      expected: { text: 'Mount Rainier: 0 climbs' },
      input: { id: 'rainier' },
      name: 'Never climbed',
    },
  ],
  implementation: async (input, ctx) => {
    const peak = await ctx.compose(show, input);
    if (peak.isErr()) {
      return peak;
    }
    const count = await ctx.compose('_draft.climb.count', input);
    if (count.isErr()) {
      return count;
    }
    const { climbs } = countSchema.parse(count.value);
    return Result.ok({ text: `${peak.value.name}: ${climbs} climbs` });
  },
  input: show.input,
  intent: 'read',
  output: z.object({ text: z.string() }),
});
```

`_draft.climb.count` does not exist. You can still name it, using its string ID. The value it returns has no type yet, so the trail parses it.

The marker works anywhere an ID does: on trails, signals, resources and entities, and in `composes`, `fires`, `on`, `resources` and a signal's `from`.

The file name is marked too. Start the name with `_draft.` when the file is all sketch. When an established file has to hold some draft IDs, put `.draft.` before the extension, as in `peak.draft.ts`. Warden's `draft-file-marking` rule fails on an unmarked file that contains a draft ID.

## Test it apart from the app

Leave `src/app.ts` alone. Give the sketch its own [topo](../lexicon.md#topo) in a test. Create `__tests__/climb.test.ts`:

```typescript
import { topo } from '@ontrails/core';
import { testExamples } from '@ontrails/testing';

import * as peaks from '../src/resources/peaks.js';
import * as signals from '../src/signals/peak-added.js';
import * as climb from '../src/trails/_draft.climb.js';
import * as peak from '../src/trails/peak.js';

const sketch = topo('climb-sketch', climb, peak, signals, peaks);

testExamples(sketch);
```

Run `bun test __tests__/climb.test.ts`. The example fails, because `_draft.climb.count` returns nothing. That failure is your list of what to write next. Add the missing trail to `src/trails/_draft.climb.ts`:

```typescript
export const count = trail('_draft.climb.count', {
  description: 'Count your climbs of a peak',
  examples: [
    {
      expected: { climbs: 0 },
      input: { id: 'rainier' },
      name: 'Never climbed',
    },
  ],
  implementation: () => Result.ok({ climbs: 0 }),
  input: show.input,
  intent: 'read',
  output: countSchema,
});
```

The test file now passes, and `bun bin/cli.ts peak list` has worked throughout.

`bunx trails warden` passes with warnings. `draft-visible-debt` marks every draft ID so that a reviewer sees it, and `dead-public-trail` notes that the sketch is not in the app.

## Know why it stays out of the app

An app that contains draft state cannot be served. If you register the sketch in `src/app.ts`, every command fails with:

```text
ValidationError: Established topo validation failed with 1 draft issue(s):
- Trail "_draft.climb.count" is draft and cannot appear in the established graph.
```

The topo itself can hold drafts, and `topo.list()` returns them. These refuse to work from it:

- every surface
- `trails compile`, so no draft reaches `trails.lock`
- OpenAPI generation with `deriveOpenApiSpec()`
- Warden's checks that need the whole topo, which report errors instead of findings

A draft also affects what depends on it. If `peak.compare` composed `_draft.climb.count`, then `peak.compare` could not be served either, and nor could anything that composes `peak.compare`. A draft may depend on established pieces. An established piece may not depend on a draft.

For a larger sketch, `deriveDraftReport(topo)` from `@ontrails/core` lists the draft IDs, everything they affect and the dependency behind each finding.

## Promote it

Promotion changes a draft ID to its real one everywhere it is used. Start with the piece that depends on no other draft, and look at the plan first:

```bash
bunx trails draft promote \
  --from-id _draft.climb.count \
  --to-id climb.count \
  --permit '{"id":"local-draft","scopes":["version:write"]}' \
  --dry-run
```

Run it again without `--dry-run`, and then promote the other one:

```bash
bunx trails draft promote \
  --from-id _draft.climb.summary \
  --to-id climb.summary \
  --permit '{"id":"local-draft","scopes":["version:write"]}'
```

The command rewrites every string that is exactly the draft ID, in all the `.ts` and `.tsx` files under the app except `.d.ts` files and `node_modules`, `dist` and `.git` directories at any depth. When a marked file has no draft IDs left, it is renamed, and relative imports of it are updated, whether they end in `.js`, `.ts` or no extension. The second command here renames `_draft.climb.ts` to `climb.ts` and fixes the import in the test. Pass `--no-rename-files` to keep the names. If a file with the new name already exists, or a file that needs a rewrite is not valid UTF-8, the command stops before it writes anything and names the file. It also stops when the new name would put a `.ts` and a `.tsx` file side by side, such as `climb.tsx` beside `climb.ts`, because an import of `./climb.js` could then mean either file.

The new ID must be made of letters, digits, `_` or `-`, in parts joined by `.`, `/` or `:`, and start with a letter.

It then loads the app and reports whether the new ID is established. The sketch is not in the app yet, so both runs report `"promotedEstablished": false` and a message such as `Promoted "climb.summary" could not be verified as established.` The files are still changed.

## Add it to the app and check

Register the promoted module in `src/app.ts`:

```typescript
import * as climb from './trails/climb.js';

export const app = topo(
  'my-app',
  hello,
  peak,
  compare,
  climb,
  journal,
  signals,
  peaks,
  journalResources
);
```

```bash
bun bin/cli.ts climb summary rainier
```

```text
{
  "text": "Mount Rainier: 0 climbs"
}
```

The generated test now covers both trails, so you can delete `__tests__/climb.test.ts`. Update the lock:

```bash
bunx trails compile --permit '{"actors":[],"id":"local-dev","scopes":["topo:write"]}'
```

Warden reports no draft warnings.

If you decide against a sketch, delete its file and every reference to its IDs, and then run Warden to catch what you missed.

## When something goes wrong

- **`Trail "…" is draft and cannot appear in the established graph.`** A draft is registered in the app. Take it out of `src/app.ts`, or promote it.
- **`Established trail "climb.summary" depends on draft "_draft.climb.count" via compose …`** You promoted a trail before the draft it needs. Promote the ID that the message names.
- **`"promotedEstablished": false`** Read `message`. `remainingDraftIds` lists drafts still to promote. If it is empty, the app does not contain the new ID, or could not be loaded. Check `--from-id` as well: a draft ID that appears nowhere gives the same message with an empty `updatedFiles`.
- **Warden says a file is draft-marked but has no draft IDs.** Rename the file without the marker.

For anything else, see [Troubleshooting](troubleshooting.md).

## Where to go next

- [Warden](warden.md) explains the draft rules' severities and how to run them in CI.
- [ADR-0021](../adr/0021-draft-state-stays-out-of-the-resolved-graph.md) records why drafts stay out of the resolved graph.

Where this comes from: `packages/core/src/draft.ts` and `validate-established-topo.ts`, `packages/warden/src/rules/draft-file-marking.ts` and `draft-visible-debt.ts`, `apps/trails/src/trails/draft-promote.ts`, and their tests.
