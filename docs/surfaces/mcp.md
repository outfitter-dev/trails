---
description: Give agents your trails as MCP tools, choose which tools they see and who they run as, check the server by hand, and look up every rule for names, schemas, results, resources and annotations.
---

# MCP Surface

The MCP [surface](../lexicon.md#surface) turns every trail in your [topo](../lexicon.md#topo) into a tool that an agent can call over the [Model Context Protocol](https://modelcontextprotocol.io). By the end of this page an agent can use the peaks app, sees only the tools you chose, and you can tell from a raw message what it received.

You need the app from [Getting Started](../start/getting-started.md), with the `hello` and `peak.show` trails. The examples name its topo `my-app`. If yours has another name, tool names start with that name instead.

## Open the app to an agent

If you have not added the surface yet, add it and install what it needs:

```bash
bunx trails add surface mcp --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'
bun install
```

That writes `bin/mcp.ts`, which opens the topo over stdin and stdout. The part that matters is one call:

```typescript
import { surface } from '@ontrails/mcp';

import { app } from '../src/app.js';

await surface(app);
```

The agent starts this file itself. Most MCP clients take a command and its arguments, in a form like this one:

```json
{
  "mcpServers": {
    "peaks": { "command": "bun", "args": ["/path/to/my-app/bin/mcp.ts"] }
  }
}
```

The agent now has two tools, `my_app_hello` and `my_app_peak_show`. Their descriptions, input schemas, output schemas and examples all come from the trails.

To serve remote agents over a URL instead, see [MCP Over HTTP](mcp-http.md).

## Shape what the agent sees

### Leave trails out

```typescript
await surface(app, { exclude: ['hello'] });
```

`include` narrows the surface to matching trail IDs, and `exclude` is applied first. `*` matches one dotted segment and `**` matches any depth. A trail with `visibility: 'internal'` stays hidden unless `include` names its exact ID.

### Rename or group tools

Add `mcp` bindings to the `surfaces` [overlay](../lexicon.md#overlay) in `src/app.ts`, before the generated `scaffold` entry. If `trailsOverlays` already has a `surfaceOverlay()`, add the `mcp` key to that call, because a second one fails with `Duplicate "surfaces" overlay namespace`:

```typescript
import { surfaceOverlay, topo } from '@ontrails/core';

export const trailsOverlays = [
  surfaceOverlay({
    mcp: {
      // A string adds a second tool for one trail, with exactly this name.
      find_peak: 'peak.show',
    },
  }),
  // ...the generated scaffold entry
];
```

A list, such as `peaks: ['peak.show', 'peak.list']`, makes one grouped tool instead of one tool for each trail. Use it when an agent has too many tools to scan. [Trailheads](surface-trailheads.md) is the guide to that.

The generated `bin/mcp.ts` passes `trailsOverlays` to `surface()` as `overlays`; if you wrote your own entry file, pass it yourself. [Overlay bindings](#overlay-bindings) has the rules.

### Say who the tools run as

A trail with a [permit](../lexicon.md#permit) refuses anonymous callers. Over stdio one process serves one client, so you set the identity when you open the surface:

```typescript
await surface(app, {
  launchCredentials: {
    permit: { actors: [], id: 'local-agent', scopes: ['peak:write'] },
  },
});
```

[Launch credentials](../../packages/mcp/README.md#launch-credentials-on-stdio) covers reading a permit or token from the command line or the environment, and [Permits](../guides/permits.md) covers declaring scopes and testing a refusal.

## Check it

Send the messages an agent would send. This asks for one peak:

```bash
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"probe","version":"0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"my_app_peak_show","arguments":{"id":"rainier"}}}' \
  | bun bin/mcp.ts
```

The last line of output is the result, reformatted here:

```json
{
  "result": {
    "content": [
      { "type": "text", "text": "{\"elevationM\":4392,\"name\":\"Mount Rainier\"}" }
    ],
    "structuredContent": { "elevationM": 4392, "name": "Mount Rainier" }
  },
  "jsonrpc": "2.0",
  "id": 2
}
```

Replace the last message with `{"jsonrpc":"2.0","id":2,"method":"tools/list"}` to see the tools as the agent sees them.

## When a tool fails

**`Unknown tool: peak_show`.** The name is missing its prefix, or the tool is not exposed. Names start with the topo name, as in `my_app_peak_show`. If the name is right, check `exclude`, `visibility`, and whether a list binding has grouped the trail: a grouped trail no longer has a tool of its own.

**`No permit provided`.** The tool is listed, but the trail needs scopes and the caller has no identity. Set `launchCredentials` on stdio, or a [verifier](mcp-http.md#ask-for-a-credential) over HTTP.

**The client reports invalid JSON or disconnects.** Over stdio, stdout belongs to the protocol, and any other line printed there breaks the stream. Usually the cause is a `console.log`. Change it to `ctx.logger` or `console.error`, which both write to stderr. The other cause is a console sink that you added yourself, because `createConsoleSink()` writes debug and info lines to stdout. Send them to stderr:

```typescript
import { createConsoleSink } from '@ontrails/observability';

export const app = topo('my-app', hello, peak, {
  observe: { log: createConsoleSink({ stderr: true }) },
});
```

`@ontrails/observability` is a separate package; add it at the same version as the others.

**`overlay mcp binding "find-peak" is not an MCP-safe tool name`.** A string binding is published exactly as written, so it can only use lowercase letters, digits and underscores.

For other symptoms, see [Troubleshooting](../guides/troubleshooting.md).

## Tools

### How trail IDs map to tool names

The name is the topo name, an underscore, and the trail ID, all in lowercase, with dots and hyphens turned into underscores.

| Topo | Trail ID | Tool |
| --- | --- | --- |
| `my-app` | `hello` | `my_app_hello` |
| `my-app` | `peak.show` | `my_app_peak_show` |

`deriveToolName('my-app', 'peak.show')` from `@ontrails/mcp` returns the same name. Two tools that end up with one name are refused with a `ValidationError` that names both.

### Overlay bindings

- A **string** adds a tool synonym for one trail. The binding name is the tool name, without the topo prefix. The synonym shares the trail's schema, annotations and handler. It must resolve to exactly one trail and use only `[a-z0-9_]`.
- A **list** makes a [trailhead](surface-trailheads.md): one grouped tool, called with `{ trail, input }` and answering `{ trail, output }`.

Both accept dotted globs such as `peak.*`. `trails compile` records the bindings in `trails.lock` under `overlays.surfaces`, and derives the graph's trailhead facts from the lists. [Surface accommodations](../concepts/surface-accommodations.md) and [ADR-0050](../adr/0050-surface-accommodations-preserve-trail-identity.md) explain when a binding should be another trail instead.

Bindings are checked before the surface's `include`, `exclude` and `intent` filters apply. A filter then narrows a group to the trails that are left, and removes a group or synonym with none left. It cannot hide a mistake: two groups that share a trail, or a name that is already a tool, are refused even when a filter would drop one side.

### Annotations

Trails derives the MCP annotations from the contract. You do not write them.

| Trail field | Annotation | What it tells the agent |
| --- | --- | --- |
| `intent: 'read'` | `readOnlyHint: true` | The tool does not change state |
| `intent: 'destroy'` | `destructiveHint: true` | The tool can remove something |
| `idempotent: true` | `idempotentHint: true` | Repeating the call is safe |
| `description` | `title` | The tool's readable title |

A trail with no intent gets no hint, so the client applies its own defaults. `deriveAnnotations(trail)` returns the same object.

### Input schema

The agent sees the trail's Zod input as JSON Schema, with each `.describe()` as a `description`:

```json
{
  "type": "object",
  "properties": {
    "id": {
      "type": "string",
      "description": "Short name of the peak, such as \"rainier\""
    }
  },
  "required": ["id"]
}
```

The schema also carries numeric bounds, integer and multiple-of checks, string lengths and patterns, and array lengths, on nested fields too. Runtime validation always uses the Zod schema, so where JSON Schema cannot say the same thing, the tool list is the looser of the two:

- A pattern with flags is left out, because JSON Schema patterns have no flags.
- Checks that follow a transform, such as trimming or a case change, are left out. They apply when the tool is called.
- URL and other string formats appear as lengths and patterns, so Unicode URLs that the trail accepts are not rejected by a client.
- A minimum length that may count Unicode differently from the client is published as `ceil(minLength / 2)`.

A versioned trail also takes `trailVersion`, a live version number or marker prefix. It is removed before the trail's input is validated. The argument's description names the live versions and marks the deprecated ones with their successor.

A call that selects a deprecated version still runs. Its result carries `_meta["ontrails/deprecation"]`, on failures too: the version, and the successor, migration steps and note that the trail records.

### Dry run

A tool that writes or destroys and [supports dry run](../guides/resources.md#dry-run) takes an optional boolean `dryRun`. With `dryRun: true` the trail runs without making a change, and the result carries `_meta["ontrails/dryRun"]: true`, on failures too. Check for that key: a server older than the argument ignores it and makes the change.

- A tool that does not offer the argument still refuses `dryRun: true` when its trail cannot do a dry run.
- A trail whose own input has a `dryRun` field keeps that field.
- On a trailhead tool, put `dryRun` inside `input`. Beside it, the call is refused.

### Output schema and examples

When a trail declares `output`, the tool advertises it as `outputSchema`, and the result carries the value in `structuredContent`.

| Client | A list, scalar, `null` or union output |
| --- | --- |
| Modern MCP (`2026-07-28`) | Returned as it is |
| Older MCP, and `deriveMcpTools()` | Wrapped as `{ data: ... }`, in both the schema and the value |

Older MCP requires an object at the root. The wrapper applies whenever the schema has no top-level `type: "object"`, which includes a union whose members are all objects. `trails://surface-map` shows the same schema as `tools/list` for each kind of client.

A versioned trail can return a different shape for an older `trailVersion`. When its live versions differ, `outputSchema` lists each version's shape under `anyOf`, because clients check every result against the schema. The wrapper then applies to each version on its own.

Examples appear under `_meta["ontrails/examples"]` with their input, expected output or error, a success or error kind, and a pointer back to `trail.examples`. An agent does not need to find them in the description. A trailhead tool lists the examples of its member trails, each with its input and expected output in the same `{ trail, input }` and `{ trail, output }` form that a call uses.

## Results

### Success and failure

A success returns the output as JSON text and as `structuredContent`, as shown above. A failure is a tool result with `isError`, not a protocol error, so the agent can read it and try again:

```json
{
  "_meta": {
    "ontrails/error": {
      "category": "not_found",
      "message": "No peak named \"olympus\"",
      "name": "NotFoundError",
      "retryable": false,
      "code": -32001,
      "surface": "mcp"
    }
  },
  "content": [{ "type": "text", "text": "No peak named \"olympus\"" }],
  "isError": true
}
```

- `code` is the JSON-RPC code for the error's category, the one `mapSurfaceError('mcp', error)` returns.
- Messages are redacted. An internal `TrailsError` gets a generic message and keeps its metadata.
- An error that is not a `TrailsError` returns `Internal server error` with no metadata. An unknown tool also has no metadata.
- Protocol errors are kept for invalid MCP requests, such as an unknown method.
- `resources/read` for an unknown URI is a protocol error with code `-32602` and `category`, `name`, `retryable` and the requested `uri` in its `data`. A `not_found` error once had the code `-32601`; a client that matched it should use `-32001` or read the category.

### Files, images and audio

A `BlobRef` in the output, declared with `blobRefSchema`, becomes a descriptor in `structuredContent` plus an entry in `content` that holds the bytes in base64:

- An image is `{ type: 'image', data, mimeType }`.
- A sound file is `{ type: 'audio', data, mimeType }`. A client on protocol version `2024-11-05`, which has no audio content, gets a `resource` entry instead.
- Anything else is `{ type: 'resource', resource: { uri, mimeType, blob } }`.

Streams are read into memory first. There is no reader for `blob://` URIs.

### Progress

A long implementation reports progress through `ctx.progress`:

```typescript
export const importPeaks = trail('peak.import', {
  implementation: async (input, ctx) => {
    for (const [index, id] of input.ids.entries()) {
      await importPeak(id);
      ctx.progress?.({
        current: index + 1,
        message: `Imported ${id}`,
        total: input.ids.length,
        ts: new Date().toISOString(),
        type: 'progress',
      });
    }
    return Result.ok({ imported: input.ids.length });
  },
  input: z.object({ ids: z.array(z.string()) }),
  intent: 'write',
  output: z.object({ imported: z.number() }),
});
```

The client receives `notifications/progress` with `{ progressToken, progress: 1, total: 3, message: 'Imported …' }`, and so on. Leave out `total` when you do not know it. MCP requires `progress` to rise each time, so an event that repeats or lowers `current` is not sent, and neither is a `progress` event without `current`. `start` and `complete` events without numbers count up from 0, so a call can report several phases. If the call has no `progressToken`, the reports are ignored. The SDK 2.4.0 client can drop the last report when it arrives together with the result.

### Cancellation

When the client cancels a call, `ctx.abortSignal` is aborted. A long implementation should check it and return a `CancelledError`.

## MCP resources

An MCP resource is a document the agent can read when it needs one. It is unrelated to a Trails [`resource()`](../guides/resources.md), which is an infrastructure dependency. The code keeps them apart as `McpResource` and `mcpResources`.

| URI | Contents | Default |
| --- | --- | --- |
| `trails://surface-map` | Every tool: name, trail ID or trailhead ID and members, schemas, versions, annotations, loading hints | On |
| `trails://graph/overview` | An overview of the app's graph | Off |
| `trails://<kind>/<id>` | Saved facts for one graph entry, such as `trails://trail/order.create` | Off |

`mcpResources: false` turns them all off, and `mcpResources: { surfaceMap: false }` drops only the surface map. A trail's examples are in its tool's `_meta["ontrails/examples"]`.

### Graph resources

Graph resources let an agent read one entry of the graph by address, without a query. They read through a trail of yours that this server already offers as a tool. Name that trail and map each request to its input:

```typescript
import { surface } from '@ontrails/mcp';

await surface(app, {
  mcpResources: {
    graph: {
      kinds: ['trail', 'resource'],
      trail: 'graph.read',
      input: (request) =>
        request.type === 'overview'
          ? { overview: true }
          : {
              id: request.id,
              include: request.include,
              kind: request.kind,
              view: request.view,
            },
    },
  },
});
```

A read runs the trail as its tool call does, with the same permit, layers, validation and output. A resource therefore never tells a caller more than the tool would, and a client that supports only tools loses nothing. Creating the server throws if the trail is not one of its own tools, or does not declare `intent: 'read'`. A trail that is only a member of a trailhead does not count. Return `undefined` from `input` for a request your trail cannot answer, and the URI is not found. If you do that for the overview, it is not listed.

- `<id>` is one percent-encoded segment. Each entry has one spelling, the one that `encodeURIComponent` gives.
- `?view=contract` asks for the contract instead of the default `describe` view.
- `?include=examples,errors` asks for extra facts. Your trail decides which names it knows.
- Any other parameter is a validation error.

`resources/list` holds only the surface map and the overview. `resources/templates/list` has one template for each kind, so a large graph does not flood the list.

The Trails operator server, `apps/trails/src/mcp.ts`, reads graph resources through `wayfind.navigate` for every kind that Wayfinder knows: `trail`, `resource`, `signal`, `entity`, `surface`, `trailhead` and `version`. They describe the project in the server's working directory and come only from its saved `trails.lock`, so a URI returns the same facts until the lock changes. In a workspace the facts are grouped by app. To read the running code, call the tool with `source: 'live'`.

### Resource read policy

By default any caller may list and read these resources. A graph resource also needs whatever permit its trail declares. To narrow access further, return an error from `authorizeResourceRead`:

```typescript
import { PermissionError, Result } from '@ontrails/core';
import { surface } from '@ontrails/mcp';

await surface(app, {
  authorizeResourceRead: ({ permit, resource }) =>
    permit === undefined
      ? Result.err(new PermissionError(`Private resource: ${resource.uri}`))
      : Result.ok(),
  resolvePermit,
});
```

- The callback receives the verified permit, if any, and the resource's descriptor. `resource.uri` always has the same spelling for the same request. `resource.trailId` names the trail for `trails://trail/<id>` and `trails://version/<id>`, and is absent otherwise.
- A `PermissionError` hides the URI from `resources/list` and refuses a direct read, before the trail behind it runs. Templates name only kinds, so they are not filtered. Any other error fails the request.
- Every list and read runs `resolvePermit` once, including requests with no credential. A selected credential that fails is an error even for a public resource. No result is cached between requests.
- On stdio, the launch permit applies when the request has no credential, never after a failed one.
- An unexpected exception goes through the shared error redaction. Raw credentials never reach the callback.

The policy covers resources only. `tools/list` does not change, and the surface map is not filtered by member, so refuse `trails://surface-map` as a whole if tool details are private. Refusing one URI does not make a schema secret. A host that calls `buildMcpResources()` and its `read` function directly must provide its own access check. That function returns only the surface map, because graph resources run a trail.

## Credentials for each request

`resolvePermit` decides who a request runs as. It receives:

| Field | Meaning |
| --- | --- |
| `authorization` | The request's raw authorization value, when the host supplies one |
| `bearerToken` | The token taken from it, or `undefined` |
| `_meta` | The request's application metadata, or `undefined`. Protocol fields stay with the SDK |

It runs for every request, even with no token, and returns a verified permit, no permit, or an error. Metadata is untrusted: a claimed identity or a session proves nothing. Nothing is cached between calls. `createContext` never supplies identity, and a permit it returns is discarded with a warning.

Over HTTP, identity enters only through a verifier, as [the network credential posture](../../packages/permits/README.md#the-network-credential-posture) explains. Stdio does not use OAuth. The [MCP package](../../packages/mcp/README.md#request-credential-resolution) covers both postures for custom hosts.

There is no session to hold application state. A trail that creates state returns a handle in its output, later trails take that handle as input, and each checks the caller's permit again. A handle identifies state and grants nothing. See [ADR-0055](../adr/0055-mcp-stateless-core-on-sdk-v2.md#application-state-has-an-explicit-handle).

`ResolveMcpPermitInput` and `McpExtra` no longer have a `sessionId`. Remove it from your resolver, and generate a request ID in the host if you need one.

## Server options

```typescript
await surface(app, {
  createContext: () => createTrailContext({ logger }),
  layers: [rateLimitLayer],
  name: 'peaks',
  version: '1.0.0',
});
```

The server's name and version come from the topo; pass them only to override. Layers wrap each run on this surface and do not appear in the topo. Trails ships no layer specific to MCP.

## Register the tools on your own server

Use `deriveMcpTools()` when you already have an SDK server and want to add trails to it:

```js
import { fromJsonSchema, McpServer } from '@modelcontextprotocol/server';
import { deriveMcpTools } from '@ontrails/mcp';

import { app } from './src/app.js';

const server = new McpServer({ name: 'my-app', version: '1.0.0' });
const tools = deriveMcpTools(app, { exclude: ['hello'] });
if (tools.isErr()) throw tools.error;

for (const tool of tools.value) {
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

Each definition has a `trailId` for logging and routing. On a versioned trail, `versions` lists the live versions. Archived versions stay readable in the lock, but a tool cannot run them. Outputs use the older `{ data: ... }` wrapper described in [Output schema and examples](#output-schema-and-examples).

## SDK v2 migration

`@ontrails/mcp` has `@modelcontextprotocol/server` 2.x, at least 2.4.0, as its peer. Releases before this change keep the peer requirement they declared. `surface(graph)` keeps its one-line form and speaks both the modern `2026-07-28` protocol and the older one, chosen for each connection.

If you connected a stdio transport yourself, pass a factory. The SDK may open a trial connection first, so the factory must build a fresh server every time:

```typescript
import { connectStdio, createServer } from '@ontrails/mcp';

const connection = await connectStdio(() => createServer(app));
// When the host shuts down:
await connection.close();
```

- Connecting a transport by hand gives you only the older protocol. Use `surface()` or `connectStdio()` for both.
- Remove `transport: 'stdio'` from copied configurations. That option never existed.
- A file result that is not an image now nests its bytes under `resource`. Read the nested object.
- Trails does not advertise subscriptions or requests for more input.

### Custom capabilities and lifecycle

Pass `capabilities` to add experimental or extension capabilities beside the derived `tools` and `resources`, and `sendNotification()` on the returned handle to use them:

```typescript
type Notifications = {
  'notifications/acme/channel': { content: string };
};

const initialized = Promise.withResolvers<void>();
const server = await surface<Notifications>(app, {
  capabilities: { experimental: { 'acme/channel': {} } },
  enableDiscover: false,
  onError: (error, phase) => console.error(phase, error),
  onInitialized: () => initialized.resolve(),
});

await initialized.promise;
await server.sendNotification('notifications/acme/channel', {
  content: 'ready',
});
```

This example is for a client that speaks only the older protocol. Modern requests have no initialization step, so they never call `onInitialized`; for a server that supports both, send notifications after an app-level request arrives. The [MCP package](../../packages/mcp/README.md#server-extensions) has the rules for hooks, `enableDiscover`, `createMcpServer()` and custom transports.

## How the Trails CLI's own server is set up

Trails exposes its own graph tools on MCP, and makes three choices you can copy:

- It lists `wayfind.overview`, `wayfind.search`, `wayfind.trails`, `wayfind.contract`, `wayfind.examples`, `wayfind.errors`, `wayfind.nearby`, `wayfind.impact`, `wayfind.adapters`, `wayfind.diff` and `wayfind.navigate` by exact ID. Most of these trails are internal, and naming each one keeps the rest of `wayfind.*` hidden.
- It keeps them as separate tools, so an agent sees each description, output schema and read-only hint. Saved-topo inspection is grouped in one `inspect` trailhead.
- It turns on `graph` resources, so an agent can read facts without another tool.

`wayfind.navigate` is the same trail that `trails wayfind` runs, so its tool combines a target or population with a view, `kind` and `include` in one call. Set `kind` when one ID names two kinds of graph entry. Reading a source file's outline stays on the local CLI until the server can be bound to a workspace root: a [layer](../lexicon.md#layer) on the server refuses it. There is no semantic search: `wayfind.search` filters the graph's index by text.

## Where to go next

- [MCP Over HTTP](mcp-http.md): serve the same tools at a URL.
- [Trailheads](surface-trailheads.md): group related tools.
- [MCP package](../../packages/mcp/README.md): launch credentials, custom hosts and the export list.

Where this comes from: `packages/mcp/src/` (`build.ts`, `tool-name.ts`, `annotations.ts`, `resources.ts`, `resource-access.ts`, `progress.ts`, `stdio.ts`), and the tests beside them.
