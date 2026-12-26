# @ontrails/mcp

MCP surface adapter. One `surface()` call turns a topo into an MCP server with tool definitions, annotations, and progress bridging -- all derived from the trail contracts.

## Usage

```typescript
import { trail, topo, Result } from '@ontrails/core';
import { surface } from '@ontrails/mcp';
import { z } from 'zod';

const greet = trail('greet', {
  input: z.object({ name: z.string().describe('Who to greet') }),
  output: z.object({ greeting: z.string() }),
  intent: 'read',
  examples: [
    {
      expected: { greeting: 'Hello, Ada!' },
      input: { name: 'Ada' },
      name: 'Ada',
    },
  ],
  implementation: (input) => Result.ok({ greeting: `Hello, ${input.name}!` }),
});

const graph = topo('myapp', { greet });
await surface(graph);
```

This starts an MCP server over stdio with a `myapp_greet` tool. The tool gets `readOnlyHint: true`, JSON Schema input, JSON Schema output, and structured examples -- all derived from the trail definition.

For more control, build the tools yourself:

```js
import { fromJsonSchema, McpServer } from '@modelcontextprotocol/server';
import { deriveMcpTools } from '@ontrails/mcp';

const server = new McpServer({ name: 'myapp', version: '1.0.0' });
const result = deriveMcpTools(graph);
if (result.isErr()) throw result.error; // ValidationError on tool-name collision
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

`deriveMcpTools` returns `Result<McpToolDefinition[], Error>` rather than a bare array. It returns `Result.err(ValidationError)` if two trails derive the same MCP tool name. Each `McpToolDefinition` includes a `trailId` field that records which trail the tool was derived from.

## Portable HTTP Entry

Import `createFetchHandler` from `@ontrails/mcp/fetch` to obtain `{ fetch, close }` for Bun or Hono. The subpath avoids stdio imports and serves modern MCP plus legacy stateless HTTP. Hostnames default to loopback only; browser origins require an explicit exact HTTP(S) allowlist. Actual request Authorization and application metadata reach the existing permit resolver, and `bearerAuth` adds non-OAuth HTTP Bearer gating (`401` + `WWW-Authenticate: Bearer` across `initialize`, `server/discover`, `tools/list`, `tools/call`, and resource requests without verifying tokens twice). See [MCP Over HTTP](../../docs/surfaces/mcp-http.md) for the Bun and Hono attachments, validation rules, OAuth discovery and per-tool HTTP challenges, and live-client qualification.

For Bun hosts, `@ontrails/mcp/bun` exports `createApp` and `surface` to wire `/mcp`, optional `/health`, `bearerAuth`, and graceful shutdown with `drainResources()`:

```typescript
import { topo } from '@ontrails/core';
import { surface } from '@ontrails/mcp/bun';
import { createStaticBearerAdapter } from '@ontrails/permits';

const token = process.env.MCP_OPERATOR_TOKEN;
if (!token) {
  throw new Error('MCP_OPERATOR_TOKEN is required');
}

const graph = topo('operator', {});
const running = await surface(graph, {
  bearerAuth: createStaticBearerAdapter({ token }),
  health: true,
  port: 3000,
});
await running.close();
```

## API

| Export | What it does |
| --- | --- |
| `surface(graph, options?)` | Start an MCP server with all trails as tools |
| `createMcpServer(graph, options?)` | Build a transport-portable server with narrow lifecycle and notification controls |
| `createServer(graph, options?)` | Build the underlying SDK server for advanced custom hosts |
| `connectStdio(factory, options?)` | Serve fresh server instances over protocol-aware stdio |
| `deriveMcpTools(graph, options?)` | Build tool definitions without starting a server |
| `buildMcpResources(graph, tools, config?)` | Build MCP resource listings and read handlers for cold context |
| `deriveToolName(appName, trailId)` | Compute the MCP tool name from app and trail IDs |
| `deriveAnnotations(trail)` | Extract MCP annotations from trail intent, idempotency, and description |
| `createMcpProgressCallback(extra)` | Bridge `ctx.progress` to MCP `notifications/progress` |

See the [API Reference](../../docs/reference/api-reference.md) for the full list.

## Server Extensions

Custom hosts can add experimental capabilities while preserving Trails' derived `tools` and `resources` capabilities. Use `surface<ChannelNotifications>(graph, options)` to check both method names and payloads. For a legacy connection, wait for `onInitialized` before sending notifications.

```typescript
import { surface } from '@ontrails/mcp';

type ChannelNotifications = {
  'notifications/acme/channel': {
    content: string;
    meta: { deliveryId: string };
  };
};

const initialized = Promise.withResolvers<void>();
const channel = await surface(graph, {
  capabilities: { experimental: { 'acme/channel': {} } },
  enableDiscover: false,
  onInitialized: () => initialized.resolve(),
  onError: (error, phase) => console.error(phase, error),
});

await initialized.promise;
const ready: ChannelNotifications['notifications/acme/channel'] = {
  content: 'ready',
  meta: { deliveryId: 'delivery-1' },
};
await channel.sendNotification('notifications/acme/channel', ready);
```

`onClose` runs when an individual server instance closes, including a discarded discovery probe. Modern MCP has no initialization handshake. Apps that support both eras can send notifications in response to an app-level request once the connection is established.

Lifecycle hooks may be synchronous or asynchronous. A thrown error or rejected promise is passed to `onError(error, phase)` with an `initialized` or `close` phase. Without `onError`, Trails reports it to stderr. An `onError` failure is also contained and reported to stderr instead of becoming an unhandled rejection.

`createMcpServer()` is the narrow custom-transport handle. Its `connectLegacy(transport)` method deliberately opts into the SDK's legacy connection model. Use `surface()` or `connectStdio()` when the host needs modern protocol negotiation.

The managed server accepts `experimental`, `extensions`, `tools.listChanged` and `resources.listChanged`. Enabling resource notifications requires resource handlers. Capabilities such as prompts and subscriptions require additional request handlers. Use `createServer()` to install those handlers and call the SDK’s `registerCapabilities()` before connecting. If `connectLegacy()` fails to start a transport, the handle closes it and can accept a new transport.

`enableDiscover` defaults to `true`. Set it to `false` only for strict legacy stdio clients that must receive a method-not-found response to `server/discover` before falling back to `initialize`. The option does not change authorization or permit resolution. Trails does not implement vendor channel semantics; the capability name, notification methods, payloads, and bridge lifecycle remain app-owned.

## Request credential resolution

Custom hosts can call `resolveMcpPermit(options, extra)` to apply the same per-request credential policy as the tool and resource handlers. Use `credentialPosture: 'network'` for remote requests. Pass the raw authorization value and untrusted `_meta` separately. An error stops dispatch, including for public tools. A resolved identity still needs the selected trail's scope check.

A configured `resolvePermit` receives each request's raw `authorization`, best-effort `bearerToken` and untrusted application `_meta`. It owns the accepted credential source and syntax. An opaque key in Authorization can therefore reach that policy without first passing Bearer parsing. Metadata fields and tool arguments are never promoted into header credentials. HTTP header candidates require a real hosting adapter; the core does not synthesize them from `_meta`.

Return `Result.ok(null)` or `undefined` only when no accepted credential was selected. A selected malformed or invalid credential, lookup miss or operational failure must return an error; it stops even a public tool before launch-permit fallback or execution. Choose precedence before verification and never fall back to another candidate after selected failure. A Bearer-only policy must reject malformed presented Bearer credentials itself.

Two credential postures exist (`credentialPosture` on the derive and server options). On the `host` posture, which stdio uses, explicit host-provided `extra.permit` keeps its precedence and, when the configured resolver returns absence, the permit from `launchCredentials` applies as the launcher's own policy; a resolver error cannot use that fallback. A `createContext` permit is discarded on both postures. On the `network` posture, which `@ontrails/mcp/fetch` always sets, identity enters only through a verifier (`resolvePermit`, or `bearerAuth` on the fetch entry): launch credentials are refused, `extra.permit` is ignored, a presented bearer with no resolver is an `AuthError` rather than absence, and a surface that exposes protected trails without a resolver is refused at build time with a `ValidationError` listing the trails. Resolver absence means anonymous: public trails run, protected trails fail at enforcement.

Migration for apps that seeded a permit through `createContext` on a network host: move the credential into a verifier passed as `resolvePermit` (a JWKS or opaque adapter from `@ontrails/permits`, called through its `resolvePermitFromInput` helper so that adapter errors become `AuthError`), and keep `createContext` for the logger, extensions and resources it still seeds. `--dev-permit` is not a migration path for network surfaces.

### Launch credentials on stdio

A stdio host can accept the CLI's permit vocabulary from its own launch: `--permit '<json>'`, `--dev-permit` and `--token <value>`, plus a token from an environment variable the host names. `readMcpLaunchCredentials({ argv, env, tokenEnv })` reads them, and the `launchCredentials` option hands them to the surface:

```typescript
import { readMcpLaunchCredentials, surface } from '@ontrails/mcp';

const launchCredentials = readMcpLaunchCredentials({
  argv: process.argv.slice(2),
  env: process.env,
  tokenEnv: 'MYAPP_TOKEN',
}).unwrap();
await surface(app, { launchCredentials });
```

A host with a fixed local permit passes it directly, as `launchCredentials: { permit }`. `createContext` seeds execution context only: a permit it returns is discarded with a warning.

The surface reconciles them once through `reconcilePermit` from `@ontrails/permits` on the `in-process` posture, the same reconciliation the CLI calls. The kinds are mutually exclusive. A token is verified through `resolvePermit` and stamped `verified`. `--permit` and `--dev-permit` are asserted kinds, stamped `asserted` and `synthetic`, and are admitted only when the asserted-kinds policy allows them: by default when the app declares no `auth` resource, otherwise only through an explicit `assertedKinds` policy the launcher does not control. A request's own verified identity still wins; the launch permit is what a request falls back to when it carries none. A launch permit past its `expiresAt` is reconciled again and refused if it is still expired, a verifier that fails or throws is retried on the next request, and a custom host calling `resolveMcpPermit` with launch credentials must pass the surface `graph`. The reader takes `--dev-permit=true` or `=false` and rejects other values, and a named token variable that is set but empty is an error. The `network` posture refuses launch credentials at build time.

Tool invocation and resource list/read requests share one internal request permit-resolution seam. Resource requests resolve once, then evaluate optional `authorizeResourceRead({ permit, resource })` policy against canonical catalog descriptors. Return `Result.ok()` to allow a URI or a `PermissionError` to deny it. Listing omits permission-denied URIs; direct reads reject them, and other errors fail the request. The descriptor carries a real `trailId` for trail-specific resources and none for aggregates. Without explicit read policy, the authored static resource population remains public.

Resolvers now receive resource requests even without bearer credentials. Every read rechecks; prior lists and other callers grant no authority. On the host posture, the launch permit is available only after request-credential absence, never after verification failure. No posture consults a `createContext` permit. Resource policy does not alter static tool discovery or redact the surface-map aggregate; deny unsafe aggregates when private member-level discovery is required. See [resource read policy](../../docs/surfaces/mcp.md#resource-read-policy) for configuration and migration guidance. Trails reads no credentials from query parameters or application cookies.

## Annotations

Trail intent, idempotency, and description map directly to MCP annotations:

| Trail field | MCP annotation |
| --- | --- |
| `intent: 'read'` | `readOnlyHint: true` |
| `intent: 'destroy'` | `destructiveHint: true` |
| `idempotent: true` | `idempotentHint: true` |
| `description` | `title` |

No manual annotation definitions. The contract is the source of truth.

## Schemas and Examples

MCP tool definitions include the trail's input schema and, when declared, its `outputSchema`. Modern MCP returns the authored output directly in `structuredContent`, including arrays, scalars, and `null`. Legacy MCP and standalone `deriveMcpTools()` keep the `{ data: ... }` envelope for schemas without an object root. See [Output Schema and Examples](../../docs/surfaces/mcp.md#output-schema-and-examples).

Trail examples are rendered as structured metadata under `_meta["ontrails/examples"]`. Each rendered example preserves its input, expected output or error, a success/error kind, and provenance pointing back to the authored `trail.examples` field.

## MCP resources and deferred loading

Cold context is rendered through MCP resources, not extra Trails resources. `surface(graph)` and `createServer(graph)` expose MCP resources by default:

- `trails://surface-map` lists the resolved MCP tool rendering, including ordinary tools, trailhead tools, schemas, versions, deferred hints, and member trail IDs.
- `trails://examples/<trailId>` exposes structured examples for exposed trails that define examples.
- `trails://trail/<trailId>` exposes MCP-visible graph facts for an exposed trail when graph resources are enabled.

Disable resource rendering only when the host needs a minimal MCP capability surface:

```typescript
await surface(graph, { mcpResources: false });
```

Or choose a narrower resource set:

```typescript
await surface(graph, {
  mcpResources: { examples: false, graph: true, surfaceMap: true },
});
```

Graph resources are opt-in for general MCP hosts because they widen cold context for every exposed trail. The Trails operator enables them so agents can inspect high-signal graph facts without invoking another tool.

Trailhead definitions may set `mcp: { loading: 'deferred' }`. In this release, deferred loading is a compatibility hint under `_meta["ontrails/deferred"]`; the MCP tool schema remains present so clients that do not understand deferred loading continue to work.

## Tool naming

Trail IDs become MCP tool names with the app prefix: `entity.show` in app `myapp` becomes `myapp_entity_show`. Dots and hyphens become underscores, everything lowercase.

## Resource resolution

Declared resources on each trail are resolved into the context before the implementation receives input.

## Progress bridge

Implementations report progress through `ctx.progress`. On MCP, these bridge to `notifications/progress` when the client sends a `progressToken`:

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

## Filtering

```typescript
await surface(graph, { include: ['entity.**', 'search'] });
await surface(graph, { exclude: ['internal.debug'] });
```

`*` matches one dotted segment and `**` matches any depth. Trails declared with `visibility: 'internal'` stay hidden unless you include their exact trail ID.

## Installation

Since the SDK v2 migration, `@ontrails/mcp` has `@modelcontextprotocol/server` 2.x (minimum 2.4.0) as its peer. The published `0.9.0` release carries this requirement.

```bash
bun add @ontrails/mcp '@modelcontextprotocol/server@^2.4.0'
```

See [SDK v2 Migration](../../docs/surfaces/mcp.md#sdk-v2-migration) for the stdio factory API and embedded binary content changes.
