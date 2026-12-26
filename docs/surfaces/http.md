# HTTP Surface

The HTTP surface turns every exposed trail into a route. Routes are derived from trail IDs, HTTP verbs from intent, input parsing from the method, and error responses from the error taxonomy.

The package separates framework-agnostic route building (`@ontrails/http`), shared Web Fetch request handling (`@ontrails/http/fetch`), the Hono adapter (`@ontrails/hono`), and Bun-native serving (`@ontrails/http/bun`).

## Setup

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact @ontrails/http@0.9.0 @ontrails/hono@0.9.0
```

```typescript
import { surface } from '@ontrails/hono';
import { graph } from './app';

await surface(graph, { port: 3000 });
```

That starts an HTTP server with every exposed trail registered as a route.

For Bun-native serving without Hono:

```bash
bun add --exact @ontrails/http@0.9.0
```

```typescript
import { surface } from '@ontrails/http/bun';
import { graph } from './app';

await surface(graph, { port: 3000 });
```

`@ontrails/hono` is the portable Hono integration. `@ontrails/http/bun` uses Bun's native `routes` fast path, keeps a Fetch fallback for unmatched requests, and adds no third-party HTTP framework dependency.

## Rendering and runtime binding

HTTP follows the surface naming split:

- `deriveHttpRoutes()` and `deriveOpenApiSpec()` are `derive*` renderings from
  the topo. They do not open a server.
- `createRouteHandler()` and `createFetchHandler()` from
  `@ontrails/http/fetch` are `create*` runtime helpers. They return Web
  Standard `Request` -> `Response` handlers without listening on a port.
- `surface()` opens the boundary: `@ontrails/hono` starts the adapter binding
  to Hono; `@ontrails/http/bun` starts the native Bun HTTP binding through
  `Bun.serve()`.

The shared Fetch kernel owns query/body parsing, content-length validation, public error rendering, diagnostics, request ID/header forwarding, abort propagation, and webhook verification/parsing. Hono and Bun consume the same kernel so those behaviors stay in parity.

Versioned trails expose a surface-owned `trailVersion` request field and also accept `X-Trails-Version` / `X-Trail-Version` headers. The selected version is stripped before trail input validation and forwarded to the shared execution pipeline.

## OAuth protected resources

HTTP hosts can opt into protected-resource discovery and Bearer challenges with the `oauth` option. Provide the trusted external HTTPS resource URL, the primary issuer, and an optional ordered list of additional issuers. Configure token verification and the expected audience separately through `resolvePermit`. The Fetch kernel, Bun, Hono, and Workers share the same rendering. Behind trusted TLS termination, `useConfiguredOrigin` uses the configured origin and the request's original path and query.

An origin resource publishes a public scope union at `/.well-known/oauth-protected-resource`. A challenge points to the metadata for the exact requested protected operation. Missing or invalid authentication returns 401, and a verified permit missing required scopes returns 403. Permit-dependent responses use private, no-store caching. See the [HTTP package setup](../../packages/http/README.md#oauth-protected-resource-discovery) and [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728.html).

## How Trail IDs Map to Routes

Dots in trail IDs become path segments:

| Trail ID       | Route path        |
| -------------- | ----------------- |
| `greet`        | `/greet`          |
| `entity.show`  | `/entity/show`    |
| `entity.add`   | `/entity/add`     |
| `math.add`     | `/math/add`       |

A `basePath` option prepends a prefix to all routes:

```typescript
await surface(graph, { basePath: '/api/v1', port: 3000 });
// entity.show -> /api/v1/entity/show
```

## Intent to HTTP Verb Mapping

The trail's `intent` determines which HTTP method the route uses:

| Intent      | HTTP Method | Rationale                          |
| ----------- | ----------- | ---------------------------------- |
| `read`      | GET         | Safe, no side effects              |
| `destroy`   | DELETE      | Irreversible removal               |
| *(default)* | POST        | Mutations, creates, general writes |

If no intent is declared, the trail defaults to POST.

## Input Handling

Input parsing depends on the HTTP method:

- **GET** -- Query parameters are parsed into an object. For recognized primitive array fields, one key occurrence produces a one-element array and repeated keys produce an array in query order.
- **POST / DELETE** -- The request body is read as JSON. A `text/plain`, `application/x-www-form-urlencoded` or `multipart/form-data` request answers `415` and the trail does not run, and so does a body sent with no `Content-Type`; send `Content-Type: application/json`. A request with no body needs no `Content-Type`.
- **Webhook routes** -- The shared Fetch kernel reads the raw body first, runs the webhook `verify` hook if one is defined, parses JSON, then validates the parsed payload against the source's `parse` schema before executing the trail.

For direct routes, the parsed input is validated against the trail's Zod schema before the implementation receives it. For webhook routes, the source `parse` schema validates the JSON payload first, then the receiving trail's `input` schema validates the value passed into the trail.

For example, declare `tags: z.array(z.enum(['red', 'blue'])).default([])` on a read trail at `/list-tags`. Request `/list-tags` for `[]`, `/list-tags?tags=red` for `['red']`, or `/list-tags?tags=red&tags=blue` for `['red', 'blue']`. Omission leaves the field absent so the schema can apply its default; without a default, a required array still fails validation. A blank value is one empty string, not an empty list. Use repeated keys, not comma-separated values.

The same declaration supports [CLI array flags](cli.md#flag-derivation) without a scalar-or-array union.

### Dry run

Add `dryRun=true` to the query of any trail route to run it without making a change:

```bash
curl -i -X POST 'http://localhost:3000/entity/add?dryRun=true' -H 'Content-Type: application/json' -d '{"name":"Delta"}'
# x-trails-dry-run: true
```

Every response to that request carries `x-trails-dry-run: true`, including failures. Check for the header: a server that predates this option ignores the parameter and makes the change. The parameter accepts exactly `true` or `false`, once. A trail that does not [support dry run](../guides/resources.md#dry-run) answers with a validation error instead of running. OpenAPI lists the parameter on the operations that write or destroy and support it.

A trail that reads its input from the query and has its own `dryRun` field keeps that field. Webhook routes leave the parameter to the sender. For browser callers on another origin, add `x-trails-dry-run` to `Access-Control-Expose-Headers`.

## Webhook Activation Sources

Webhook activation is declared in core with `webhook()` and materialized by the HTTP surface. The source is provider-agnostic: Stripe, GitHub, Slack, or an internal webhook adapter should all produce the same universal source shape instead of inventing provider-specific activation kinds.

```typescript
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  getWebhookHeader,
  PermissionError,
  Result,
  topo,
  trail,
  webhook,
} from '@ontrails/core';
import { z } from 'zod';

const paymentReceived = webhook('webhook.payment.received', {
  path: '/webhooks/payment',
  parse: z.object({
    amount: z.number(),
    paymentId: z.string(),
  }),
  verify: (request) => {
    const secret = process.env.PAYMENT_WEBHOOK_SECRET;
    const signature = getWebhookHeader(request, 'x-payment-signature');
    if (secret === undefined || signature === undefined) {
      return Result.err(new PermissionError('Invalid webhook signature'));
    }
    // Compute the expected HMAC over the raw body and compare in
    // constant time. `timingSafeEqual` requires equal-length buffers,
    // so guard the length before calling it.
    const body =
      typeof request.body === 'string'
        ? Buffer.from(request.body, 'utf8')
        : Buffer.from(request.body);
    const expected = createHmac('sha256', secret).update(body).digest();
    // Validate the hex format strictly before decoding. `Buffer.from(_, 'hex')`
    // silently truncates invalid or odd-length input rather than throwing,
    // which could let a malformed signature decode to bytes that pass
    // `timingSafeEqual`. Require an even-length string of hex characters.
    if (
      signature.length === 0 ||
      signature.length % 2 !== 0 ||
      !/^[0-9a-f]+$/i.test(signature)
    ) {
      return Result.err(
        new PermissionError('Invalid webhook signature format')
      );
    }
    const received = Buffer.from(signature, 'hex');
    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, expected)
    ) {
      return Result.err(new PermissionError('Invalid webhook signature'));
    }
    return Result.ok();
  },
});

const receivePayment = trail('payment.receive', {
  implementation: async (input) => Result.ok({ recorded: input.paymentId }),
  input: z.object({
    amount: z.number(),
    paymentId: z.string(),
  }),
  on: [paymentReceived],
  output: z.object({ recorded: z.string() }),
});

export const graph = topo('billing', { receivePayment });
```

When `surface(graph)` runs, the source above becomes `POST /webhooks/payment`. A `method` field can opt into `GET`, `PUT`, `PATCH`, `POST`, or `DELETE`; `POST` is the default.

The `parse` schema describes the payload after JSON parsing and before the trail runs. Its output must be compatible with the receiving trail's `input` schema. The optional `verify` hook receives the raw body plus request headers, method, and path so signature checks can run before JSON parsing changes the bytes being signed.

Provider adapter helpers should wrap this shape, not replace it:

```typescript
export const stripePaymentSucceeded = webhook(
  'webhook.stripe.payment-succeeded',
  {
    path: '/webhooks/stripe',
    parse: stripePaymentSucceededPayload,
    verify: verifyStripeSignature,
  }
);
```

Route collision handling is explicit. If two webhook sources claim the same method and path, or a webhook source collides with a derived direct trail route such as `trail('webhooks.payment', ...)`, `deriveHttpRoutes()` returns a `ValidationError` and Warden reports `webhook-route-collision`. The rule also flags dynamic patterns that can match the same request path (`/hooks/:endpoint` overlaps `/hooks/github`), not just exact duplicates.

### Ingress envelopes: dynamic paths, raw body, allowlisted headers

Store-verified, per-endpoint ingress is declared on the source. A `webhook()` may use dynamic path segments, opt into raw body delivery, allowlist headers for the trail boundary, and declare resources its `verify` can reach:

```typescript
const relayIngress = webhook('relay.ingress', {
  path: '/hooks/:endpointId',
  rawBody: true,
  headers: ['content-type', 'x-junction-signature'],
  parse: z.object({
    endpointId: z.string(),
    headers: z.record(z.string(), z.string()),
    rawBody: z.string(),
  }),
  resources: [relayStoreResource],
  verify: (request, ctx) => {
    if (ctx === undefined) {
      return Result.err(new PermissionError('Missing verify context'));
    }
    // ctx reaches declared resources — e.g. per-endpoint secrets.
    const store = relayStoreResource.from(ctx);
    /* ... */
    return Result.ok();
  },
});
```

When any of these features is used, the delivered value is an **envelope** instead of the bare JSON body: `{ ...pathParams, body?, headers?, rawBody? }`. Segment values arrive under their segment names, `headers` contains only the lowercased allowlisted entries, `rawBody` is the exact body text (with `rawBody: true`, a non-JSON body is not a surface failure — the trail owns interpretation; `body` is the parsed JSON when parseable). The `parse` schema validates the envelope at the boundary, so the trail input stays schema-declared. Envelope-mode ingress responds `202 Accepted` on success; classic static webhooks keep their `200` and JSON-body gating.

## Response Format

### Success

```json
{
  "data": { "name": "Alpha", "type": "concept", "tags": ["core"] }
}
```

Successful responses use HTTP 200, except envelope-mode webhook ingress, which uses 202.

### Error

```json
{
  "error": {
    "message": "Entity not found: Omega",
    "code": "NotFoundError",
    "category": "not_found"
  }
}
```

The `code` is the error class name. The `category` matches the error taxonomy. HTTP bodies use the shared public error rendering: `TrailsError` messages are redacted before they are returned, internal-category errors are made opaque, and unknown native errors are reported as `InternalError` with `Internal server error`.

### Blob outputs

When a trail declares `output: blobRefSchema`, the derived route streams the returned `BlobRef`'s bytes instead of the JSON envelope: `Content-Type` comes from the blob's `mimeType` and `Content-Length` from its `size`. Both `Uint8Array` and `ReadableStream` payloads stream as-is. Error results from the same trail still use the JSON error envelope, so clients can branch on the response content type.

```typescript
const fileRaw = trail('file.raw', {
  implementation: async (input, ctx) => Result.ok(createBlobRef({/* ... */})),
  input: z.object({ name: z.string() }),
  intent: 'read',
  output: blobRefSchema,
});
// GET /file/raw?name=notes.txt → 200 with raw bytes + the blob's mimeType
```

## Status Code Mapping

Status codes come directly from the error taxonomy -- the same mapping used across all surfaces:

<!-- error-taxonomy:start -->
<!-- GENERATED: in the Trails repository, run `bun run error-taxonomy:sync`; check with `bun run error-taxonomy:check`. Variant: http. -->

| Category | HTTP Status | Retryable | Fixed Classes |
| --- | --- | --- | --- |
| `validation` | 400 | No | `ValidationError`, `AmbiguousError` |
| `not_found` | 404 | No | `NotFoundError`, `VersionNotSupportedError` |
| `conflict` | 409 | No | `AlreadyExistsError`, `ConflictError` |
| `permission` | 403 | No | `PermissionError`, `PermitError` |
| `timeout` | 504 | Yes | `TimeoutError` |
| `rate_limit` | 429 | Yes | `RateLimitError` |
| `network` | 502 | Yes | `NetworkError` |
| `shift` | 503 | Yes | `WorkspaceShiftError` |
| `internal` | 500 | No | `AssertionError`, `InternalError`, `DerivationError`, `RecoverableCompletionError` |
| `auth` | 401 | No | `AuthError` |
| `cancelled` | 499 | No | `CancelledError` |

Dynamic classes:

- `RetryExhaustedError` inherits category and surface codes from its wrapped `TrailsError`; retryable is always No.
<!-- error-taxonomy:end -->

Unrecognized errors (non-`TrailsError` exceptions) return 500 with `category: 'internal'`.

## Execution Layers

HTTP accepts execution layers in the surface options. They wrap trail execution for requests on that surface before execution enters the implementation; they are not declared on the topo or surfaced as contract graph nodes in v1.

```typescript
import { surface } from '@ontrails/hono';
import { loggingLayer, rateLimitLayer } from './layers';

await surface(graph, {
  layers: [loggingLayer, rateLimitLayer],
  port: 3000,
});
```

Layers run in order, wrapping trail execution. They have access to the trail and its context, so they can inspect intent, metadata, and markers.

## CreateAppOptions

`surface(graph, options)` and `createApp(graph, options)` share the same options bag. The most useful fields are:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `basePath` | `string` | `''` | Prefix for all derived route paths |
| `configValues` | `Record<string, Record<string, unknown>>` | *none* | Resource config values keyed by resource ID |
| `createContext` | `() => TrailContextInit \| Promise<TrailContextInit>` | default context | Factory for per-request TrailContext init data |
| `exclude` | `readonly string[]` | *none* | Exclude matching trail IDs from the surface |
| `hostname` | `string` | `'0.0.0.0'` | Bind address used by `surface()` |
| `include` | `readonly string[]` | *none* | Narrow the surface to matching trail IDs |
| `intent` | `readonly Intent[]` | *none* | Filter exposed trails by intent |
| `layers` | `readonly Layer[]` | `[]` | Execution layers to compose around implementations |
| `maxJsonBodyBytes` | `number` | `1048576` | Largest accepted JSON request body in bytes; larger bodies answer 413 |
| `name` | `string` | *none* | Accepted but currently unused — reserved for future use |
| `oauth` | `HttpOAuthOptions` | *none* | Protected-resource metadata and Bearer challenges |
| `port` | `number` | `3000` | Listen port used by `surface()` |
| `resolvePermit` | `ResolveHttpPermit` | *none* | Verifies request credentials; required when the surface exposes protected trails |
| `resources` | `ResourceOverrideMap` | *none* | Explicit resource instances for this surface |
| `validate` | `boolean` | `true` | Set to `false` to skip topo validation at startup |

## Request ID Bridging

The handler reads `X-Request-ID` from inbound requests and passes it through to the `TrailContext`. If no header is present, the context's default ID is used.

## Escape Hatch

For custom setups, use `@ontrails/http/fetch` when you want Trails to keep owning the request/response semantics and your runtime to own the server:

```typescript
import { createFetchHandler } from '@ontrails/http/fetch';

const fetch = createFetchHandler(graph, { basePath: '/api' });

export default {
  fetch,
};
```

If your framework needs route-by-route registration, combine `deriveHttpRoutes()` with `createRouteHandler()`:

```typescript
import { deriveHttpRoutes } from '@ontrails/http';
import { createRouteHandler } from '@ontrails/http/fetch';
import { Hono } from 'hono';

const hono = new Hono();
const routesResult = deriveHttpRoutes(graph, { basePath: '/api' });

if (routesResult.isErr()) {
  throw routesResult.error; // ValidationError if route collisions are detected
}

for (const route of routesResult.value) {
  const handler = createRouteHandler(route);
  hono.on(route.method, route.path, (c) => handler(c.req.raw));
}

export default hono;
```

This gives you full control over the HTTP framework while preserving the shared query/body parsing, error rendering, diagnostics, abort propagation, and webhook behavior.

`deriveHttpRoutes()` returns `Result<HttpRouteDefinition[], Error>`. If two trails resolve to the same method + path (e.g. two trails both map to `POST /entity/add`), it returns a `ValidationError` describing the collision instead of silently overwriting a route.

## Request Context and AbortSignal Propagation

The HTTP request's abort signal is forwarded to `TrailContext.abortSignal`. If the client disconnects or cancels the request mid-flight, the trail's implementation sees the aborted signal. Pass request headers as the fourth `execute` argument when the HTTP surface should resolve Bearer credentials into `ctx.permit`. Every network entry point builds on the `network` credential posture: a `createContext` permit is never an identity source there, a presented credential without `resolvePermit` is an `AuthError`, and protected trails without a resolver are refused when the surface is built. In-process callers of `deriveHttpRoutes` keep the default `host` posture. Both postures resolve credentials through the shared reconciliation in `@ontrails/permits`, so a presented credential with no resolver is refused in process as well (an `AuthError`), and resolved permits carry `admission` evidence.

```typescript
const longTask = trail('report.generate', {
  implementation: async (input, ctx) => {
    for (const chunk of data) {
      if (ctx.abortSignal?.aborted) {
        return Result.err(new CancelledError('Request cancelled'));
      }
      await processChunk(chunk);
    }
    return Result.ok({ report: '...' });
  },
});
```

## Example: Full HTTP Entry Point

```typescript
import { createTrailContext } from '@ontrails/core';
import { surface } from '@ontrails/hono';
import { graph } from './app';
import { createStore } from './store';

const store = createStore([{ name: 'Alpha', tags: ['core'], type: 'concept' }]);

await surface(graph, {
  createContext: () => createTrailContext({ store }),
  port: 3000,
});
```

```bash
curl http://localhost:3000/entity/show?name=Alpha
# {"data":{"name":"Alpha","type":"concept","tags":["core"]}}

curl -X POST http://localhost:3000/entity/add \
  -H 'Content-Type: application/json' \
  -d '{"name":"Delta","type":"tool"}'
# {"data":{"name":"Delta","type":"tool","tags":[]}}
```
