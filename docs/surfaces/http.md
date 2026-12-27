---
description: Serve your trails over HTTP, choose routes, callers and runtime, receive webhooks, and look up every rule for verbs, input parsing, responses and status codes.
---

# HTTP Surface

The HTTP [surface](../lexicon.md#surface) turns every trail in your [topo](../lexicon.md#topo) into a route. By the end of this page the peaks app will answer HTTP requests, accept a write, and receive a signed webhook, and you will know how each response is decided.

You need the app from [Getting Started](../start/getting-started.md), with the `hello` and `peak.show` trails.

## Open the app over HTTP

Add the surface, then install what it needs:

```bash
bunx trails add surface http --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'
bun install
```

That writes `bin/http.ts`:

```typescript
import { surface } from '@ontrails/hono';

import { app } from '../src/app.js';

await surface(app, { port: 3000 });
```

Start it. It prints nothing and keeps running:

```bash
bun bin/http.ts
```

From another terminal:

```bash
curl 'http://localhost:3000/peak/show?id=rainier'
```

```json
{"data":{"elevationM":4392,"name":"Mount Rainier"}}
```

You did not write a route. The trail ID `peak.show` became the path `/peak/show`, and `intent: 'read'` made it a `GET` that takes its input from the query string.

The server listens on `0.0.0.0`, so other machines on your network can reach it. Pass `hostname: '127.0.0.1'` to keep it local.

## Shape it

### Accept a write

Add a trail that changes something. If you followed [Resources](../guides/resources.md) you already have `peak.add`, so go on to the request. It returns the peak instead of the ID. Otherwise, in `src/trails/peak.ts`, beside `show`, with `AlreadyExistsError` added to the imports from `@ontrails/core`:

```typescript
export const add = trail('peak.add', {
  description: 'Add a peak',
  implementation: (input) => {
    if (peaks.has(input.id)) {
      return Result.err(new AlreadyExistsError(`"${input.id}" already exists`));
    }
    peaks.set(input.id, { elevationM: input.elevationM, name: input.name });
    return Result.ok({ id: input.id });
  },
  input: z.object({
    elevationM: z.number(),
    id: z.string(),
    name: z.string(),
  }),
  intent: 'write',
  output: z.object({ id: z.string() }),
  permit: 'public',
});
```

Restart the server and send JSON:

```bash
curl -X POST http://localhost:3000/peak/add \
  -H 'Content-Type: application/json' \
  -d '{"id":"shasta","name":"Mount Shasta","elevationM":4322}'
```

```json
{"data":{"id":"shasta"}}
```

Send it again and the error decides the status, here `409`:

```json
{"error":{"category":"conflict","code":"AlreadyExistsError","message":"\"shasta\" already exists"}}
```

### Put the routes under a prefix, and leave some out

```typescript
await surface(app, {
  basePath: '/api/v1',
  exclude: ['hello'],
  port: 3000,
});
```

`peak.show` is now `/api/v1/peak/show`, and `hello` has no route. `include` and `exclude` take trail IDs or dotted globs: `*` matches one segment and `**` matches any depth. A trail with `visibility: 'internal'` stays hidden unless `include` names its exact ID.

### Say who may call a protected trail

A trail with a [permit](../lexicon.md#permit) needs a caller whose credential has been verified. Pass `resolvePermit`, which turns the request's credential into a permit:

```typescript
import { surface } from '@ontrails/hono';
import {
  createStaticBearerAdapter,
  resolvePermitFromInput,
} from '@ontrails/permits';

import { app } from '../src/app.js';

const token = process.env['PEAKS_TOKEN'];
if (!token) {
  throw new Error('PEAKS_TOKEN is required');
}

const auth = createStaticBearerAdapter({
  permit: { actors: [], id: 'operator', scopes: ['peak:write'] },
  token,
});

await surface(app, {
  port: 3000,
  resolvePermit: ({ authorization, bearerToken, requestId }) =>
    resolvePermitFromInput({
      authorization,
      bearerToken,
      graph: app,
      requestId: requestId ?? crypto.randomUUID(),
      resources: { auth },
      surface: 'http',
    }),
});
```

Identity enters a network surface only through a verifier like this one. [The network credential posture](../../packages/permits/README.md#the-network-credential-posture) has the rules. [Permits](../guides/permits.md#verify-a-bearer-token-on-http) walks through this step with its checks, and [Sign-in](../guides/sign-in.md) accepts tokens from an identity provider.

### Choose what runs the server

| Import | Use it when |
| --- | --- |
| `@ontrails/hono` | You want [Hono](https://hono.dev), or a server that can move between runtimes. This is what `trails add surface http` writes. |
| `@ontrails/http/bun` | You run on Bun and want its native routes with no web framework. |
| `@ontrails/http/fetch` | Your own server or platform already hands you a `Request`. See [Mount it in your own server](#mount-it-in-your-own-server). |
| `@ontrails/cloudflare/workers` | You deploy to Workers. See the [Cloudflare adapter](../../adapters/cloudflare/README.md). |

All four share one request handler, so parsing, errors, request IDs, cancellation and webhooks behave the same for a matched route. Both `surface()` functions return `{ url, close }`; call `close()` to stop the server.

## Check it

List the routes without starting a server:

```typescript
import { deriveHttpRoutes } from '@ontrails/http';

import { app } from './src/app.js';

for (const route of deriveHttpRoutes(app).unwrap()) {
  console.log(route.method, route.path, route.trailId);
}
```

```text
GET /hello hello
GET /peak/show peak.show
POST /peak/add peak.add
```

`deriveOpenApiSpec(app)` from the same package returns an OpenAPI 3.1 document for those routes. See the [HTTP package](../../packages/http/README.md).

## When a request fails

**`404 Not Found` for a trail that exists.** Compare the method and path with the list above. A read is a `GET`, a trail with no `intent` is a `POST`, and `basePath` changes every path. A wrong path answers a JSON `404` with the message `HTTP route not found`. A wrong method answers `405`, and its `Allow` header lists the methods the path has. Bun, Hono and Cloudflare Workers all answer this way.

**`415`, `Unsupported Content-Type for a JSON request body; send application/json`.** `curl -d` sends a form type by default. Add `-H 'Content-Type: application/json'`.

**`400`, `id: Invalid input: expected string, received undefined`.** The input did not match the schema. For a `GET`, put the value in the query string. A comma-separated value is one string, so repeat the key to send a list.

**`401`, `A credential was presented but this HTTP surface has no permit resolver`.** The client sent a credential and nothing here can verify it. Pass `resolvePermit`, or stop sending the header.

**The server stops at startup and names protected trails with no permit resolver.** The surface would expose a trail with a permit that no caller could satisfy. Pass `resolvePermit`, or `exclude` those trails.

For other symptoms, see [Troubleshooting](../guides/troubleshooting.md).

## Routes

### How trail IDs map to paths

Dots become slashes, and letter case is kept.

| Trail ID | Path |
| --- | --- |
| `hello` | `/hello` |
| `peak.show` | `/peak/show` |
| `peak.note.add` | `/peak/note/add` |

### How intent maps to a method

| Intent | Method | Input comes from |
| --- | --- | --- |
| `read` | `GET` | Query string |
| `write`, or no intent | `POST` | JSON body |
| `destroy` | `DELETE` | JSON body |

`PUT` and `PATCH` come only from webhook sources.

### Collisions

If two trails claim one method and path, `deriveHttpRoutes()` returns a `ValidationError` that names both, and `surface()` throws it. A webhook that claims a trail's route, or overlaps another webhook's pattern, is refused the same way. Warden's `webhook-route-collision` rule reports it earlier.

## Input handling

The parsed input is validated against the trail's schema before the implementation runs.

**Query strings.** One key gives one value. For a field declared as a list of primitives, one key gives a list of one and repeated keys give a list in query order. With `ranges: z.array(z.enum(['cascades', 'sierra'])).default([])`:

| Request | `ranges` |
| --- | --- |
| `/peak/list` | `[]`, from the default |
| `/peak/list?ranges=cascades` | `['cascades']` |
| `/peak/list?ranges=cascades&ranges=sierra` | `['cascades', 'sierra']` |

A missing key stays absent, so a required list with no default fails validation. A blank value is one empty string, not an empty list. Fields declared as numbers or booleans are converted before validation. The [HTTP package](../../packages/http/README.md#httproutedefinition) has the exact conversion rules. The same declaration works for [CLI flags](cli.md#flag-derivation).

**JSON bodies.** A `POST` or `DELETE` body is read as JSON. `text/plain`, `application/x-www-form-urlencoded`, `multipart/form-data` and a body with no `Content-Type` all answer `415`, and the trail does not run. A request with no body needs no `Content-Type`. A body over 1 MiB answers `413`; `maxJsonBodyBytes` changes the limit.

**Versions.** A versioned trail accepts a `trailVersion` field, or an `X-Trails-Version` or `X-Trail-Version` header. The version is removed before the trail's input is validated. OpenAPI names the live versions and marks the deprecated ones with their successor.

A request that selects a deprecated version still runs. Its response carries `x-trails-deprecated`, on failures too, which names that version and the one to use instead: `version=1, successor=3`. The successor is left out when the trail does not record one, or when it is archived. For a browser on another origin, add the header to `Access-Control-Expose-Headers`.

**Webhooks.** See [Receive a webhook](#receive-a-webhook).

### Dry run

Add `dryRun=true` to the query of any trail route to run it without making a change:

```bash
curl -i -X POST 'http://localhost:3000/peak/add?dryRun=true' \
  -H 'Content-Type: application/json' \
  -d '{"id":"shasta","name":"Mount Shasta","elevationM":4322}'
```

The response carries `x-trails-dry-run: true`, on failures too. Check for that header: a server older than this option ignores the parameter and makes the change.

`peak.add` above answers `400`, because it changes a map in its own file and declares no resource that could stand in for the write. [Supporting dry run](../guides/resources.md#dry-run) explains how a trail gains it.

- The parameter accepts exactly `true` or `false`, once. Anything else answers `400` without the header.
- OpenAPI lists the parameter on operations that write or destroy and support it.
- A trail that reads its input from the query and has its own `dryRun` field keeps that field.
- A webhook route leaves the parameter to the sender.
- For a browser on another origin, add `x-trails-dry-run` to `Access-Control-Expose-Headers`.

## Receive a webhook

A webhook is a source that a trail listens to with `on`. Declare it with `webhook()` from `@ontrails/core`, and the HTTP surface adds the route. This one accepts a survey result, after checking an HMAC signature:

```typescript
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  getWebhookHeader,
  PermissionError,
  Result,
  trail,
  webhook,
} from '@ontrails/core';
import { z } from 'zod';

const survey = z.object({ elevationM: z.number(), id: z.string() });

const surveyReceived = webhook('webhook.survey.received', {
  parse: survey,
  path: '/webhooks/survey',
  verify: (request) => {
    const secret = process.env['SURVEY_WEBHOOK_SECRET'];
    const signature = getWebhookHeader(request, 'x-survey-signature');
    // Check the hex first: Buffer.from(_, 'hex') silently drops bad input.
    if (!secret || !signature || !/^(?:[0-9a-f]{2})+$/i.test(signature)) {
      return Result.err(new PermissionError('Invalid survey signature'));
    }
    const body =
      typeof request.body === 'string'
        ? request.body
        : new Uint8Array(request.body);
    const expected = createHmac('sha256', secret).update(body).digest();
    const received = Buffer.from(signature, 'hex');
    // timingSafeEqual needs equal lengths.
    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, expected)
    ) {
      return Result.err(new PermissionError('Invalid survey signature'));
    }
    return Result.ok();
  },
});

export const recordSurvey = trail('peak.record-survey', {
  implementation: (input) => Result.ok({ recorded: input.id }),
  input: survey,
  intent: 'write',
  on: [surveyReceived],
  output: z.object({ recorded: z.string() }),
});
```

Start the server with a secret, then sign a request the way the sender would:

```bash
body='{"id":"rainier","elevationM":4392}'
signature=$(printf '%s' "$body" | openssl dgst -sha256 -hmac "$SURVEY_WEBHOOK_SECRET" | sed 's/^.* //')
curl -X POST http://localhost:3000/webhooks/survey \
  -H 'Content-Type: application/json' -H "x-survey-signature: $signature" -d "$body"
```

```json
{"data":{"recorded":"rainier"}}
```

A wrong signature answers `403`, and the trail does not run.

The order is fixed. `verify` sees the raw body, headers, method and path first, before JSON parsing could change the signed bytes. The JSON is then validated by `parse`, and its result by the trail's own `input`, so the two schemas must be compatible. `method` accepts `GET`, `PUT`, `PATCH`, `POST` or `DELETE`, and defaults to `POST`. A trail that has a webhook source gets that route and no direct one.

A source is not tied to a provider. Wrap `webhook()` for Stripe, GitHub or Slack with that provider's `verify` and `parse`, rather than inventing a new kind of source.

### Path parameters, raw bodies and headers

Use these options when each sender has its own path or secret, or when the trail needs the exact bytes:

```typescript
const stationUpload = webhook('webhook.station.upload', {
  headers: ['content-type'],
  parse: z.object({
    headers: z.record(z.string(), z.string()),
    rawBody: z.string(),
    stationId: z.string(),
  }),
  path: '/hooks/:stationId',
  rawBody: true,
  resources: [stationSecrets],
  verify: (request, ctx) => {
    if (ctx === undefined) {
      return Result.err(new PermissionError('Missing verify context'));
    }
    const secrets = stationSecrets.from(ctx);
    return checkSignature(request, secrets);
  },
});
```

`verify` reaches the [resources](../guides/resources.md) that the source declares; `checkSignature` stands for your own check. Using a path parameter, `rawBody` or `headers` changes what the trail receives to an envelope, `{ ...pathParams, body?, headers?, rawBody? }`:

- Path values arrive under their segment names.
- `headers` holds only the headers you listed, in lowercase.
- With `rawBody: true`, `rawBody` is the exact text, a body that is not JSON is accepted, and `body` is present when the text parses as JSON.
- `parse` validates the envelope, so the trail's input stays declared by a schema.

A successful envelope request answers `202`. A plain webhook answers `200`.

Two patterns that can match one path, such as `/hooks/:stationId` and `/hooks/github`, count as a collision.

## Responses

A success is `200` with the output under `data`. A failure has the status from the table below and this body:

```json
{
  "error": {
    "category": "not_found",
    "code": "NotFoundError",
    "message": "No peak named \"olympus\""
  }
}
```

`code` is the error's class name. Messages are redacted before they are returned. An internal error gets a generic message, and an exception that is not a `TrailsError` is reported as `InternalError` with `Internal server error` and status `500`.

### Files and images

A trail with `output: blobRefSchema` streams the bytes instead of JSON:

```typescript
export const photo = trail('peak.photo', {
  implementation: async (input) => {
    const file = Bun.file(`photos/${input.id}.png`);
    if (!(await file.exists())) {
      return Result.err(new NotFoundError(`No photo of "${input.id}"`));
    }
    return Result.ok(
      createBlobRef({
        data: await file.bytes(),
        mimeType: 'image/png',
        name: `${input.id}.png`,
        size: file.size,
      })
    );
  },
  input: z.object({ id: z.enum(['rainier', 'whitney']) }),
  intent: 'read',
  output: blobRefSchema,
});
```

`Content-Type` comes from `mimeType` and `Content-Length` from `size`. `data` can be a `Uint8Array` or a `ReadableStream`. A failure still uses the JSON body, so a client can branch on the content type.

## Status codes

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

## Surface options

`surface(graph, options)` and `createApp(graph, options)` take the same options.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `basePath` | `string` | `''` | Prefix for every derived path |
| `configValues` | `Record<string, Record<string, unknown>>` | *none* | Resource config values by resource ID |
| `createContext` | `() => TrailContextInit \| Promise<TrailContextInit>` | default context | Per-request context, such as a logger. It never supplies identity |
| `exclude` | `readonly string[]` | *none* | Trail IDs to leave out |
| `hostname` | `string` | `'0.0.0.0'` | Address `surface()` binds |
| `include` | `readonly string[]` | *none* | Only these trail IDs |
| `intent` | `readonly Intent[]` | *none* | Only trails with these intents |
| `layers` | `readonly Layer[]` | `[]` | Layers that wrap each run, in order |
| `maxJsonBodyBytes` | `number` | `1048576` | Largest JSON body, in bytes. A larger one gets status 413 |
| `name` | `string` | *none* | Accepted but not used yet |
| `oauth` | `HttpOAuthOptions` | *none* | [OAuth](#oauth) metadata and Bearer challenges |
| `port` | `number` | `3000` | Port `surface()` listens on |
| `resolvePermit` | `ResolveHttpPermit` | *none* | Verifies credentials. Required when a protected trail is exposed |
| `resources` | `ResourceOverrideMap` | *none* | Resource instances for this surface |
| `validate` | `boolean` | `true` | `false` skips topo validation at startup |

Layers belong to the surface that receives them. They can read the trail and its context, and they do not appear in the topo.

### OAuth

Pass `oauth` to publish protected-resource metadata and answer with Bearer challenges. Verification stays in `resolvePermit`. A missing or invalid credential answers `401`, a verified permit that lacks a scope answers `403`, and responses that depend on a permit are private and not stored. [OAuth protected-resource discovery](../../packages/http/README.md#oauth-protected-resource-discovery) has the setup, including servers behind a TLS proxy.

### Request IDs and cancellation

`X-Request-ID` on a request becomes the run's request ID, and the response returns it in the same header, on success and on failure. Without it, the context's own ID is used and the response has no such header.

If the client disconnects, `ctx.abortSignal` is aborted. A long implementation should check it and return a `CancelledError`:

<!-- ropes-disable-next-line code-block-parse -->
```typescript
implementation: async (input, ctx) => {
  for (const chunk of chunks) {
    if (ctx.abortSignal?.aborted) {
      return Result.err(new CancelledError('Request cancelled'));
    }
    await processChunk(chunk);
  }
  return Result.ok({ done: true });
},
```

## Mount it in your own server

`createFetchHandler()` returns a function from `Request` to `Response` and opens no port:

```typescript
import { createFetchHandler } from '@ontrails/http/fetch';

import { app } from './src/app.js';

export default { fetch: createFetchHandler(app, { basePath: '/api' }) };
```

If your framework registers routes one at a time, pair `deriveHttpRoutes()` with `createRouteHandler()`:

```typescript
import { deriveHttpRoutes } from '@ontrails/http';
import { createRouteHandler } from '@ontrails/http/fetch';
import { Hono } from 'hono';

import { app } from './src/app.js';

const server = new Hono();
const routes = deriveHttpRoutes(app, { basePath: '/api' });
if (routes.isErr()) throw routes.error;

for (const route of routes.value) {
  const handler = createRouteHandler(route);
  server.on(route.method, route.path, (c) => handler(c.req.raw));
}

export default server;
```

Both keep the shared parsing, errors, cancellation and webhook handling. Names follow one rule across the package: `derive*` returns data from the topo, `create*` builds a handler without listening, and `surface()` opens the server.

If you call a route definition's `execute()` yourself, pass the request headers as its fourth argument so that credentials can be resolved. `deriveHttpRoutes()` defaults to the `host` credential posture for these in-process callers.

## Where to go next

- [HTTP package](../../packages/http/README.md): route definitions, OpenAPI, unmatched-request hooks and adapter tests.
- [Permits](../guides/permits.md): scopes, callers and refusal tests. The [package](../../packages/permits/README.md#auth-adapters) lists the JWT, API key and custom adapters.
- [MCP Over HTTP](mcp-http.md): serve agents from the same process.
- [Typed clients](../../packages/client/README.md): call these routes from TypeScript.

Where this comes from: `packages/http/src/` (`build.ts`, `fetch.ts`, `bun.ts`, `oauth.ts`), `adapters/hono/src/`, `packages/core/src/webhook.ts`, and the tests beside them. The status table is generated from `packages/core/src/errors.ts`.
