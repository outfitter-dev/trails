# MCP Surface

The MCP surface adapter turns every trail into an MCP tool. Annotations are auto-derived from trail intent, idempotency, and description. Progress callbacks bridge to MCP notifications. One `surface()` call starts a server.

## Setup

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact @ontrails/mcp@0.9.0
```

```typescript
import { surface } from '@ontrails/mcp';
import { graph } from './app';

await surface(graph);
```

That starts an MCP server over stdio with every trail registered as a tool.

## How Trail IDs Map to Tool Names

Tool names are derived from the app name and trail ID:

| App name   | Trail ID       | Tool name               |
| ---------- | -------------- | ----------------------- |
| `myapp`    | `entity.show`  | `myapp_entity_show`     |
| `myapp`    | `search`       | `myapp_search`          |
| `patches`  | `patch.search` | `patches_patch_search`  |

Rules: dots become underscores, hyphens become underscores, everything lowercase. Tool names match the MCP convention of `[a-z0-9_]+`.

```typescript
import { deriveToolName } from '@ontrails/mcp';

deriveToolName('myapp', 'entity.show'); // "myapp_entity_show"
```

## Input Schema

The trail's Zod input schema is converted to JSON Schema via `zodToJsonSchema()` from `@ontrails/core`. This is what MCP clients see when listing tools.

```typescript
const show = trail('entity.show', {
  input: z.object({
    name: z.string().describe('Entity name to look up'),
  }),
  // ...
});
```

Produces the JSON Schema:

```json
{
  "type": "object",
  "properties": {
    "name": { "type": "string", "description": "Entity name to look up" }
  },
  "required": ["name"]
}
```

`.describe()` annotations on Zod fields become `description` in the JSON Schema. Tool discovery also preserves representable numeric bounds, integer and multiple-of checks, string lengths and patterns, and array lengths, including constraints on nested fields and array elements. String discovery uses length and pattern keywords, including pattern conjunctions, so Unicode URLs accepted by the trail remain valid tool inputs. Regular-expression checks with flags are omitted because JSON Schema patterns cannot carry those flags. Discovery renders checks applied before the first overwrite, such as trimming, case conversion, numeric normalization, or array slicing. Later checks validate the transformed value at invocation. Minimum-length checks with unproven Unicode counting use `ceil(minLength / 2)` for compatibility with UTF-16-counting peers. Runtime validation continues to enforce the authored Zod schema.

### Dry run

Tools whose trail writes or destroys and [supports dry run](../guides/resources.md#dry-run) also take an optional boolean `dryRun` argument. With `dryRun: true` the trail runs without making a change, and the result carries `_meta["ontrails/dryRun"]: true`, on failures too. Check for that key: a server that predates the argument ignores it and makes the change.

A tool that does not offer the argument still refuses `dryRun: true` when its trail cannot do a dry run. A trail whose own input has a `dryRun` field keeps that field. On a trailhead tool, `dryRun` goes inside `input`; beside it, the call is refused.

## Output Schema and Examples

When a trail declares `output`, modern MCP (`2026-07-28`) advertises the authored JSON Schema as `outputSchema` and returns the value directly in `structuredContent`. An array stays an array, and a scalar or `null` stays a scalar or `null`.

Legacy MCP and the standalone `deriveMcpTools()` helper still require an object-root schema. If the authored schema has no top-level `type: "object"`, the advertised schema and the returned structured value both use `{ data: ... }`. That includes unions even when the selected value is an object. The schema shown in `trails://surface-map` matches `tools/list` in both eras.

Trail examples are exposed as structured tool metadata under `_meta["ontrails/examples"]`. Each example keeps the authored input, expected output or error, a success/error kind, and provenance pointing back to `trail.examples`; clients do not need to scrape example JSON from prose descriptions.

## Trailheads

Dense MCP surfaces can use trailheads to group related trails into fewer agent-facing tools while preserving the underlying trail contracts. Trailheads are surface accommodations on the entry axis: they group and select without merging. The full guide is [Trailheads](surface-trailheads.md), and the accepted cross-surface doctrine is [ADR-0050](../adr/0050-surface-accommodations-preserve-trail-identity.md). The short version:

- author the grouped entry as an `mcp` list binding in the app's `surfaceOverlay({ mcp })` — this is the authored, lockable default, embedded in `trails.lock` and rendered into the graph's trailhead facts;
- optionally pass a call-site trailhead map in MCP surface options when the running surface needs richer metadata (description, deferred loading) — the call-site map is an override-in-context and wins at runtime;
- each trailhead becomes one MCP tool;
- call the trailhead with `{ trail, input }`;
- successful responses return `{ trail, output }`, with the selected member's protocol-specific value nested under `output`;
- inspect `trails://surface-map` for trailhead IDs, member trail IDs, schemas, and deferred-loading hints, and use `trails://examples/<trailId>` for member examples.

## Overlay Bindings

The `surfaces` overlay's `mcp` bindings feed the MCP surface the same way `cli` bindings feed the CLI:

```typescript
export const trailsOverlays = [
  surfaceOverlay({
    mcp: {
      // List binding: a grouped trailhead tool over the expanded members.
      snippets: ['snippet.create', 'snippet.get', 'snippet.fork'],
      // Scalar binding: an additional tool synonym for exactly one trail.
      snippet_new: 'snippet.create',
    },
  }),
];

await surface(graph, { overlays: trailsOverlays });
```

A list binding is exactly a trailhead: one derived grouped tool per binding name, with member selection in the input and member identity preserved in the response. The derived tool uses a deterministic default description over the expanded members; author a call-site trailhead map when the entry needs richer prose or deferred loading.

A scalar binding is a tool synonym: an additional MCP tool whose name is the binding name, sharing the target trail's schema, annotations, and handler. Synonym names are published verbatim, so they must be MCP-safe (`[a-z0-9_]+`), and a scalar selector must expand to exactly one trail.

Binding selectors use dotted trail-id globs (`snippet.*`), the same grammar as CLI bindings and surface filters. `trails compile` embeds the bindings in `trails.lock` under `overlays.surfaces` and derives the graph's trailhead facts from the `mcp` list bindings, so `trails wayfind --trailheads`-style reads flow from the committed lock.

## HTTP Hosting

Use the portable `@ontrails/mcp/fetch` entry to serve the same graph from Bun or Hono. See [MCP Over HTTP](mcp-http.md) for the fetch API, Host/Origin allowlists, request credentials and remaining auth and client follow-ups.

## MCP Resources For Cold Context

Cold context belongs in **MCP resources**, not in extra tools and not in Trails `resource()` declarations. The MCP surface exposes resources by default when using `surface(graph)` or `createServer(graph)`:

| Resource URI | Contents |
| --- | --- |
| `trails://surface-map` | Resolved MCP surface rendering: tool names, trail IDs, `trailheadId` values, member trail IDs, input/output schemas, versions, annotations, and deferred hints |
| `trails://examples/<trailId>` | Structured examples for an exposed trail, when the trail defines examples |
| `trails://trail/<trailId>` | MCP-visible graph facts for an exposed trail: identity, intent, visibility, composition, resource and signal references, and rendered MCP tool metadata |

Use `mcpResources: false` to disable MCP resource registration:

```typescript
await surface(graph, { mcpResources: false });
```

Use `mcpResources` to keep only a subset:

```typescript
await surface(graph, {
  mcpResources: { examples: false, graph: true, surfaceMap: true },
});
```

Graph resources are opt-in for general MCP hosts because they widen cold context for every exposed trail. The Trails operator enables them so agents can inspect high-signal graph facts without invoking another tool.

### Resource read policy

`resources/list` and `resources/read` resolve credentials through the same request-scoped `resolvePermit` boundary as tool calls. Verification runs once per request, including anonymous, metadata-only and empty-list requests. Invalid selected credentials fail even when resources would otherwise be public. A verified request permit takes precedence over the stdio host's `launchCredentials`; on the stdio (host) posture absence may use that launch permit, while a verification error cannot. No posture consults a `createContext` permit, and the fetch-shaped HTTP entry refuses launch credentials; see [MCP Over HTTP](mcp-http.md).

Without an `authorizeResourceRead` callback, static introspection remains public within the app's authored MCP population. Include/exclude selectors, intent, visibility, aliases and trailheads continue to determine that population. Apps can narrow reads with an explicit policy:

```typescript
import { PermissionError, Result } from '@ontrails/core';
import { surface } from '@ontrails/mcp';

await surface(graph, {
  resolvePermit,
  authorizeResourceRead: ({ permit, resource }) => {
    if (permit === undefined) {
      return Result.err(
        new PermissionError(`Private resource: ${resource.uri}`)
      );
    }
    return Result.ok();
  },
});
```

The callback receives the verified permit, possibly absent, and the canonical catalog descriptor. Trail-specific descriptors carry the actual `resource.trailId`; aggregates such as `trails://surface-map` have no trail ID. These descriptors do not copy a trail's invocation requirements, and reading a schema does not invoke its trail. Raw credentials remain with the credential resolver.

Return `Result.ok()` to allow a URI or `Result.err(new PermissionError(...))` to deny it. Resource listing omits permission-denied URIs; direct reads return the shared protocol error. Other policy errors fail the request. Every direct read verifies and evaluates policy again, so an earlier list or read grants no later access. Neither a connection nor an interleaved caller's result caches a grant. Unexpected callback exceptions use the public error renderer rather than exposing their messages.

URI policy does not hide tool descriptions or redact the surface-map aggregate. `tools/list` remains static. Apps that require member-level private discovery must deny unsafe aggregates until a shared filtered-discovery capability is implemented. Denying one URI alone does not establish global schema confidentiality. `buildMcpResources` remains a low-level catalog builder; app hosts using its raw `read` function must provide their own access boundary.

When migrating a resolver, expect calls from resource listing and reading as well as tool invocation, even without bearer credentials. Return no permit only for genuine credential absence; selected invalid credentials and verification failures must return errors. Stdio can retain explicit trusted host policy and remains outside OAuth. The fetch-shaped host uses the same request boundary on the network posture, where only `resolvePermit` or `bearerAuth` can admit a permit.

The resource naming is intentionally qualified: `McpResource`, `McpResources`, and `mcpResources` refer to MCP protocol resources. Trails `resource()` remains the infrastructure dependency primitive.

## Deferred Loading Hint

Trailhead tools may opt into deferred loading:

```typescript
await surface(graph, {
  trailheads: {
    governance: {
      description: 'Run project diagnostics and Warden guidance.',
      mcp: { loading: 'deferred' },
      trails: ['doctor', 'warden', 'warden.guide'],
    },
  },
});
```

Deferred loading is a compatibility hint under `_meta["ontrails/deferred"]`. It does not omit required tool schemas from `tools/list` in this release, so older MCP clients still receive a complete tool definition. Clients that understand the hint can prefer the surface-map resource and defer expensive schema inspection until they need the trailhead.

## Annotations

Trail intent maps directly to MCP tool annotations:

| Trail field | MCP annotation | Effect |
| --- | --- | --- |
| `intent: 'read'` | `readOnlyHint: true` | Tells the agent this tool does not modify state |
| `intent: 'destroy'` | `destructiveHint: true` | Warns the agent about destructive side effects |
| `idempotent: true` | `idempotentHint: true` | Tells the agent repeated calls are safe |
| `description` | `title` | Human-readable tool title |

```typescript
import { deriveAnnotations } from '@ontrails/mcp';

const annotations = deriveAnnotations(showTrail);
// { readOnlyHint: true, title: "Show entity details" }
```

Trails without intent produce empty annotations (MCP SDK defaults apply).

## Result Mapping

Trail results are mapped to MCP tool responses:

**Success:**

```typescript
Result.ok({ name: 'Alpha', type: 'concept' });
// -> {
//   content: [{ type: "text", text: '{"name":"Alpha","type":"concept"}' }],
//   structuredContent: { name: "Alpha", type: "concept" }
// }
```

**Error:**

```typescript
Result.err(new NotFoundError('Entity not found'));
// -> {
//   content: [{ type: "text", text: "Entity not found" }],
//   isError: true,
//   _meta: {
//     "ontrails/error": {
//       name: "NotFoundError",
//       category: "not_found",
//       code: -32001,
//       retryable: false,
//       message: "Entity not found",
//       surface: "mcp"
//     }
//   }
// }
```

Trail failures are MCP tool-result errors, not JSON-RPC protocol errors. The model-visible payload stays text-only on error, while `_meta["ontrails/error"]` contains the same JSON-RPC-family code rendering used by `mapSurfaceError('mcp', error)`. Both fields use the shared public error rendering: `TrailsError` messages are redacted, and unknown native errors return the generic `Internal server error` text without framework error metadata. Internal-category `TrailsError` instances also use the generic public message while keeping their taxonomy metadata. An unknown tool also answers an `isError` result, without `ontrails/error` metadata. Protocol errors remain reserved for invalid MCP requests such as unknown methods.

**Binary data:**

If the result contains a `BlobRef` declared with `blobRefSchema`, MCP renders the core descriptor into `structuredContent` and materializes bytes through MCP content entries. Image MIME types become image content:

```typescript
// -> { content: [{ type: "image", data: "<base64>", mimeType: "image/png" }] }
// -> { structuredContent: { file: { kind: "blob", name, mimeType, size, uri } } }
```

Unknown resource reads are protocol failures: `resources/read` returns SDK error code `-32602` with core-owned `data.category`, `data.name`, and `data.retryable`. Core resolves that method override; it does not change the `-32001` code in a trail's `isError` tool result. The default `not_found` code previously rendered as `-32601`; clients that matched that old code should update to `-32001` or read the taxonomy category. Error messages use the same public redaction policy in both cases.

## Progress Bridging

A trail's implementation can report progress via `ctx.progress`. On the MCP surface, these are bridged to MCP `notifications/progress`:

```typescript
const importTrail = trail('data.import', {
  implementation: async (input, ctx) => {
    for (let i = 0; i < items.length; i++) {
      await processItem(items[i]);
      ctx.progress?.({ type: 'progress', current: i + 1, total: items.length });
    }
    return Result.ok({ imported: items.length });
  },
});
```

The MCP client receives `notifications/progress` with `{ progressToken, progress: 1, total: 100 }`, then `{ progressToken, progress: 2, total: 100 }`, and so on.

Progress bridging activates only when the MCP client includes a `progressToken` in the tool call. Otherwise, `ctx.progress` calls are silently ignored.

## Filtering Trails

Not every trail should be exposed as an MCP tool. Use include/exclude filters:

```typescript
await surface(graph, {
  include: ['entity.**', 'search'],
});

// Or exclude specific trails
await surface(graph, {
  exclude: ['internal.debug', 'admin.reset'],
});
```

`*` matches one dotted namespace segment and `**` matches any depth. Excludes apply before include narrowing, and trails marked `visibility: 'internal'` stay hidden unless you include their exact trail ID.

## Operator Wayfinder Exposure

Wayfinder trails are internal read tools over saved graph artifacts and package evidence. Expose them on MCP only when the host operator wants agents to inspect facts directly, and include explicit trail IDs instead of widening the whole `wayfind.*` namespace.

The Trails operator MCP surface starts with selected first-class Wayfinder tools: `wayfind.overview`, `wayfind.search`, `wayfind.trails`, `wayfind.contract`, `wayfind.examples`, `wayfind.errors`, `wayfind.nearby`, `wayfind.impact`, `wayfind.adapters`, and `wayfind.diff`. It also enables `trails://trail/<trailId>` graph resources for exposed trails. The tools remain direct rather than one broad Wayfinder trailhead so agents can see read-only annotations, descriptions, output schemas, and permission boundaries at the tool boundary. The cohesive `trails wayfind` navigation grammar is a CLI accommodation over these graph-read trails; MCP keeps explicit tools until a server-owned workspace-root binding can safely expose file outline and combined selector behavior. Live-source outline stays on the local CLI until that binding exists. Adjacent saved-topo inspection stays grouped in the operator's existing `inspect` trailhead; unselected Wayfinder queries are not exposed by default.

Do not document or expose deferred Wayfinder ideas as if they exist. V0 has no semantic search, signposts, or `wayfind.implications`; the CLI text-query selector is deterministic indexed graph filtering, not semantic search.

## Trailhead Field Notes

Dense MCP surfaces can use trailheads to group related trails into fewer agent-facing tools. The current evidence ledger lives in [Trailhead Field Notes](surface-trailhead-field-notes.md). Read it before generalizing trailhead behavior to another app or surface. It records the first Trails operator MCP shaping pass, the shortened evidence window, what survived contact, and what remains deferred.

## Server Configuration

```typescript
await surface(graph, {
  name: 'myapp',
  version: '1.0.0',
  layers: [myAuthLayer, myRateLimitLayer],
  createContext: () => createTrailContext({ logger: myLogger }),
});
```

`surface(graph)` already derives the MCP server name and version from the topo identity. Pass `name` or `version` only when a specific surface instance needs to override them.

## Request Permits

`resolvePermit` receives credential candidates from each tool call. Its `ResolveMcpPermitInput` contains:

| Field | Meaning |
| --- | --- |
| `authorization` | The request's bearer authorization value when supplied by the host. |
| `bearerToken` | The token extracted from that value, or `undefined`. |
| `_meta` | This request's application metadata, or `undefined`; reserved protocol envelope fields remain SDK-owned. |

The resolver runs even when no bearer token is present, so it can consider credentials in application metadata or reject missing credentials according to the app's policy. It returns `Result` with a verified permit, no permit, or a verification error. Metadata is untrusted input: neither a claimed identity nor a protocol session proves authority. Stdio remains outside OAuth. A stdio host configures its own permit or token through `launchCredentials` for local policy. `createContext` never supplies identity: a permit it returns is discarded with a warning on every posture. A network host cannot use launch credentials, and `@ontrails/mcp/fetch` refuses protected trails without a resolver at build time.

`sessionId` has been removed from `ResolveMcpPermitInput` and `McpExtra`. Remove it from custom resolver destructuring and stop using it as an identity or trace identifier. Generate a request identifier in the host when one is needed. The MCP adapter does not cache a permit between calls: the same bearer and metadata reach the resolver again after intervening calls.

Application state uses explicit handles. A trail that creates state returns a handle in its output schema; subsequent trails accept that handle in their input schemas and check the caller's permit again. The handle identifies state and does not establish authority. See [ADR-0055](../adr/0055-mcp-stateless-core-on-sdk-v2.md#application-state-has-an-explicit-handle).

The [fetch-shaped host](mcp-http.md) uses the same request-scoped contract and adds HTTP `bearerAuth` and `oauth` options.

## SDK v2 Migration

`@ontrails/mcp` uses `@modelcontextprotocol/server` 2.x (minimum 2.4.0) as its peer. Install it alongside Trails `0.9.0`. Older releases keep the peer requirements they declared.

`surface(graph)` keeps its one-line stdio API. It uses the SDK's `serveStdio` entry so a connection can select modern `2026-07-28` or legacy protocol behavior. A package upgrade with a manually connected stdio transport does not establish modern support. For custom stdio setup, pass a factory instead of an existing instance:

```typescript
import { connectStdio, createServer } from '@ontrails/mcp';

const connection = await connectStdio(() => createServer(graph));
// Later, when the host shuts down:
await connection.close();
```

The SDK may construct a discovery probe before pinning the connection instance, so the factory must create a fresh server. `connectStdio` now returns the connection's close handle. The former `transport: 'stdio'` documentation described an option that never existed; remove that property from copied configurations.

### Custom capabilities and lifecycle

Pass `capabilities` to merge app-owned or experimental MCP capabilities with Trails' derived `tools` and `resources`. The merge preserves nested capability fields such as `tools.listChanged`. `onInitialized` runs after a legacy client completes `initialize`. `onClose` runs when that server instance's owned transport closes, including a discarded discovery probe. Both hooks may be synchronous or asynchronous. A thrown error or rejected promise is passed to `onError(error, phase)` with an `initialized` or `close` phase. Without `onError`, Trails reports it to stderr. An `onError` failure is contained and reported to stderr instead of becoming an unhandled rejection. Modern `2026-07-28` requests have no initialization handshake, so they do not call `onInitialized`. Discovery alone can be a temporary probe. For a dual-era server, send application notifications after an app-level request establishes an active connection.

`surface()` and `createMcpServer()` return narrow handles with `sendNotification(method, params)`. The legacy stdio example waits for the handshake and typechecks the payload against the app's notification map.

```typescript
type Notifications = {
  'notifications/acme/channel': { content: string };
};

const initialized = Promise.withResolvers<void>();
const server = await surface<Notifications>(graph, {
  capabilities: { experimental: { 'acme/channel': {} } },
  enableDiscover: false,
  onInitialized: () => initialized.resolve(),
  onError: (error, phase) => reportLifecycleFailure(phase, error),
});

await initialized.promise;
await server.sendNotification('notifications/acme/channel', {
  content: 'ready',
});
```

The managed server accepts `experimental`, `extensions`, `tools.listChanged` and `resources.listChanged`. Enabling resource notifications requires resource handlers. Capabilities such as prompts and subscriptions require additional request handlers. Use `createServer()` to install those handlers and call the SDK’s `registerCapabilities()` before connecting. If `connectLegacy()` fails to start a transport, the handle closes it and can accept a new transport.

For a direct custom transport, `createMcpServer()` exposes `connectLegacy(transport)`. The SDK's direct `Server.connect()` uses the legacy stateful protocol model. Use `surface()` or `connectStdio()` when the host needs modern protocol negotiation.

For a strict legacy stdio client that probes modern discovery but requires fallback, set `enableDiscover: false` on `surface()` or `connectStdio()`. The default remains `true`. Tool and resource derivation, authorization, and request-scoped permit resolution stay the same. Vendor-specific capability behavior remains in the app.

Non-image `BlobRef` results now contain SDK-valid embedded binary resources: `{ type: 'resource', resource: { uri, mimeType, blob } }`, where `blob` is base64. The old flat resource entry was invalid. This change reads and buffers non-image streams as well as image streams; it does not advertise a `blob://` resource reader. Custom content consumers must read the nested `resource` object. Trail output descriptors in `structuredContent` keep their existing shape.

The SDK migration covered stdio and the SDK dependency. The [fetch-shaped handler](mcp-http.md) and negotiated output rendering described above also use SDK v2. Trails does not advertise subscriptions or additional-input exchanges.

SDK 2.4.0's client can lose its `onprogress` callback when one pipe read contains a progress notification and its tool result: notification dispatch is deferred while the result removes the callback. The server's stdio tests validate progress payloads and ordering on the wire. This migration does not patch the client SDK.

## AbortSignal Propagation

The MCP client's abort signal is propagated through to `TrailContext.abortSignal`. If the client cancels a tool call, the trail's implementation sees the aborted signal.

```typescript
const longTask = trail('long.task', {
  implementation: async (input, ctx) => {
    for (const item of items) {
      if (ctx.abortSignal?.aborted) {
        return Result.err(new CancelledError('Task cancelled'));
      }
      await processItem(item);
    }
    return Result.ok('done');
  },
});
```

## Layers

The MCP surface accepts execution layers in its options and uses `composeLayers()` from `@ontrails/core` to wrap execution before the implementation.

No MCP-specific layers ship in v1. The infrastructure is wired for surface-scoped behavior such as rate limiting, caching, or auth layers, but these layers are not topo primitives or graph nodes.

## Building Tools Without `surface()`

For advanced use cases, build the tool definitions directly:

```js
import { fromJsonSchema, McpServer } from '@modelcontextprotocol/server';
import { deriveMcpTools } from '@ontrails/mcp';

const server = new McpServer({ name: 'myapp', version: '1.0.0' });
const result = deriveMcpTools(graph, {
  include: ['entity.**', 'search'],
});

if (result.isErr()) {
  throw result.error;
}

// result.value is McpToolDefinition[] -- register them with your own MCP server instance
for (const tool of result.value) {
  server.registerTool(
    tool.name,
    {
      description: tool.description,
      inputSchema: fromJsonSchema(tool.inputSchema),
      outputSchema: tool.outputSchema && fromJsonSchema(tool.outputSchema),
      annotations: tool.annotations,
      _meta: tool._meta,
    },
    async (args, ctx) => {
      const output = await tool.handler(args, {
        abortSignal: ctx.mcpReq.signal,
      });
      return { ...output, content: [...output.content] };
    }
  );
}
```

Each `McpToolDefinition` includes a `trailId` field containing the original trail ID (e.g. `'entity.show'`). This is useful for logging, filtering, or routing when managing tool definitions outside of `surface()`.

For versioned trails, the tool input schema includes a surface-owned `trailVersion` parameter. MCP handlers strip it before trail input validation and forward the selected live version or marker prefix to the shared execution pipeline. The `versions` field on each tool lists the live rendered versions; archived historical entries remain inspectable through topo artifacts but are not runtime tool targets.
