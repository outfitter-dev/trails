---
description: Build one trail out of others with composes and ctx.compose(), pass their errors through, run them in parallel, and keep internal steps off your surfaces.
---

# Composing trails

At the end of this guide your app has a `peak.compare` command that calls `peak.show` twice and combines the answers. You will also know how to run composed trails at the same time, how to hide a trail that only other trails should call, and how each mistake shows up.

Composing means one [trail](../lexicon.md#trail) calls another and uses its [`Result`](../lexicon.md#other-plain-terms). The called trail runs in full, with its own validation, permit check and resources. Compose when you need the answer before you can continue. When you only want to announce that something happened, fire a [signal](signals.md).

You need the peaks app as [Resources](resources.md) leaves it, with `peak.show` in `src/trails/peak.ts`.

## Declare it and call it

Create `src/trails/compare.ts`:

```typescript
import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

import { show } from './peak.js';

export const compare = trail('peak.compare', {
  args: ['first', 'second'],
  composes: [show],
  description: 'Say which of two peaks is higher, and by how much',
  examples: [
    {
      expected: {
        differenceM: 29,
        higher: 'Mount Whitney',
        lower: 'Mount Rainier',
      },
      input: { first: 'rainier', second: 'whitney' },
      name: 'Two known peaks',
    },
    {
      error: 'NotFoundError',
      input: { first: 'rainier', second: 'olympus' },
      name: 'One unknown peak',
    },
  ],
  implementation: async (input, ctx) => {
    const first = await ctx.compose(show, { id: input.first });
    if (first.isErr()) {
      return first;
    }
    const second = await ctx.compose(show, { id: input.second });
    if (second.isErr()) {
      return second;
    }

    const [higher, lower] =
      first.value.elevationM >= second.value.elevationM
        ? [first.value, second.value]
        : [second.value, first.value];
    return Result.ok({
      differenceM: higher.elevationM - lower.elevationM,
      higher: higher.name,
      lower: lower.name,
    });
  },
  input: z.object({
    first: z.string().describe('Short name of one peak'),
    second: z.string().describe('Short name of the other peak'),
  }),
  intent: 'read',
  output: z.object({
    differenceM: z.number(),
    higher: z.string(),
    lower: z.string(),
  }),
});
```

Two lines do the composing. `composes: [show]` declares which trails this one may call, so that the relationship is in the contract. `ctx.compose(show, input)` makes the call. Because `show` is a trail object, the compiler checks the input and knows the type of the output.

A composed trail returns a `Result`, so check it before you use the value. Returning `first` as it is keeps the original error, and `peak.compare` fails with the same class and message that `peak.show` gave. The [results and errors guide](../concepts/results-and-errors.md) covers turning it into a different error.

Do not call `show.implementation()` yourself. That skips validation, permits, resources and tracing.

Register the new module in `src/app.ts`:

```typescript
import * as compare from './trails/compare.js';

export const app = topo('my-app', hello, peak, compare, peaks);
```

## Check that it works

```bash
bun bin/cli.ts peak compare rainier whitney
```

```text
{
  "differenceM": 29,
  "higher": "Mount Whitney",
  "lower": "Mount Rainier"
}
```

```bash
bun bin/cli.ts peak compare rainier olympus
```

This prints `Error: No peak named "olympus"` and exits with code 2, which is what `peak show olympus` does.

Run `bun test`. Both examples pass, and a test named `composing coverage` checks that the examples between them reach every trail in `composes`. To assert which trails ran, or to make one of them fail on purpose, see [Test a trail that composes others](testing.md#test-a-trail-that-composes-others).

Recompile the lock, and then ask what the trail depends on:

```bash
bunx trails compile --permit '{"actors":[],"id":"local-dev","scopes":["topo:write"]}'
bunx trails wayfind peak.compare --deps
```

The answer lists `peak.show`, and the `peak.store` resource behind it.

## What a composed trail shares with its caller

A composed trail runs with the caller's [permit](../lexicon.md#permit), logger, request ID and abort signal. It does not gain any authority: if it needs a scope the caller's permit lacks, it fails. Declare on the composing trail every scope that the trails below it need, so that a caller is refused at the start instead of halfway through. Warden's `permit-governance` rule reports a missing one.

In a [dry run](resources.md#dry-run) every composed trail is part of the dry run too.

## Run several at once

The two lookups do not depend on each other. Pass a list of pairs to run them together:

```typescript
const [first, second] = await ctx.compose([
  [show, { id: input.first }],
  [show, { id: input.second }],
]);
if (first.isErr()) {
  return Result.err(first.error);
}
if (second.isErr()) {
  return Result.err(second.error);
}
```

The results come back in the order you listed the calls, whichever finished first. Every call runs, even when an earlier one fails, so check each result. If you try this in `peak.compare`, the scenario that expects one call to `peak.show` will see two.

To limit how many run at a time, pass `{ concurrency: 2 }` as the second argument. It must be a positive whole number.

## Keep a step off the surfaces

Some trails only make sense inside another one. Set `visibility: 'internal'` and the trail gets no CLI command, MCP tool or HTTP route, while `ctx.compose()` still reaches it. Its examples are still tested.

`composeInput` does the same for a single field. It adds input that only a composing trail can send:

```typescript
import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

export const format = trail('peak.format-height', {
  composeInput: z.object({ unit: z.enum(['m', 'ft']).default('m') }),
  description: 'Write a height with its unit',
  examples: [
    {
      expected: { text: '4392 m' },
      input: { elevationM: 4392 },
      name: 'Metres by default',
    },
  ],
  implementation: (input) =>
    Result.ok({
      text:
        input.unit === 'ft'
          ? `${Math.round(input.elevationM * 3.2808)} ft`
          : `${input.elevationM} m`,
    }),
  input: z.object({ elevationM: z.number() }),
  intent: 'read',
  output: z.object({ text: z.string() }),
  visibility: 'internal',
});
```

Another trail calls it with `ctx.compose(format, { elevationM: 3000, unit: 'ft' })` and gets `9842 ft`. When the trail is not called through `ctx.compose()`, `unit` is `undefined` and its default is not applied, so write the implementation to cope with that.

## Call a trail by ID

`composes` and `ctx.compose()` also accept a string ID. Use one when importing the trail would create an import cycle, or when the trail [does not exist yet](draft-state.md):

<!-- ropes-disable-next-line code-block-parse -->

```typescript
composes: ['peak.show'],
implementation: async (input, ctx) => {
  const peak = await ctx.compose('peak.show', { id: input.first });
  // peak is a Result<unknown, Error>
},
```

You lose the types: the value is `unknown` until you parse it. An ID that is not in the topo gives a `NotFoundError`.

To call an older [version](../lexicon.md) of a trail, write `'peak.show@1'`, or pass `{ version: 1 }` as the third argument with the trail object. Warden warns about pinned versions so that they stay visible.

## When something goes wrong

- **`'ctx.compose' is possibly 'undefined'`** The trail has no `composes`. Declare it, and the compiler knows the function is there.
- **`compose-exists: Composes "peak.show" which is not in the topo`** `bun test` reports this when `src/app.ts` does not register the module that exports the trail.
- **`composing coverage` fails and lists an ID** The trail is declared and no example reaches it. Remove it from `composes`, or add an example that needs it.
- **`ctx.compose('hello') called but 'hello' is not declared in composes`** Warden found a call that `composes` does not list. It compares calls that use string IDs. It does not check a call that passes an imported trail object, so read those yourself when you edit `composes`.

For anything else, see [Troubleshooting](troubleshooting.md).

## Where to go next

- [Signals](signals.md) lets other trails react to a change without the caller waiting for an answer.
- [Results and errors](../concepts/results-and-errors.md) covers recovering from a failed step with a detour.
- [ADR-0024](../adr/0024-typed-trail-composition.md) and [ADR-0028](../adr/0028-concurrent-crossing.md) record the decisions behind typed and parallel composition.

Where this comes from: `packages/core/src/execute.ts`, `compose-batch.ts` and `compose-schema.ts`, `packages/warden/src/rules/composes-declarations.ts`, and their tests.
