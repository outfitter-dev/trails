<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/http` exports

Every name the package exports, by import path. See the [API reference](../../api-reference.md) for the other packages, and the [package source](../../../packages/http) for full types.

## `@ontrails/http`

### `@ontrails/http` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createFetchHandler`](../../../packages/http/src/fetch.ts) | `createFetchHandler(graph, options?): ((request: Request) => Promise<Response>)` | Build a Web Fetch dispatcher for all HTTP routes in a topo. |
| [`createHttpOAuth`](../../../packages/http/src/oauth.ts) | `createHttpOAuth(options, routes, routePath?): HttpOAuthRuntime \| undefined` | Prepare the shared HTTP OAuth renderer from the final exposed route table. |
| [`createRouteHandler`](../../../packages/http/src/fetch.ts) | `createRouteHandler(route, options?): ((request: Request) => Promise<Response>)` | Build a Web Fetch handler for one framework-agnostic HTTP route. |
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
| [`HTTP_DRY_RUN_HEADER`](../../../packages/http/src/protocol.ts) | `'x-trails-dry-run'` | Response header set to `true` when the caller asked for a dry run. |
| [`HTTP_DRY_RUN_PARAM`](../../../packages/http/src/protocol.ts) | `'dryRun'` | Query parameter that asks for a run that makes no change, on any method. |
| [`httpMethodByIntent`](../../../packages/http/src/method.ts) | constant | Owner table for rendering trail intent onto HTTP methods. |

### `@ontrails/http` types

| Name | Description |
| --- | --- |
| [`CreateFetchHandlerOptions`](../../../packages/http/src/fetch.ts) | Options for the Web Fetch kernel. |
| [`CreateRouteHandlerOptions`](../../../packages/http/src/fetch.ts) | Options for the handler of a single HTTP route. |
| [`DeriveHttpRoutesOptions`](../../../packages/http/src/build.ts) | |
| [`HttpExecutionContext`](../../../packages/http/src/build.ts) | |
| [`HttpHeaderSource`](../../../packages/http/src/build.ts) | |
| [`HttpLayerInputRendering`](../../../packages/http/src/build.ts) | Per-layer rendering onto an HTTP route's request input. |
| [`HttpMethod`](../../../packages/http/src/method.ts) | |
| [`HttpOAuthOptions`](../../../packages/http/src/oauth.ts) | Public OAuth configuration. |
| [`HttpOAuthRuntime`](../../../packages/http/src/oauth.ts) | Discovery and challenge URL rendering for a materialized HTTP route table. |
| [`HttpOperationMethod`](../../../packages/http/src/method.ts) | |
| [`HttpRouteDefinition`](../../../packages/http/src/build.ts) | |
| [`InputSource`](../../../packages/http/src/method.ts) | |
| [`OpenApiOptions`](../../../packages/http/src/openapi.ts) | |
| [`OpenApiServer`](../../../packages/http/src/openapi.ts) | |
| [`OpenApiSpec`](../../../packages/http/src/openapi.ts) | Minimal OpenAPI 3.1 spec shape — intentionally plain objects, no heavy library. |
| [`ResolveHttpPermit`](../../../packages/http/src/build.ts) | |
| [`ResolveHttpPermitInput`](../../../packages/http/src/build.ts) | |

## `@ontrails/http/bun`

### `@ontrails/http/bun` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createApp`](../../../packages/http/src/bun.ts) | `createApp(graph, options?): BunHttpApp` | Build Bun-compatible HTTP route handlers from a topo. |
| [`surface`](../../../packages/http/src/bun.ts) | `surface(graph, options?): Promise<SurfaceHttpResult>` | Build a Bun-native HTTP app from a topo and start serving it. |

### `@ontrails/http/bun` types

| Name | Description |
| --- | --- |
| [`BunHttpApp`](../../../packages/http/src/bun.ts) | |
| [`CreateAppOptions`](../../../packages/http/src/bun.ts) | |
| [`SurfaceHttpResult`](../../../packages/http/src/bun.ts) | |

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
| [`HTTP_DRY_RUN_HEADER`](../../../packages/http/src/protocol.ts) | `'x-trails-dry-run'` | Response header set to `true` when the caller asked for a dry run. |
| [`HTTP_DRY_RUN_PARAM`](../../../packages/http/src/protocol.ts) | `'dryRun'` | Query parameter that asks for a run that makes no change, on any method. |

## `@ontrails/http/testing`

### `@ontrails/http/testing` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createHttpAdapterConformanceCases`](../../../packages/http/src/testing.ts) | `createHttpAdapterConformanceCases(): readonly HttpAdapterConformanceCase[]` | |
| [`runConformance`](../../../packages/http/src/testing.ts) | `runConformance(adapter, cases?): void` | |

### `@ontrails/http/testing` types

| Name | Description |
| --- | --- |
| [`HttpAdapterConformanceAdapter`](../../../packages/http/src/testing.ts) | |
| [`HttpAdapterConformanceApp`](../../../packages/http/src/testing.ts) | |
| [`HttpAdapterConformanceCase`](../../../packages/http/src/testing.ts) | |
| [`HttpAdapterConformanceOptions`](../../../packages/http/src/testing.ts) | |
