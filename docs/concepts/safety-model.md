---
description: How Trails keeps agents and people from doing damage, from the intent on a trail through its resources and surfaces to the permit a caller needs, and what you still have to write yourself.
---

# Safety Model

Safety in Trails starts from one field. You say on the [trail](../lexicon.md#trail) whether it reads, writes or destroys, and every surface, dry run and check works from that answer. You add more only where the field cannot say enough.

There are four levels, and each builds on the one before:

1. **Intent** is what the trail does to the world: `read`, `write` or `destroy`. It is the primary signal.
2. **Resources** are what the trail touches. They decide whether its change can be previewed.
3. **Surfaces** decide where the trail can be reached, and how a caller's identity is established.
4. **Permits** say who may run it. They are the part Trails cannot work out for you.

This page explains the model. To put it into practice, use [Permits](../guides/permits.md) and [Resources](../guides/resources.md#dry-run).

## One trail, end to end

This trail removes a peak. It uses the peaks app from [Getting Started](../start/getting-started.md), with the `peakStore` resource from [Resources](../guides/resources.md):

```typescript
export const remove = trail('peak.remove', {
  // args, description, examples, input, output and implementation
  intent: 'destroy',
  permit: { scopes: ['peak:remove'] },
  resources: [peakStore],
});
```

Those three fields give each surface what it needs:

| Surface | What a caller sees |
| --- | --- |
| CLI | `peak remove`, with a `--dry-run` flag |
| MCP | `my_app_peak_remove`, marked `destructiveHint: true`, with an optional `dryRun` argument |
| HTTP | `DELETE /peak/remove`, with an optional `dryRun=true` query parameter |

On each one, a caller without the scope is refused before the resource is opened. On the CLI:

```text
Error: No permit provided
  Required scopes: peak:remove
  Grant with: --permit '{"actors":[],"id":"<caller-id>","scopes":["peak:remove"]}'
```

A preview needs the same scope, because a dry run reads real data. With the scope and `--dry-run`, the trail runs and nothing it writes lasts:

```text
Dry run: nothing was changed.
{
  "id": "rainier"
}
```

## Intent: what the trail does

`intent` defaults to `'write'`, so a trail that says nothing is treated as one that changes something. From it, Trails derives:

| Derived | `read` | `write` | `destroy` |
| --- | --- | --- | --- |
| HTTP method | `GET` | `POST` | `DELETE` |
| MCP annotation | `readOnlyHint` | None | `destructiveHint` |
| Dry run | Supported, but not offered, because there is nothing to preview | Offered when its resources allow it | Offered when its resources allow it |
| No `permit` declared | Accepted | Warden warning | Warden error |
| `permit: 'public'` | Accepted | Accepted | Warden error |

You can also open a surface for some intents only. `surface(app, { intent: ['read'] })` on the CLI, MCP or HTTP leaves out every trail that changes something.

Changing a trail's intent later appears as a warning in [`trails diff`](topo-store.md), because callers may rely on it.

`intent` does not affect errors. A failure reaches the caller according to its [error class](results-and-errors.md), whatever the trail does.

### Checks on intent

- [`intent-propagation`](../guides/warden.md) reports a `read` trail that composes one that writes or destroys.
- `read-intent-fires` reports a `read` trail that fires a signal.
- `scheduled-destroy-intent` asks you to review a `destroy` trail that runs on a schedule with nobody watching.

## Resources: what the trail touches

A trail declares its databases, files and API clients in `resources`. For safety, that gives you:

- **A preview.** A resource with a `dryRun` provides an instance that keeps its writes to itself. When every resource a trail declares has one, or is `access: 'readonly'`, and every trail it composes supports dry run too, the trail supports it with no code of its own. If it does not, a request for a dry run is refused. It never runs for real instead.
- **Tests that cannot do harm.** A resource's `mock` stands in for the live one, so `testAll(app)` exercises a `destroy` trail without a real database.
- **A visible list.** Compiling writes the declared resources to `trails.lock`, so a reviewer sees when a trail starts to use another one.

A resource does not carry a permission. Declaring a database on a trail grants nothing to the caller and asks for nothing from them. That is the permit's job.

### Checks on resources

- `resource-declarations` reports a resource that is used but not declared, or declared but not used.
- `resource-mock-coverage` reports a resource with neither a mock nor a stated reason for having none.
- `dry-run-direct-write` reports a trail that writes around its resources, where a dry run would make the change for real.
- `undeclared-dry-run-read` reports a trail that reads `ctx.dryRun` when it does not support dry run.

## Surfaces: where it can be reached

A surface decides two things.

**Which trails exist there.** A trail with `visibility: 'internal'` gets no command, tool or route unless a surface includes its exact ID. Other trails can still compose it. `include`, `exclude` and `intent` narrow a surface further. A trail that is not exposed cannot be called from outside, whatever permit the caller holds.

**How a caller proves who they are.** This depends on who can reach the surface:

| Surface | Where the permit comes from |
| --- | --- |
| CLI | A `--permit` or `--token` flag if the CLI registers it, or the `launchCredentials` set by the file that opens it |
| MCP or RPC over stdio | `launchCredentials`, because one process serves one client |
| HTTP, and MCP over HTTP | Only a verifier that checks a credential in the request |

A permit stated with `--permit` or set as `launchCredentials` is asserted, not verified. It prevents accidents on a machine you already trust. On a network that is not enough, so a network surface discards a stated permit and refuses to start when it exposes a trail that needs scopes and has no verifier. [Permits](../guides/permits.md) sets up each one.

### Checks on surfaces

- `asserted-permit-beside-network-surface` reports a file that sets a fixed permit and opens a network surface too.
- `no-dev-permit-in-source` reports the development-only full-access flag in committed code.

## Permits: who may run it

Trails can derive that a trail is dangerous. It cannot derive who should be trusted with it, so you write that down:

- `permit: { scopes: ['peak:remove'] }` runs for a caller whose permit holds every scope listed.
- `permit: 'public'` runs for anyone. It records that you decided so.

The check is the same on every surface. It comes after the input is validated and before any resource is opened. A composed trail is checked against the caller's own permit, so composing never adds authority.

`permit-governance` is the Warden rule behind the last two rows of the [intent table](#intent-what-the-trail-does). It accepts neither a missing permit nor `'public'` on a trail that destroys. It also reports scopes that are not written as `entity:action`.

## What Trails does not derive

The model depends on what you author. These parts are yours:

- **The intent itself.** Nothing at run time stops a trail marked `read` from deleting a file. Warden sees the trails it composes and the signals it fires, not everything its code does.
- **Which scopes a trail needs.** Warden asks for a permit, but cannot tell whether `peak:remove` is the right one.
- **Rules that depend on the data.** "Only the owner may remove this" needs the record. Check `ctx.permit` [inside the implementation](../guides/permits.md#find-out-who-is-calling).
- **Whether a dry run is honest.** Trails trusts a resource's `dryRun` and a trail's own `dryRun: true`. Test the resource with [`assertDryRunIsolated`](../guides/resources.md#dry-run).
- **Confirmation.** No surface asks "are you sure?" before a `destroy` trail. An MCP client may ask its user because of `destructiveHint`, but that is the client's choice.
- **Repeated calls.** `idempotent: true` tells callers that running the trail twice is safe. Trails passes it on and does not check it.

## Why it is built this way

- [ADR-0004: Intent as a First-Class Property](../adr/0004-intent-as-first-class-property.md) explains why one field replaced separate safety flags.
- [ADR-0009: First-Class Resources](../adr/0009-first-class-resources.md) covers declared dependencies.
- [ADR-0012: Adapter-Agnostic Permits](../adr/0012-connector-agnostic-permits.md) separates what a trail requires from how a caller is identified.
- [ADR-0027: Trail Visibility and Surface Filtering](../adr/0027-visibility-and-filtering.md) covers internal trails and surface filters.

Where this comes from: `packages/core/src/execute.ts`, `dry-run.ts` and `surface-filter.ts`, `packages/mcp/src/annotations.ts`, `packages/http/src/build.ts`, `packages/permits/src/rules.ts`, and the Warden rules named above.
