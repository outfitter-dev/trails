<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/http` exports

HTTP surface for Trails: derived routes, a Web Fetch kernel, a Bun host and OpenAPI output.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/http) for full types.

## `@ontrails/http`

### `@ontrails/http` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createFetchHandler`](../../../packages/http/src/fetch.ts) | `createFetchHandler(graph, options?): ((request: Request) => Promise<Response>)` | Build a Web Fetch dispatcher for all HTTP routes in a topo. |
| [`createHttpOAuth`](../../../packages/http/src/oauth.ts) | `createHttpOAuth(options, routes, routePath?): HttpOAuthRuntime \| undefined` | Prepare the shared HTTP OAuth renderer from the final exposed route table. |
| [`createRouteHandler`](../../../packages/http/src/fetch.ts) | `createRouteHandler(route, options?): ((request: Request) => Promise<Response>)` | Build a Web Fetch handler for one framework-agnostic HTTP route. |
| [`createUnmatchedHandler`](../../../packages/http/src/unmatched.ts) | `createUnmatchedHandler(routes, options?): ((request: Request) => Response)` | Build the answer for a request that no HTTP route handled. |
| [`deriveHttpInputSource`](../../../packages/http/src/method.ts) | `deriveHttpInputSource(method): InputSource` | Derive where request input should be read from for an HTTP method. |
| [`deriveHttpMethod`](../../../packages/http/src/method.ts) | `deriveHttpMethod(intent): HttpMethod` | Derive the HTTP method used for a trail intent. |
| [`deriveHttpOperationMethod`](../../../packages/http/src/method.ts) | `deriveHttpOperationMethod(intent): HttpOperationMethod` | Derive the lowercase OpenAPI operation method for a trail intent. |
| [`deriveHttpPath`](../../../packages/http/src/method.ts) | `deriveHttpPath(basePath, trailId): string` | Place a dotted trail ID under the host's base path. |
| [`deriveHttpRoutes`](../../../packages/http/src/build.ts) | `deriveHttpRoutes(graph, options?): Result<HttpRouteDefinition[], Error>` | Build HTTP route definitions from a topo. |
| [`deriveOpenApiSpec`](../../../packages/http/src/openapi.ts) | `deriveOpenApiSpec(graph, options?): OpenApiSpec` | Derive an OpenAPI 3.1 specification from a Topo. |
| [`readHttpDryRun`](../../../packages/http/src/dry-run.ts) | `readHttpDryRun(route, url, headers): Result<boolean \| undefined, Error>` | Take the dry-run parameter off a request URL. |
| [`supportsHttpQueryField`](../../../packages/http/src/fetch.ts) | `supportsHttpQueryField(schema): boolean` | Whether every allowed field value can round-trip through the query reader. |

### `@ontrails/http` values

| Name | Kind | Description |
| --- | --- | --- |
| [`HTTP_DEPRECATED_HEADER`](../../../packages/http/src/protocol.ts) | `'x-trails-deprecated'` | Response header set when the request selected a deprecated trail version. |
| [`HTTP_DRY_RUN_HEADER`](../../../packages/http/src/protocol.ts) | `'x-trails-dry-run'` | Response header set to `true` when the caller asked for a dry run. |
| [`HTTP_DRY_RUN_PARAM`](../../../packages/http/src/protocol.ts) | `'dryRun'` | Query parameter that asks for a run that makes no change, on any method. |
| [`httpMethodByIntent`](../../../packages/http/src/method.ts) | constant | Owner table for rendering trail intent onto HTTP methods. |

### `@ontrails/http` types

| Name | Description |
| --- | --- |
| [`CreateFetchHandlerOptions`](../../../packages/http/src/fetch.ts) | Options for the Web Fetch kernel. |
| [`CreateRouteHandlerOptions`](../../../packages/http/src/fetch.ts) | Options for the handler of a single HTTP route. |
| [`DeriveHttpRoutesOptions`](../../../packages/http/src/build.ts) | Options for which routes `deriveHttpRoutes` builds and how they run trails. |
| [`HttpExecutionContext`](../../../packages/http/src/build.ts) | Request headers, trail version, dry-run choice and OAuth callbacks passed to a route's `execute`. |
| [`HttpHeaderSource`](../../../packages/http/src/build.ts) | Request headers, given as a `Headers` object or a plain record. |
| [`HttpLayerInputRendering`](../../../packages/http/src/build.ts) | Per-layer rendering onto an HTTP route's request input. |
| [`HttpMethod`](../../../packages/http/src/method.ts) | HTTP methods a trail or webhook route can use. |
| [`HttpOAuthOptions`](../../../packages/http/src/oauth.ts) | Public OAuth configuration. |
| [`HttpOAuthRuntime`](../../../packages/http/src/oauth.ts) | Discovery and challenge URL rendering for a materialized HTTP route table. |
| [`HttpOperationMethod`](../../../packages/http/src/method.ts) | HTTP method in lowercase, as OpenAPI names operations. |
| [`HttpRouteDefinition`](../../../packages/http/src/build.ts) | An HTTP route derived from a trail, ready for a server adapter to mount. |
| [`InputSource`](../../../packages/http/src/method.ts) | Where a route reads its input: query string, request body or webhook payload. |
| [`OpenApiOptions`](../../../packages/http/src/openapi.ts) | Options for the metadata, paths and trails in a derived OpenAPI spec. |
| [`OpenApiServer`](../../../packages/http/src/openapi.ts) | A server URL listed in the OpenAPI spec, with an optional description. |
| [`OpenApiSpec`](../../../packages/http/src/openapi.ts) | Minimal OpenAPI 3.1 spec shape — intentionally plain objects, no heavy library. |
| [`ResolveHttpPermit`](../../../packages/http/src/build.ts) | Host function that verifies a request's credentials and returns a permit. |
| [`ResolveHttpPermitInput`](../../../packages/http/src/build.ts) | Unverified credentials and headers passed to a `ResolveHttpPermit` function. |
| [`UnmatchedHandlerOptions`](../../../packages/http/src/unmatched.ts) | Options for answering requests that match no HTTP route. |

## `@ontrails/http/bun`

### `@ontrails/http/bun` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createApp`](../../../packages/http/src/bun.ts) | `createApp(graph, options?): BunHttpApp` | Build Bun-compatible HTTP route handlers from a topo. |
| [`surface`](../../../packages/http/src/bun.ts) | `surface(graph, options?): Promise<SurfaceHttpResult>` | Build a Bun-native HTTP app from a topo and start serving it. |

### `@ontrails/http/bun` types

| Name | Description |
| --- | --- |
| [`BunHttpApp`](../../../packages/http/src/bun.ts) | Routes, fallback and error handler to pass to `Bun.serve`. |
| [`CreateAppOptions`](../../../packages/http/src/bun.ts) | Options for building or serving a Bun HTTP app from a topo. |
| [`SurfaceHttpResult`](../../../packages/http/src/bun.ts) | A running Bun HTTP server's URL and a function to close it. |

## `@ontrails/http/fetch`

### `@ontrails/http/fetch` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createFetchHandler`](../../../packages/http/src/fetch.ts) | `createFetchHandler(graph, options?): ((request: Request) => Promise<Response>)` | Build a Web Fetch dispatcher for all HTTP routes in a topo. |
| [`createRouteHandler`](../../../packages/http/src/fetch.ts) | `createRouteHandler(route, options?): ((request: Request) => Promise<Response>)` | Build a Web Fetch handler for one framework-agnostic HTTP route. |
| [`supportsHttpQueryField`](../../../packages/http/src/fetch.ts) | `supportsHttpQueryField(schema): boolean` | Whether every allowed field value can round-trip through the query reader. |

### `@ontrails/http/fetch` types

| Name | Description |
| --- | --- |
| [`CreateFetchHandlerOptions`](../../../packages/http/src/fetch.ts) | Options for the Web Fetch kernel. |
| [`CreateRouteHandlerOptions`](../../../packages/http/src/fetch.ts) | Options for the handler of a single HTTP route. |

## `@ontrails/http/protocol`

### `@ontrails/http/protocol` values

| Name | Kind | Description |
| --- | --- | --- |
| [`HTTP_DEPRECATED_HEADER`](../../../packages/http/src/protocol.ts) | `'x-trails-deprecated'` | Response header set when the request selected a deprecated trail version. |
| [`HTTP_DRY_RUN_HEADER`](../../../packages/http/src/protocol.ts) | `'x-trails-dry-run'` | Response header set to `true` when the caller asked for a dry run. |
| [`HTTP_DRY_RUN_PARAM`](../../../packages/http/src/protocol.ts) | `'dryRun'` | Query parameter that asks for a run that makes no change, on any method. |

## `@ontrails/http/testing`

### `@ontrails/http/testing` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createHttpAdapterConformanceCases`](../../../packages/http/src/testing.ts) | `createHttpAdapterConformanceCases(): readonly HttpAdapterConformanceCase[]` | Return the standard checks for an HTTP server adapter. |
| [`runConformance`](../../../packages/http/src/testing.ts) | `runConformance(adapter, cases?): void` | Register tests that check an HTTP server adapter against shared cases. |

### `@ontrails/http/testing` types

| Name | Description |
| --- | --- |
| [`HttpAdapterConformanceAdapter`](../../../packages/http/src/testing.ts) | HTTP server adapter under test, with its name and a way to build an app. |
| [`HttpAdapterConformanceApp`](../../../packages/http/src/testing.ts) | HTTP app under test, called through its `fetch` function. |
| [`HttpAdapterConformanceCase`](../../../packages/http/src/testing.ts) | One named check that an HTTP server adapter must pass. |
| [`HttpAdapterConformanceOptions`](../../../packages/http/src/testing.ts) | Route and request options the conformance cases pass to `createApp`. |
