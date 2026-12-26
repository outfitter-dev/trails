# Signals

A signal names a typed payload. Producers declare which signals they fire, and reactive consumers declare which signals activate them. Signal dispatch is local and in-process; it is not durable delivery.

## Scaffold a declaration

Run this from the Trails app root, not the enclosing workspace root. Scaffolding is CLI-only and requires a `project:write` permit:

```bash
trails add signal entity.archived --description 'Entity archived event' --permit '{"id":"local-scaffold","scopes":["project:write"]}'
```

This writes `src/signals/entity-archived.ts` and `__tests__/signals/entity-archived.test.ts`, exporting `entity_archivedSignal`. Choose a signal ID the topo does not already register; the entity starter already defines `entity.updated`. The editable payload matches the app starter: `entityId` and `updatedAt` are strings. The scaffold does not impose a timestamp format or invent producer provenance.

Scaffold IDs use lowercase dotted segments with an optional `_draft.` prefix. This is a file/export naming subset, not a new Core signal-ID grammar. Existing targets and paths blocked by a file are rejected. Links to directories inside the app are followed; broken links and links that leave the app are refused. The files are written together or not at all, and `--dry-run` reports them without writing. Scaffolding does not edit your topo or wire trails automatically.

The scaffold rejects IDs such as `_draft.d`, `_draft.test`, and `_draft.spec` because Warden would treat their generated source as a declaration or test file.

## Wire the signal explicitly

1. Import the generated signal into the intended topo.
2. Add it to a real producer's `fires` declaration and call `await ctx.fire(signal, payload)` from that implementation. Handle an unavailable firing context with an explicit `Result.err()` if the context type permits absence.
3. Declare `on: [signal]` on a reactive consumer when that consumer should run for the event.
4. Add actual producer trail IDs to the optional `from` metadata once those relationships are authored. `from` describes provenance; it does not replace `fires` or emit a signal.

A declaration alone is intentionally unwired. Warden's signal graph coaching can warn about missing producers or consumers; do not silence that warning by inventing edges. The scaffold's generated code and tests compile independently, and a correctly wired producer/signal/consumer topo is the Warden-clean integration.

`testAll(app)` can check producer examples with `signals` assertions. A firing assertion observes emission; awaiting `ctx.fire()` is not a completion barrier for every consumer. See [Typed Signal Emission](../adr/0038-typed-signal-emission.md) and [Reactive Trail Activation](../adr/0039-reactive-trail-activation.md).
