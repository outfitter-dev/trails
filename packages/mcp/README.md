# @ontrails/mcp

The MCP surface for Trails. One `surface()` call turns a topo into an MCP server with tool definitions, annotations, and progress bridging -- all derived from the trail contracts.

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

`deriveMcpTools()` returns the tool definitions without starting a server. See [Register the tools on your own server](../../docs/surfaces/mcp.md#register-the-tools-on-your-own-server). It returns a `Result`, with a `ValidationError` if two trails derive one tool name.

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

A configured `resolvePermit` receives each request's raw `authorization`, a best-effort `bearerToken` and untrusted application `_meta`. It chooses which source and syntax to accept, so an opaque key in Authorization reaches it without Bearer parsing first. HTTP header candidates come from a real hosting adapter; the core never builds them from `_meta`.

`credentialPosture` on the derive and server options selects one of two postures. `@ontrails/mcp/fetch` always uses `network`; see [the network credential posture](../permits/README.md#the-network-credential-posture) for its rules and for how a resolver must report failure. Stdio uses `host`, where an explicit `extra.permit` from the host keeps its precedence, and the permit from `launchCredentials` applies when the resolver finds no credential. A resolver error never falls back to it. A `createContext` permit is discarded on both.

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

Tool calls, resource lists and resource reads share one permit resolution. The [resource read policy](../../docs/surfaces/mcp.md#resource-read-policy) covers `authorizeResourceRead` and what the policy does not hide.

## What the tools contain

The [MCP surface guide](../../docs/surfaces/mcp.md) owns these rules:

- [Tool names](../../docs/surfaces/mcp.md#how-trail-ids-map-to-tool-names) and [annotations](../../docs/surfaces/mcp.md#annotations), derived from the trail ID, intent, idempotency and description.
- [Output schemas and examples](../../docs/surfaces/mcp.md#output-schema-and-examples), including the `{ data: ... }` wrapper for older clients.
- [MCP resources](../../docs/surfaces/mcp.md#mcp-resources) such as `trails://surface-map`, and the `mcpResources` option.
- [Trailheads](../../docs/surfaces/surface-trailheads.md) and the deferred loading hint.

## Resource resolution

Declared resources on each trail are resolved into the context before the implementation receives input.

## Progress bridge

`ctx.progress` becomes MCP `notifications/progress` when the client sends a `progressToken`. See [Progress](../../docs/surfaces/mcp.md#progress).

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
