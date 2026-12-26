# @ontrails/http

Framework-agnostic HTTP route derivation and Web Fetch request handling for Trails. Pair this package with `@ontrails/hono` when you want Hono portability, or use `@ontrails/http/bun` when you want Bun-native serving without a third-party framework.

## Usage

```typescript
import { trail, topo, Result } from '@ontrails/core';
import { surface } from '@ontrails/hono';
import { z } from 'zod';

const greet = trail('greet', {
  input: z.object({ name: z.string().describe('Who to greet') }),
  output: z.object({ message: z.string() }),
  intent: 'read',
  implementation: (input) => Result.ok({ message: `Hello, ${input.name}!` }),
});

const graph = topo('myapp', { greet });
await surface(graph, { port: 3000 });
```

This starts a Hono-based HTTP server. The `greet` trail becomes `GET /greet?name=...` because its `intent` is `'read'`.

For Bun-native HTTP without Hono, use the Bun-native HTTP binding subpath:

```typescript
import { surface } from '@ontrails/http/bun';

await surface(graph, { port: 3000 });
```

`@ontrails/http/bun` uses Bun's native `Bun.serve({ routes })` fast path and keeps the shared Web Fetch handler as the fallback. It requires Bun `>=1.2.3` and does not add a third-party runtime dependency.

## Rendering and runtime binding

The HTTP package follows the surface API naming split:

- `derive*` exports are pure renderings from the topo. Use `deriveHttpRoutes()` for route definitions and `deriveOpenApiSpec()` for the OpenAPI contract.
- `create*` exports build runtime objects without opening a network boundary.
  `@ontrails/http/fetch` exports `createRouteHandler()` for one route and
  `createFetchHandler()` for a full topo dispatcher.
- `surface()` opens the runtime boundary. `@ontrails/hono` opens an adapter
  binding to Hono; `@ontrails/http/bun` opens the native Bun HTTP binding.

The shared `@ontrails/http/fetch` kernel owns query/body parsing, content-length validation, public error rendering, diagnostics, request IDs, headers, abort propagation, and webhook verification/parsing behavior. Hono and Bun both consume that kernel so route semantics stay aligned.

`createFetchHandler(graph, { onUnmatched })` optionally delegates a final method/path dispatch miss to `(request) => Response | Promise<Response>`. Exact routes and parameterized webhook routes run first. Matched responses and failures, including authored 404s, never invoke the callback. The callback receives the original request; its response or rejection passes through to the host. Omit it to preserve the standard HTTP route-not-found response. This hook lets a host serve static assets without inspecting response status or duplicating dispatch.

For more control, build the routes yourself:

```typescript
import { deriveHttpRoutes } from '@ontrails/http';

const result = deriveHttpRoutes(graph);
if (result.isErr()) throw result.error; // ValidationError on route collision
for (const route of result.value) {
  console.log(`${route.method} ${route.path} → ${route.trailId}`);
}
```

`deriveHttpRoutes` returns `Result<HttpRouteDefinition[], Error>` rather than a bare array. It returns `Result.err(ValidationError)` if two trails derive the same `(method, path)` pair.

OpenAPI is the HTTP surface's persisted client contract rendering:

```typescript
import { deriveOpenApiSpec } from '@ontrails/http';

const spec = deriveOpenApiSpec(graph, { basePath: '/api' });
```

`deriveOpenApiSpec()` emits an OpenAPI 3.1 document from the same trail contracts used by `deriveHttpRoutes()`. Each operation's parameters or request body come from the route's input schema, so the typed input of every attached layer and the `trailVersion` field of a versioned trail appear as the route accepts them. Pass the surface's own `layers` in the options so surface-scope layers are included too.

## API

| Export | What it does |
| --- | --- |
| `deriveHttpRoutes(graph, options?)` | Build framework-agnostic route definitions from a topo |
| `deriveOpenApiSpec(graph, options?)` | Generate an OpenAPI 3.1 document for the HTTP surface |
| `@ontrails/http/fetch` | Shared Web Fetch `createRouteHandler()` and `createFetchHandler()` kernel |
| `@ontrails/http/bun` | Bun-native `createApp()` and `surface()` binding |
| `@ontrails/http/testing` | Owner-owned adapter conformance factory for HTTP adapter authors |

## Credential resolution

A configured `resolvePermit` runs once per trail request, including public trails and requests without Authorization. It receives raw `authorization`, best-effort `bearerToken`, `apiKey` from `x-api-key`, `authToken` from `x-auth-token`, and the original headers. Header names are case-insensitive; query parameters never supply credential candidates. The resolver decides which source it accepts before verification, so an API-key policy can ignore an untrusted Authorization value. Malformed Authorization is preserved for that policy rather than rejected before it runs.

Return `Result.ok(null)` or `undefined` only when no accepted credential was selected. A selected invalid credential or lookup miss must return an error, which stops execution even for a public trail. A valid permit reaches `ctx.permit`; protected trails still enforce their declared scopes in Core. Never fall back to another candidate after verification fails. Without a configured resolver, a presented credential is refused as described below.

Every HTTP entry point (the Web Fetch kernel, `@ontrails/http/bun`, `@ontrails/hono`, `@ontrails/cloudflare/workers`) builds routes on the `network` credential posture (`credentialPosture` on `deriveHttpRoutes`; `host` is the default for in-process callers such as the test harness). On that posture identity enters only through `resolvePermit`: a `createContext` permit is discarded at runtime (one diagnostic through the seed's logger names the migration), a presented credential (`Authorization`, `x-api-key`, `x-auth-token`) with no resolver answers an `AuthError` instead of absence, and a surface that exposes protected trails without a resolver is refused at build time with a `ValidationError` listing them. No credential stays anonymous: public trails run, protected trails fail at enforcement (`403` with a `PermitError`, or a `401` Bearer challenge when `oauth` is configured). Both postures go through the shared reconciliation in `@ontrails/permits` (`reconcilePermit`), so a presented credential with no resolver is refused on the `host` posture too (as an `AuthError`), a configured resolver runs for every request because it owns credential selection, and a resolved permit carries `admission: { kind: 'verified', by: 'resolvePermit' }`.

Migration for apps that seeded a permit through `createContext` on an HTTP host: move the credential into a verifier passed as `resolvePermit` (a JWKS or opaque adapter from `@ontrails/permits`, called through its `resolvePermitFromInput` helper so that adapter errors become `AuthError`) and keep `createContext` for the logger, extensions and resources it still seeds. `--dev-permit` is not a migration path for network surfaces.

### OAuth protected-resource discovery

Pass `oauth` to the Fetch kernel, Bun, Hono, or Workers adapter to publish OAuth resource metadata and return Bearer challenges on protected HTTP routes.

```typescript
import { surface } from '@ontrails/http/bun';
import { resolvePermitFromInput } from '@ontrails/permits';

await surface(graph, {
  oauth: {
    issuer: 'https://login.example.com',
    resource: 'https://api.example.com',
    useConfiguredOrigin: true,
  },
  resolvePermit: ({ authorization, bearerToken, requestId }) =>
    resolvePermitFromInput({
      authorization,
      bearerToken,
      graph,
      requestId: requestId ?? crypto.randomUUID(),
      surface: 'http',
    }),
});
```

`resource` is the trusted external HTTPS identifier. Keep the expected audience in the permit verifier, which may use a different identifier. Pass the primary authorization server as `issuer` and any others in `authorizationServers`. By default, discovery and challenges require the request URL to use the configured external origin. Enable `useConfiguredOrigin` on a listener behind trusted TLS termination. Trails then combines the configured origin with the original path and query and ignores request and forwarding headers when choosing the public origin.

The direct metadata route is `/.well-known/oauth-protected-resource` for an origin resource. Protected routes also advertise a metadata URL tied to the original operation URL, including its path and query. Metadata publishes the scope union of the exposed HTTP routes. Missing or invalid credentials yield 401, and an admitted credential lacking a scope yields 403. Permit-dependent responses are private and non-cacheable. Anonymous requests to public and undeclared trails remain allowed. If the resolver rejects a credential presented on those routes, the 401 includes a Bearer challenge. Webhook verification and parsing still run before permit admission. Authentication challenges describe credential admission, while webhook verification errors retain their existing rendering. [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728.html) · [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750.html)

Migration: resolvers that previously assumed they were called only with a nonempty Bearer token must now handle optional candidates. Bearer-only policies must reject malformed presented Bearer credentials themselves; a resolver that unconditionally returns a permit now authenticates requests without a Bearer header as well. No credentials become trail input.

## Adapter authoring

HTTP adapter authors should validate adapters through the owner-owned testing subpath instead of copying conformance behavior into each adapter:

```typescript
import {
  createHttpAdapterConformanceCases,
  runConformance,
} from '@ontrails/http/testing';
import { myHttpAdapter } from './adapter.js';

runConformance(myHttpAdapter, createHttpAdapterConformanceCases());
```

The adapter under test provides a `name` and `createApp(graph, options)` method that returns an object with a Web Fetch-compatible `fetch(request)` handler. The conformance cases cover query and body input rendering, validation envelopes, public error redaction, request context, abort propagation, and webhook verification/parsing behavior.

## Route derivation

Trail intent maps directly to HTTP method and input source:

| Trail field | HTTP method | Input source |
| --- | --- | --- |
| `intent: 'read'` | `GET` | Query string |
| `intent: 'write'` | `POST` | JSON body |
| `intent: 'destroy'` | `DELETE` | JSON body |
| (none) | `POST` | JSON body |

A JSON body route reads the body as JSON when the request has `Content-Type: application/json` or another JSON or binary type. It answers `415` without running the trail to `text/plain`, `application/x-www-form-urlencoded` and `multipart/form-data`, the types an HTML form submits, and to a body sent with no `Content-Type`. `curl -d` sends a form type by default, so pass `-H 'Content-Type: application/json'`. A request with no body needs no `Content-Type`. Webhook routes are unaffected: their source verification decides what a delivery may carry.

Trail IDs map to paths: `entity.show` becomes `/entity/show`. Dots become slashes and letter case is preserved.

## Collision detection

`deriveHttpRoutes` detects when two trails would produce the same `(method, path)` pair and returns `Result.err(ValidationError)` describing both trail IDs. The `surface()` helper from `@ontrails/hono` throws on collision.

## Resource resolution

Declared resources on each trail are resolved into the context before the implementation receives input.

## Filtering

```typescript
const result = deriveHttpRoutes(graph, {
  include: ['entity.**'],
  exclude: ['dev.**'],
});
```

`*` matches one dotted segment and `**` matches any depth. Trails declared with `visibility: 'internal'` stay hidden unless you include their exact trail ID intentionally.

## Request context and abort propagation

The `execute` function on each `HttpRouteDefinition` accepts optional `requestId`, `abortSignal`, and request context arguments. HTTP adapters should pass the request's `AbortSignal` so client disconnects propagate into trail execution, and pass headers in the request context when request credentials should resolve into `ctx.permit`.

## `HttpRouteDefinition`

Each route definition produced by `deriveHttpRoutes` includes:

| Field | Type | What it is |
| --- | --- | --- |
| `method` | `'GET' \| 'POST' \| 'DELETE' \| 'PUT' \| 'PATCH'` | HTTP method; `PUT` and `PATCH` come only from webhook sources |
| `path` | `string` | Derived path (e.g. `/entity/show`) |
| `trailId` | `string` | The trail ID this route was derived from |
| `inputSource` | `'query' \| 'body' \| 'webhook'` | Where to read input |
| `trail` | `Trail` | The original trail definition |
| `execute` | `(input, requestId?, abortSignal?, context?) => Promise<Result>` | Validates, layers, resolves request auth when configured, and runs the trail |

For GET routes, the shared Fetch kernel reads repeated query keys as arrays and single occurrences as strings before applying schema-driven conversion. A recognized primitive array field receives an array even when the key occurs only once. For `tag: z.array(z.string())`, `?tag=one` supplies `['one']` and `?tag=one&tag=two` supplies `['one', 'two']`. A missing key stays absent so the schema controls defaults and required fields.

GET query values declared as numbers or booleans are converted at the HTTP boundary before schema validation. This includes primitive literals and union or nullable schemas whose non-null branches all resolve to the same primitive kind. Declared primitive arrays, including homogeneous union or nullable array schemas, apply the same conversion to each element. Numbers use JSON number syntax and must be finite; booleans accept the exact spellings `true` and `false`. Declared strings remain strings. Malformed values and the string `null` continue through normal validation and return a `400` response when the authored schema rejects them.

Root object unions convert a field only when every branch that has its required fields present explicitly owns the field with the same primitive shape; otherwise the raw value is preserved. This keeps unknown and passthrough fields unchanged without choosing a union branch. Fields authored with Zod coercion receive the raw query value so their authored parser retains the same behavior as direct and library invocation; if any supported union branch for a field uses coercion, the boundary conservatively preserves that field.

For versioned trails, query conversion resolves the selected version's input schema. `X-Trails-Version` and `X-Trail-Version` headers take precedence over the `trailVersion` query field, matching execution. If a historical input field conflicts with a layer parameter name rendered for the current version, the boundary preserves raw query strings so it does not guess which schema owns the field.

## Installation

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact @ontrails/http@0.9.0 @ontrails/hono@0.9.0
# or, for Bun-native serving:
bun add --exact @ontrails/http@0.9.0
```

## Migration

Hono integration now lives in `@ontrails/hono`.

<!-- warden-ignore-next-line -->
- Replace `import { trailhead } from '@ontrails/http/hono'` with `import { surface } from '@ontrails/hono'`
- Keep `deriveHttpRoutes()` and the route model imports on `@ontrails/http`
