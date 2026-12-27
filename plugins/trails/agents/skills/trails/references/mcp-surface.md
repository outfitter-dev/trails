# MCP Surface Reference

## Tool Naming

Trail IDs are converted to MCP tool names using the pattern `${appName}_${trailId}` with dots replaced by underscores:

| App name | Trail ID | MCP tool name |
|----------|----------|---------------|
| `myapp` | `greet` | `myapp_greet` |
| `myapp` | `entity.show` | `myapp_entity_show` |
| `myapp` | `math.add` | `myapp_math_add` |

Tool names are always lowercase with underscores. This matches MCP conventions and avoids conflicts across apps sharing a server.

## JSON Schema Derivation

The trail's Zod `input` schema is converted to JSON Schema for the MCP tool's `inputSchema`:

| Zod type | JSON Schema |
|----------|-------------|
| `z.string()` | `{ type: "string" }` |
| `z.number()` | `{ type: "number" }` |
| `z.boolean()` | `{ type: "boolean" }` |
| `z.enum(['a', 'b'])` | `{ type: "string", enum: ["a", "b"] }` |
| `z.array(z.string())` | `{ type: "array", items: { type: "string" } }` |
| `z.object({...})` | `{ type: "object", properties: {...} }` |
| `.describe('...')` | `{ description: "..." }` |
| `.default(val)` | `{ default: val }` |
| `.optional()` | Removed from `required` array |

Fields without `.optional()` or `.default()` are listed in the `required` array.

## Annotations from Intent

Trail intent and flags map directly to MCP tool annotations:

| Trail field | MCP annotation |
|------------|----------------|
| `intent: 'read'` | `readOnlyHint: true` |
| `intent: 'destroy'` | `destructiveHint: true` |
| `idempotent: true` | `idempotentHint: true` |

These annotations help MCP clients (like Claude) make informed decisions about tool usage — read-only tools are safe to call speculatively, destructive tools warrant confirmation.

## Progress Bridging

`ctx.progress?.(event)` inside an implementation maps to MCP progress notifications. The surface handles the protocol — implementations just report structured progress events:

```typescript
trail('entity.process', {
  // ...
  implementation: async (input, ctx) => {
    for (let i = 0; i < items.length; i++) {
      await processItem(items[i]);
      ctx.progress?.({
        current: i + 1,
        total: items.length,
        ts: new Date().toISOString(),
        type: 'progress',
      });
    }
    return Result.ok({ processed: items.length });
  },
});
```

## Examples as Agent Context

Trail `examples` are included in MCP tool metadata under `_meta["ontrails/examples"]`. Agents use these to understand expected input/output shapes and plan tool usage without trial and error.

## Trailheads

Use trailheads only when a dense MCP surface needs grouped affordances. A trailhead is an MCP rendering over existing trails, not a new trail, package category, or core `Facet` primitive. It groups and selects without merging.

Author the group in the app's `surfaces` overlay. A list makes one grouped tool; a string adds a second tool name for one trail. Keep every binding in one `surfaceOverlay()` call, because a second one fails with a duplicate namespace error:

```typescript
import { surfaceOverlay } from '@ontrails/core';

export const trailsOverlays = [
  surfaceOverlay({
    mcp: { governance: ['doctor', 'warden', 'warden.guide'] },
  }),
];
```

Pass the overlay where you open the surface. A generated `bin/mcp.ts` already does:

```typescript
await surface(graph, { overlays: trailsOverlays });
```

`trails compile` records the binding in `trails.lock` under `overlays.surfaces`, so the lock, Wayfinder, and the running server agree.

To write your own description or defer loading, also pass a `trailheads` map. It replaces the overlay's groups at runtime and the lock does not record it, so keep the names and members the same. Warden's `trailhead-override-divergence` rule warns when they differ.

```typescript
import type { McpSurfaceTrailheadMap } from '@ontrails/mcp';

const trailheads = {
  governance: {
    description: 'Run project diagnostics and Warden guidance.',
    mcp: { loading: 'deferred' },
    trails: ['doctor', 'warden', 'warden.guide'],
  },
} satisfies McpSurfaceTrailheadMap;

await surface(graph, {
  overlays: trailsOverlays,
  trailheads,
});
```

Trailhead tools are called with a trail discriminator and nested input:

```json
{
  "trail": "warden",
  "input": {
    "apps": ["apps/trails/src/app.ts"]
  }
}
```

Successful outputs stay correlated:

```json
{
  "trail": "warden",
  "output": {
    "errors": 0,
    "warnings": 0
  }
}
```

Rules for agents:

- Keep the underlying trail ID visible; do not flatten member trails into an action bag.
- Check both trail fork boundaries: no changed intent, permits, errors, outputs, lifecycle, or side effects, and no hidden member trail identity.
- Prefer explicit selector lists for editorial groups.
- Treat selector overlap and description drift as governance findings, not routine silencing candidates.
- Do not invent `facet()`, `overlapsWith`, or adapter-kit `facet` config.
- Do not assume CLI or HTTP parity; those surfaces have separate economics.

## MCP Resources

MCP resources are protocol resources for cold context. They are not Trails `resource()` declarations.

By default, `surface(graph)` and `createServer(graph)` expose `trails://surface-map`: the resolved MCP rendering, including `trailheadId` values, member trail IDs, schemas, versions, and deferred hints. A trail's examples are in its tool's `_meta["ontrails/examples"]`.

`mcpResources: { graph: { kinds, trail, input } }` also serves graph facts by address: `trails://<kind>/<id>`, with optional `?view=contract` and `?include=examples`, and `trails://graph/overview`. Each read runs `trail`, which must be a direct tool of this server with `intent: 'read'`, under the caller's permit. Do not add a second reader for the same facts.

The Trails operator server serves graph resources through `wayfind.navigate`, from the project's saved lock. Prefer `trails://trail/<id>?view=contract` when you know the ID, and the `trails_wayfind_*` tools when you have to search.

Use `mcpResources: false` only when the host intentionally wants no MCP resource capability.

`mcp: { loading: 'deferred' }` is a compatibility hint under `_meta["ontrails/deferred"]`; required schemas still appear in `tools/list` for clients that do not understand deferred loading.

## CreateServerOptions

```typescript
import { surface } from '@ontrails/mcp';

await surface(graph, {
  name: 'myapp', // Tool name prefix (defaults to topo name)
  version: '1.0.0', // Server version
  description: 'Internal tools', // Forwarded as MCP server instructions
  include: ['entity.**'], // Optional trail filters
});
```

`surface(graph, options)` and `createServer(graph, options)` accept the same options bag: `name`, `version`, `description`, `include`, `exclude`, `intent`, `layers`, `createContext`, `launchCredentials`, `assertedKinds`, `configValues`, `resources`, `trailheads`, `mcpResources`, `overlays`, `resolvePermit`, `credentialPosture`, `authorizeResourceRead`, `capabilities`, `enableDiscover`, `onInitialized`, `onClose`, `onError`, and `validate`. A stdio host passes its own permit or token in `launchCredentials`; a permit returned by `createContext` is discarded.

## Escape Hatch

For manual tool definition or custom MCP server configuration, use `deriveMcpTools()`. It returns `Result<McpToolDefinition[], Error>` — check for errors before using the array (name collisions produce a `ValidationError`):

```typescript
import { deriveMcpTools } from '@ontrails/mcp';
import { graph } from './app';

const toolsResult = deriveMcpTools(graph);
if (toolsResult.isErr()) throw new Error(toolsResult.error.message);
const tools = toolsResult.value;
// Wire into your own MCP server setup
```

Each `McpToolDefinition` includes:

- `name` — derived tool name (`appName_trail_id`)
- `inputSchema` — JSON Schema from the trail's Zod input
- `annotations` — MCP hints derived from trail intent
- `outputSchema` — JSON Schema from the trail's Zod output, when it declares one
- `description` — the trail description
- `_meta` — Trails metadata, including examples under `ontrails/examples`
- `handler` — async function that runs the full `executeTrail` pipeline
- `trailId` — the original trail ID this tool was derived from (useful for filtering and introspection)
- `trailheadId` / `memberTrailIds` — present when the tool was derived from a trailhead

This gives you the raw tool definitions to register manually while still benefiting from automatic schema derivation and annotation mapping.
