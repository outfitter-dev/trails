<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/mcp` exports

MCP surface for Trails: tools, annotations and progress derived from trail contracts.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/mcp) for full types.

## `@ontrails/mcp`

### `@ontrails/mcp` functions

| Name | Call | Description |
| --- | --- | --- |
| [`buildMcpResources`](../../../packages/mcp/src/resources.ts) | `buildMcpResources(tools, config?): BuiltMcpResources` | Build the cold-context MCP resources for a tool set. |
| [`connectStdio`](../../../packages/mcp/src/stdio.ts) | `connectStdio(factory, options?): Promise<StdioServerHandle>` | Serve stdio using a fresh server factory for protocol-era selection. |
| [`createMcpProgressCallback`](../../../packages/mcp/src/progress.ts) | `createMcpProgressCallback(extra): ProgressCallback \| undefined` | Create a ProgressCallback that bridges to MCP's sendProgress. |
| [`createMcpServer`](../../../packages/mcp/src/server.ts) | `createMcpServer(graph, options?): McpServerHandle<Notifications>` | Build a portable MCP server with narrow lifecycle and notification controls. |
| [`createServer`](../../../packages/mcp/src/server.ts) | `createServer(graph, options?): Server` | Build a server for custom MCP hosts. |
| [`deriveAnnotations`](../../../packages/mcp/src/annotations.ts) | `deriveAnnotations(trail): McpAnnotations` | Map trail spec fields to MCP tool annotations. |
| [`deriveMcpTools`](../../../packages/mcp/src/build.ts) | `deriveMcpTools(graph, options?): Result<McpToolDefinition[], Error>` | Build MCP tool definitions from a topo without opening a transport. |
| [`deriveToolName`](../../../packages/mcp/src/tool-name.ts) | `deriveToolName(appName, trailId): string` | Convert app name + trail ID to an MCP-safe tool name. |
| [`isMcpTrailheadTool`](../../../packages/mcp/src/resources.ts) | `isMcpTrailheadTool(tool): boolean` | Return whether an MCP tool was rendered from a surface trailhead. |
| [`readMcpLaunchCredentials`](../../../packages/mcp/src/launch-credentials.ts) | `readMcpLaunchCredentials(options): Result<McpLaunchCredentials, ValidationError>` | Read the CLI permit vocabulary from a stdio host's own launch. |
| [`resolveMcpPermit`](../../../packages/mcp/src/permit-resolution.ts) | `resolveMcpPermit(options, extra): Promise<Result<BasePermit \| undefined, Error>>` | Resolve one request's untrusted candidates, preserving trusted host permits. |
| [`surface`](../../../packages/mcp/src/surface.ts) | `surface(graph, options?): Promise<SurfaceMcpResult<Notifications>>` | Build MCP tools from a topo, create a server, and connect via stdio. |

### `@ontrails/mcp` values

| Name | Kind | Description |
| --- | --- | --- |
| [`MCP_GRAPH_OVERVIEW_RESOURCE_URI`](../../../packages/mcp/src/graph-resources.ts) | `'trails://graph/overview'` | Resource URI for the graph overview, when `mcpResources.graph` answers it. |
| [`MCP_SURFACE_MAP_RESOURCE_URI`](../../../packages/mcp/src/resources.ts) | `'trails://surface-map'` | Resource URI used for the resolved MCP surface map. |
| [`MCP_TOOL_DEFERRED_META_KEY`](../../../packages/mcp/src/build.ts) | `'ontrails/deferred'` | Metadata key used as a compatibility hint for clients that support deferred MCP tool loading. |
| [`MCP_TOOL_DEPRECATION_META_KEY`](../../../packages/mcp/src/build.ts) | `'ontrails/deprecation'` | Result metadata key set when the call selected a deprecated trail version. |
| [`MCP_TOOL_DRY_RUN_META_KEY`](../../../packages/mcp/src/build.ts) | `'ontrails/dryRun'` | Metadata key set to `true` on the result of a call that asked for a dry run. |
| [`MCP_TOOL_ERROR_META_KEY`](../../../packages/mcp/src/build.ts) | `'ontrails/error'` | Metadata key used for public Trails error renderings on MCP tool errors. |
| [`MCP_TOOL_EXAMPLES_META_KEY`](../../../packages/mcp/src/build.ts) | `'ontrails/examples'` | Metadata key used for structured trail examples on derived MCP tools. |
| [`MCP_TOOL_TRAILHEAD_META_KEY`](../../../packages/mcp/src/build.ts) | `'ontrails/trailhead'` | Metadata key used to identify MCP tools derived from surface trailheads. |

### `@ontrails/mcp` types

| Name | Description |
| --- | --- |
| [`AuthorizeMcpResourceRead`](../../../packages/mcp/src/resource-access.ts) | Authorize one resource URI for listing or reading. |
| [`AuthorizeMcpResourceReadInput`](../../../packages/mcp/src/resource-access.ts) | Verified caller and canonical resource descriptor, without invocation scopes. |
| [`BuiltMcpResources`](../../../packages/mcp/src/resources.ts) | MCP resources built from a tool set, with a lookup by URI. |
| [`ConnectStdioOptions`](../../../packages/mcp/src/stdio.ts) | Options for Trails' protocol-aware stdio connection. |
| [`CreateServerOptions`](../../../packages/mcp/src/server.ts) | Options for the tools, resources, identity and lifecycle of an MCP server. |
| [`DeriveMcpToolsOptions`](../../../packages/mcp/src/build.ts) | Options for which tools `deriveMcpTools` builds and how they run trails. |
| [`McpAnnotations`](../../../packages/mcp/src/annotations.ts) | MCP tool title and behavior hints, such as read-only or destructive. |
| [`McpContent`](../../../packages/mcp/src/build.ts) | MCP content emitted from trail results, validated by the SDK wire boundary. |
| [`McpCredentialPosture`](../../../packages/mcp/src/build.ts) | See `DeriveMcpToolsOptions.credentialPosture`. |
| [`McpExtra`](../../../packages/mcp/src/build.ts) | Request metadata, credentials and callbacks passed to an MCP tool handler. |
| [`McpGraphResourceRequest`](../../../packages/mcp/src/graph-resources.ts) | What one graph resource URI asks for. |
| [`McpGraphResourceView`](../../../packages/mcp/src/graph-resources.ts) | The view a graph resource URI names. |
| [`McpGraphResourcesConfig`](../../../packages/mcp/src/graph-resources.ts) | Serve graph facts as resources by running one of the server's read trails. |
| [`McpLaunchCredentials`](../../../packages/mcp/src/launch-credentials.ts) | Credentials an in-process (stdio) MCP host read from its own launch: the same vocabulary as the CLI's `--permit`, `--dev-permit` and `--token`. |
| [`McpLifecyclePhase`](../../../packages/mcp/src/server.ts) | Lifecycle phase supplied to `CreateServerOptions.onError`. |
| [`McpNotificationHandle`](../../../packages/mcp/src/server.ts) | A narrow notification emitter that does not expose the MCP SDK server. |
| [`McpNotificationMap`](../../../packages/mcp/src/server.ts) | Custom server notification methods and their parameter objects. |
| [`McpResourceContent`](../../../packages/mcp/src/resources.ts) | The text of one MCP resource, with its URI and MIME type. |
| [`McpResourceDefinition`](../../../packages/mcp/src/resources.ts) | An MCP resource derived from a topo. |
| [`McpResourceTemplateDefinition`](../../../packages/mcp/src/graph-resources.ts) | A parameterized MCP resource, advertised by its URI shape. |
| [`McpResourcesConfig`](../../../packages/mcp/src/resources.ts) | Which Trails context resources an MCP server publishes. |
| [`McpServerHandle`](../../../packages/mcp/src/server.ts) | A portable MCP server lifecycle handle without the raw SDK server. |
| [`McpSurfaceTrailheadDefinition`](../../../packages/mcp/src/build.ts) | Surface-side grouped entry over existing trails. |
| [`McpSurfaceTrailheadMap`](../../../packages/mcp/src/build.ts) | Trailhead definitions for an MCP surface, keyed by trailhead ID. |
| [`McpSurfaceTrailheadTrailSelector`](../../../packages/mcp/src/build.ts) | Trail IDs or ID patterns that choose the members of an MCP trailhead. |
| [`McpToolDefinition`](../../../packages/mcp/src/build.ts) | An MCP tool derived from a trail, or from a trailhead that groups several. |
| [`McpToolErrorMeta`](../../../packages/mcp/src/build.ts) | Trails error details in the metadata of a failed MCP tool result. |
| [`McpToolResult`](../../../packages/mcp/src/build.ts) | Content, structured output and error status returned by an MCP tool. |
| [`ReadMcpLaunchCredentialsOptions`](../../../packages/mcp/src/launch-credentials.ts) | Options for `readMcpLaunchCredentials`. |
| [`ResolveMcpPermit`](../../../packages/mcp/src/build.ts) | Host function that verifies an MCP request's credentials and returns a permit. |
| [`ResolveMcpPermitInput`](../../../packages/mcp/src/build.ts) | Untrusted request credential candidates; the configured resolver owns verification. |
| [`SurfaceMcpResult`](../../../packages/mcp/src/surface.ts) | A connected stdio MCP surface that can send notifications and be closed. |

## `@ontrails/mcp/bun`

### `@ontrails/mcp/bun` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createApp`](../../../packages/mcp/src/bun.ts) | `createApp(graph, options?): McpBunApp` | Build Bun HTTP routes, optional `/health` probe, Bearer auth gating, and `drainResources()` shutdown handling from a topo without opening a socket. |
| [`surface`](../../../packages/mcp/src/bun.ts) | `surface(graph, options?): Promise<SurfaceMcpBunResult>` | Start a Bun HTTP server hosting the MCP surface with optional `/health`, Bearer authentication gating, and graceful shutdown (`drainResources()`). |

### `@ontrails/mcp/bun` types

| Name | Description |
| --- | --- |
| [`CreateMcpBunAppOptions`](../../../packages/mcp/src/bun.ts) | Options for building a Bun-hosted MCP HTTP app with `createApp`. |
| [`McpBunApp`](../../../packages/mcp/src/bun.ts) | Bun route bundle and lifecycle controller produced by `createApp`. |
| [`McpBunHealthCheck`](../../../packages/mcp/src/bun.ts) | Callback run on `GET` / `HEAD` requests to the configured `/health` path. |
| [`McpBunHealthCheckResult`](../../../packages/mcp/src/bun.ts) | Value returned by a custom health check callback for `@ontrails/mcp/bun`. |
| [`McpBunHealthOptions`](../../../packages/mcp/src/bun.ts) | Detailed configuration for the optional `/health` endpoint in `@ontrails/mcp/bun`. |
| [`ServeMcpBunOptions`](../../../packages/mcp/src/bun.ts) | Options for starting a `Bun.serve` MCP HTTP server with `surface`. |
| [`SurfaceMcpBunResult`](../../../packages/mcp/src/bun.ts) | Running Bun MCP HTTP server handle returned by `surface`. |

## `@ontrails/mcp/fetch`

### `@ontrails/mcp/fetch` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createFetchHandler`](../../../packages/mcp/src/fetch.ts) | `createFetchHandler(graph, options?): McpFetchHandler` | Serve modern MCP and legacy stateless HTTP through one fresh server factory. |

### `@ontrails/mcp/fetch` types

| Name | Description |
| --- | --- |
| [`CreateMcpFetchHandlerOptions`](../../../packages/mcp/src/fetch.ts) | Options for the portable MCP HTTP entry, separate from runtime hosting. |
| [`McpBearerAuthConfig`](../../../packages/mcp/src/bearer-auth.ts) | Object-form configuration for non-OAuth HTTP Bearer auth gating in `createFetchHandler`. |
| [`McpBearerAuthOptions`](../../../packages/mcp/src/bearer-auth.ts) | Enable non-OAuth HTTP Bearer authentication gating on an MCP fetch handler. |
| [`McpBearerVerifyToken`](../../../packages/mcp/src/bearer-auth.ts) | Callback that verifies an HTTP Bearer token before MCP dispatch and returns a `Result` containing the admitted `BasePermit` (or `null`/`undefined` on rejection). |
| [`McpBearerVerifyTokenInput`](../../../packages/mcp/src/bearer-auth.ts) | Input passed to a non-OAuth HTTP Bearer verification callback in `McpBearerAuthConfig` / `McpBearerAuthOptions`. |
| [`McpFetchHandler`](../../../packages/mcp/src/fetch.ts) | Portable request handler with teardown of active server instances and streams. |
| [`McpOAuthOptions`](../../../packages/mcp/src/oauth.ts) | Public OAuth metadata for this MCP HTTP endpoint. |
