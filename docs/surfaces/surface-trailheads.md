---
description: Group related trails into one MCP tool without losing which trail ran, check the grouping, and look up the selection, visibility and drift rules.
---

# Trailheads

A trailhead is one MCP tool that stands for several trails. The agent picks a trail inside it, and the answer says which trail ran. By the end of this page the peaks app will offer one `my_app_peaks` tool in place of two, and you will know when that is a good trade.

MCP clients often load every tool's name, description, schemas and examples into the agent's context. With many trails, that list becomes expensive and hard to scan. A trailhead shortens the list. The trails keep their own contracts.

You need the app from [Getting Started](../start/getting-started.md), with the [MCP surface](mcp.md) added.

## Group two trails

Give the app a second read. If you followed [Testing](../guides/testing.md) you already have `peak.list`, so go on to the binding. Otherwise add it in `src/trails/peak.ts`, beside `show`:

```typescript
export const list = trail('peak.list', {
  description: 'List the peaks by short name',
  implementation: () => Result.ok({ ids: [...peaks.keys()] }),
  input: z.object({}),
  intent: 'read',
  output: z.object({ ids: z.array(z.string()) }),
});
```

Then add a list binding to the `surfaces` [overlay](../lexicon.md#overlay) in `src/app.ts`, before the generated `scaffold` entry. If `trailsOverlays` already has a `surfaceOverlay()`, add the `mcp` key to that call, because a second one fails with `Duplicate "surfaces" overlay namespace`:

```typescript
import { surfaceOverlay, topo } from '@ontrails/core';

export const trailsOverlays = [
  surfaceOverlay({ mcp: { peaks: ['peak.show', 'peak.list'] } }),
  // ...the generated scaffold entry
];
```

The generated `bin/mcp.ts` already passes `trailsOverlays` to `surface()` as `overlays`. The tool list is now `my_app_peaks` and `my_app_hello`. The grouped trails no longer have tools of their own.

## Check it

Call the grouped tool with the trail you want and that trail's input:

```bash
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"probe","version":"0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"my_app_peaks","arguments":{"trail":"peak.show","input":{"id":"rainier"}}}}' \
  | bun bin/mcp.ts
```

The `structuredContent` in the last line names the trail beside its output:

```json
{
  "trail": "peak.show",
  "output": { "elevationM": 4392, "name": "Mount Rainier" }
}
```

To see the membership an agent sees, read the MCP resource `trails://surface-map`. The entry for the group has a `trailheadId` and `memberTrailIds` where other tools have a `trailId`.

After `trails compile`, the binding is also in `trails.lock` under `overlays.surfaces`, and the graph records the trailhead.

## Write a better description

The derived description is a fixed sentence over the members. For your own words, pass `trailheads` where you open the surface:

```typescript
import { surface } from '@ontrails/mcp';
import type { McpSurfaceTrailheadMap } from '@ontrails/mcp';

import { app, trailsOverlays } from '../src/app.js';

const trailheads = {
  peaks: {
    description: 'Look up one peak, or list every peak the app knows.',
    mcp: { loading: 'deferred' },
    trails: ['peak.show', 'peak.list'],
  },
} satisfies McpSurfaceTrailheadMap;

await surface(app, { overlays: trailsOverlays, trailheads });
```

When both are present, this map wins at runtime. The overlay is what the lock records, so keep the names and members the same: an agent that reads the lock should not be misled about the running server. Warden's `trailhead-override-divergence` rule warns when they differ. If you mean them to differ, rename one.

`loading: 'deferred'` adds a hint under `_meta["ontrails/deferred"]`. A client that understands it can read the surface map first and load the schema later. The full schema stays in `tools/list` for every other client.

## When grouping fails

**`MCP trailhead "peaks" received unknown trail selector "hello"`.** The call named a trail outside the group. Use one of the members in `trails://surface-map`.

**`MCP trailhead overlap: trail "peak.show" is selected by trailheads "a" and "b"`.** The surface refuses to build when two groups select one trail. Narrow one of them. There is no option to allow it, because an agent could not tell which group owns the trail. Warden's `surface-trailhead-coherence` rule warns about selectors that may overlap.

**`overlay mcp group binding "peaks" resolves to no trails`.** No trail matches the list. Check the IDs against your topo.

**A member is missing.** It is probably `visibility: 'internal'`. A group cannot make an internal trail public, so it is left out.

For other symptoms, see [Troubleshooting](../guides/troubleshooting.md).

## Decide whether to group

Group trails when they are already the right units, the tool list is hard to scan, and the group can keep each trail's ID visible.

Do not group them when:

- you really want a new operation;
- the group would hide which trail runs, or what it returns;
- the separate tools are already clear.

The test has two parts, and [ADR-0050](../adr/0050-surface-accommodations-preserve-trail-identity.md) is the decision behind them:

- **Meaning.** The group does not change a member's intent, permits, errors, output, lifecycle or side effects.
- **Structure.** The trail's identity stays visible in the call and in the answer.

An input such as `{ action: 'create' | 'delete' }` fails both. Write separate trails, or one that composes others. A trailhead selects one of several trails. An alias is the reverse: several names for one trail. [Surface accommodations](../concepts/surface-accommodations.md) explains both.

## Rules

### Calls and answers

- The tool is named from the topo and the group, so `peaks` in `my-app` is `my_app_peaks`.
- The input is `{ trail, input }`. The selected trail runs through the same path as an ordinary tool, with its own validation and permit check.
- A success is `{ trail, output }`. Members can have different output schemas, so the ID has to stay.
- [`dryRun`](mcp.md#dry-run) goes inside `input`.

### Members

Name members one by one when you wrote the group by hand. Selectors such as `peak.*` work too, with the same grammar as `include`, but a new trail then joins the group without anyone reading the description again.

A map that spans public and internal trails should say so:

```typescript
const trailheads = {
  ops: {
    description:
      'Run project diagnostics, adapter readiness checks, and Warden guidance.',
    descriptionStableThrough: 'sha256:...',
    trails: ['peak.list', 'dev.*'],
    visibilityWideningAccepted: true,
  },
} satisfies McpSurfaceTrailheadMap;
```

`visibilityWideningAccepted` changes nothing at runtime. It tells Warden that you saw the mix, and Warden then expects `descriptionStableThrough` beside it.

### Description drift

A description can become false when members change, even though every trail is still valid. `descriptionStableThrough` records the member set that you reviewed the description against. Nothing compares it with the current members, so treat it as a note for reviewers, and do not add it only to quiet a warning.

### CLI and HTTP

| Surface | Grouping today |
| --- | --- |
| MCP | Trailheads, as described here |
| CLI | A list binding under `cli` makes a [command group](cli.md#command-routes-and-aliases). Each member keeps its own command, and there is no `{ trail, input }` form |
| HTTP | None. `surfaceOverlay()` accepts `http` bindings, but the HTTP surface does not render them |

HTTP grouping is deferred. It could become a route group or an OpenAPI section, or be rejected as a poor fit. [Trailhead Parity](surface-trailhead-parity.md) records the reasoning.

### What is not a trailhead

There is no `facet()` function and no shared `Facet` type, and adapter-kit has no trailhead settings. An adapter does not have to support grouping. A future check of an adapter that claims to would read the resolved surface: trailhead ID, member IDs, visibility, description, member-set hash and the `{ trail, output }` shape.

## Where to go next

- [MCP Surface](mcp.md): naming, results, resources and overlay bindings.
- [Trailhead Field Notes](surface-trailhead-field-notes.md): what the Trails CLI's own server learned from grouping. Read it before you apply the pattern to another surface.

Where this comes from: `packages/mcp/src/build.ts`, `packages/core/src/surface-overlay.ts`, the Warden rules `surface-trailhead-coherence` and `trailhead-override-divergence`, and the tests beside them.
