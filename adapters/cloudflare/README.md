# @ontrails/cloudflare

The Cloudflare adapter collection for Trails. One package, one subpath per Cloudflare service, each connecting a service to the Trails primitive it naturally serves:

| Subpath | Serves | Status |
| --- | --- | --- |
| `@ontrails/cloudflare/workers` | HTTP surface materializer (fetch handler) | ✅ |
| `@ontrails/cloudflare/kv` | Key-value resource | ✅ |
| `@ontrails/cloudflare/d1` | D1-backed store resource | ✅ |
| `@ontrails/cloudflare/queues` | Queue producer resource + consumer materializer | ✅ |
| `@ontrails/cloudflare/schedules` | Cron Triggers materializer for core `schedule()` sources (UTC only) | ✅ |
| `@ontrails/cloudflare/r2` | R2 blob/object resource | ✅ |
| `@ontrails/cloudflare/secrets` | Secrets Store resource | ✅ |
| `@ontrails/cloudflare/rate-limit` | Rate Limiting resource and layer | ✅ |
| `@ontrails/cloudflare/email` | Email Service sending resource | ✅ |
| `@ontrails/cloudflare/deploy` | Typed deployment config read from `trails.lock` | ✅ |
| `@ontrails/cloudflare/scaffold` | Files that `trails create --deploy cloudflare` and `trails add deploy cloudflare` add | ✅ |

For a new app, start with `trails create my-app --deploy cloudflare`. For an app you already have, run `trails add deploy cloudflare`. [Ship on Cloudflare](../../docs/guides/ship-on-cloudflare.md) takes either one from there to a deploy. This README describes each entry.

Adapter composition doctrine applies throughout: subpaths take primitive-authored declarations (a resource definition, a surface config) and never shadow authoring verbs. Bindings arrive ambiently on the Worker `env`, so runtime dependencies are near-zero.

## What each entry needs

Install `@ontrails/cloudflare`, `@ontrails/core`, `@ontrails/http` and `zod`. The other role packages are peers, and each entry loads only the ones listed here:

| Entry | Role packages it loads |
| --- | --- |
| `@ontrails/cloudflare` | `@ontrails/blob`, `@ontrails/http`, `@ontrails/kv`, `@ontrails/queue`, `@ontrails/store` |
| `@ontrails/cloudflare/workers` | `@ontrails/http`, `@ontrails/queue` |
| `@ontrails/cloudflare/kv` | `@ontrails/kv` |
| `@ontrails/cloudflare/d1` | `@ontrails/store` |
| `@ontrails/cloudflare/queues` | `@ontrails/queue` |
| `@ontrails/cloudflare/schedules` | None |
| `@ontrails/cloudflare/r2` | `@ontrails/blob` |
| `@ontrails/cloudflare/secrets` | None |
| `@ontrails/cloudflare/rate-limit` | None |
| `@ontrails/cloudflare/email` | None |
| `@ontrails/cloudflare/deploy` | None |
| `@ontrails/cloudflare/scaffold` | None |
| `@ontrails/cloudflare/wrangler` | None |

Bun, npm and pnpm install the peers for you, without a warning. Yarn 1 does not: it warns about each one it leaves out, and you add the ones your entries load. An app that exports `cloudflareOverlay` imports the package root, so it needs all of them. When your own code imports a role package, list it in your `package.json` at the same version as the adapter.

## `/workers` — the Worker materializer

`createWorkersHandler(graph, options)` produces the Worker export for Cloudflare runtime entrypoints. Its `fetch(request, env, ctx)` member delegates to the shared HTTP fetch kernel from `@ontrails/http` — the same kernel behind the Bun and Hono surfaces, so routes, validation, error rendering, and webhook handling behave identically. Its `queue(batch, env, ctx)` member dispatches first-class core `queue()` activation sources through the `/queues` materializer, and its `scheduled(controller, env, ctx)` member fires core `schedule()` sources whose cron matches the triggering Cron Trigger through the `/schedules` materializer.

```ts
// src/worker.ts
import { createWorkersHandler } from '@ontrails/cloudflare/workers';
import { graph } from './app.js';

export default createWorkersHandler(graph, { basePath: '/api' });
```

Options mirror the other HTTP surfaces: `basePath`, `configValues`, `createContext`, `layers`, `maxJsonBodyBytes`, `oauth`, `resolvePermit`, `validate`, plus include/exclude/intent filtering. `host` and `mcp` are described below. The Worker accepts identity only through `resolvePermit`, as [the network credential posture](../../packages/permits/README.md#the-network-credential-posture) explains; without it, a topo that exposes protected trails answers every request with a rendered `ValidationError`. `resources` accepts either a static override map or a function of the Worker env:

```ts
export default createWorkersHandler(graph, {
  resources: (env) => ({ audit: createAuditClient(env['AUDIT_URL']) }),
});
```

The HTTP `resolvePermit` callback also receives `env` alongside the shared credential candidates and headers. Read issuer configuration or an authentication service binding there, and perform verification on every request. Each callback receives the bindings supplied to its own `fetch` call, including when requests overlap or the env identity changes. Omitting env supplies an empty binding map. Existing HTTP resolver functions continue to work.

```ts
export default createWorkersHandler(graph, {
  resolvePermit: ({ bearerToken, env }) =>
    verifyToken(bearerToken, env['AUTH_ISSUER']),
});
```

Here `verifyToken` is the app's verifier returning the existing HTTP permit `Result`. Worker bindings remain adapter-owned and stay outside surface-agnostic trail context.

### MCP host slot

Author the endpoint path once in a pure module, without constructing a surface in the topo module:

```ts
// src/host.ts
import type { WorkersHostConfig } from '@ontrails/cloudflare/workers';

export const workerHost = {
  mcp: { path: '/mcp' },
} satisfies WorkersHostConfig;
```

The Worker entry supplies that value and a separate structural factory. This example is a host test double, not an MCP protocol implementation:

```ts
// src/worker.ts
import { createWorkersHandler } from '@ontrails/cloudflare/workers';
import { graph } from './app.js';
import { workerHost } from './host.js';

export default createWorkersHandler(graph, {
  host: workerHost,
  mcp: (context) => async (request) =>
    Response.json({
      path: new URL(request.url).pathname,
      resourceIds: Object.keys(context.resources),
    }),
});
```

The factory receives the same shared config/context hooks and selection options as the HTTP host, plus a `ResourceOverrideMap` resolved through the existing env bridge. It must honor those selections when building its surface. Explicit resource overrides retain precedence. MCP selects surface trails and their composition closure; webhook-only and queue-only resources are not required. A new env identity creates a fresh MCP materialization; the same identity reuses it. Keep request-specific credentials and permit checks inside the returned handler, not in the cached factory.

`host.mcp.path` and `mcp` must be configured together. The MCP path is absolute and independent of the HTTP `basePath`. The host uses an exact, case-sensitive serialized URL pathname: `/mcp`, `/mcp/`, and `/mcp-other` are different paths, and query strings do not affect matching. The schema rejects relative/noncanonical paths, queries, fragments, backslashes and globs. Every method on that exact path goes to the supplied handler, which owns protocol/method policy. Its responses and errors never fall through to HTTP or assets. A conflicting HTTP route, including a parameterized route or `basePath`, fails explicitly instead of hiding a trail.

`workersHostConfigSchema` validates the host data shared by runtime routing and saved deployment facts. Pass the same value to `createWorkersHandler(graph, { host })` and `createCloudflareOverlay(host)`, then export the latter in `trailsOverlays`. MCP paths and assets bindings are recorded together with the resource facts. The config contains only data, so deriving the lock can inspect it without loading an MCP SDK object or native Worker environment.

To serve MCP, install `@ontrails/mcp` and return its fetch handler from the factory:

```ts
import { createFetchHandler } from '@ontrails/mcp/fetch';

export default createWorkersHandler(graph, {
  host: workerHost,
  mcp: (context) =>
    createFetchHandler(graph, {
      ...context,
      allowedHosts: ['api.example.com'],
    }).fetch,
});
```

`allowedHosts` defaults to loopback names, so list the Worker's public hostname. The factory context carries no permit resolver: a topo with protected trails must also pass `resolvePermit` or `bearerAuth` to `createFetchHandler`. That package owns both protocol eras, authentication and challenges; see [MCP Over HTTP](../../docs/surfaces/mcp-http.md). This adapter's own tests cover the slot with a test double, not with the real handler or a deployed MCP client. Apps without MCP configuration keep their existing HTTP/queue behavior.

### Static assets

Configure the assets binding on the same pure host value:

```ts
import type { WorkersHostConfig } from '@ontrails/cloudflare/workers';

export const workerHost = {
  assets: { binding: 'ASSETS' },
  mcp: { path: '/mcp' },
} satisfies WorkersHostConfig;
```

Pass `host: workerHost` to `createWorkersHandler` and provide the separate `mcp` factory when `host.mcp` is present. Assets alone need no MCP factory. The assets binding name must be nonempty and must match the native binding on env. The host calls `env.ASSETS.fetch(request)` only after HTTP dispatch finds no matching method/path route, including parameterized webhooks. Matched trail responses and errors, including authored 404s, remain terminal. The exact MCP path runs before HTTP and assets. The original request and native binding receiver are preserved; a new env identity uses its own binding. Missing or malformed assets bindings fail with a redacted 500 on a dispatch miss and log the binding name. Without `host.assets`, unmatched requests keep the standard HTTP 404.

Requests that reach assets do not need any HTTP trail bindings. Missing trail bindings still fail HTTP route execution and do not redirect matched requests to assets.

Configure the Cloudflare front router to run the Worker first for every path that must reach Trails. Otherwise assets can intercept the request before this dispatcher runs. The local native-binding test uses Miniflare Worker-first routing and includes static files colliding with HTTP and MCP paths. It exercises a structural MCP test double, not a real protocol client.

The typed-config fixture runs the pinned native `cf build --mode staging` under Node and verifies Build Output v1 at `.cloudflare/output/v1/workers/default/worker.config.json`. It checks the derived `env.ASSETS` binding and `assets.runWorkerFirst` alongside resource bindings and triggers. See the deployment facts section for the consumer-owned configuration; runtime host options take effect when you pass that same host value to `createCloudflareOverlay`.

### Trail runs in Analytics Engine

Add `analytics` to the host value, and the Worker writes one [Analytics Engine](https://developers.cloudflare.com/analytics/analytics-engine/) data point for each trail it runs:

```ts
import type { WorkersHostConfig } from '@ontrails/cloudflare/workers';

export const workerHost = {
  analytics: { binding: 'ANALYTICS' },
} satisfies WorkersHostConfig;
```

This covers every surface the Worker serves, including queues and schedules. A trail that another trail composes gets its own data point. For MCP, pass the `createContext` that your `mcp` factory receives to the MCP handler. The columns keep their positions between releases:

| Column    | Value                                                 |
| --------- | ----------------------------------------------------- |
| `index1`  | Trail ID, cut to Analytics Engine's limit of 96 bytes |
| `blob1`   | Trail ID                                              |
| `blob2`   | `ok`, `err` or `cancelled`                            |
| `blob3`   | Error category, such as `not_found`, or empty         |
| `blob4`   | Surface, such as `http` or `mcp`, or empty            |
| `double1` | Duration in milliseconds                              |

Trail input, output, error messages and the caller's permit are not recorded. Recording works beside a sink from `registerTraceSink`, and works without one. If the binding is missing, the Worker logs that once and keeps serving.

Pass the same host value to `createCloudflareOverlay` and compile. The lock then records the binding, and `fromTrailsLock` declares a dataset for it. Cloudflare creates the dataset when the first data point arrives. [See what ran](../../docs/guides/ship-on-cloudflare.md#see-what-ran) shows how to query it and what the limits are.

### The env bridge

Worker bindings (KV, D1, R2, queues) live on `env`, which arrives per request — they cannot be captured at module init. The bridge closes that gap once, for every subpath in this collection:

1. A subpath authors an ordinary `resource()` definition and registers an `EnvBindingSpec` for it (`registerEnvBinding(definition, { binding, fromEnv })`).
2. `createWorkersHandler` walks the declared resources of the trails the surface actually exposes (honoring `include`/`exclude`/`intent`, and including fork-version resources), and for each env-bound definition resolves `env[binding]` through `fromEnv` into a resource override. Explicitly overridden resource IDs skip env resolution entirely, so an override never requires its binding.
3. The kernel handler is materialized per env identity. The Workers runtime keeps `env` stable within an isolate, so steady-state requests reuse one materialization — but any request carrying a different env object re-resolves every env-bound resource before it executes.

Because resource overrides are checked before core's singleton resource cache, no resource instance can serve a request with a stale env. This guarantee has a dedicated regression test (`src/workers/__tests__/env-bridge.test.ts`).

Missing or mistyped bindings fail the request with a redacted 500 and log full diagnostics to the Worker log, naming the binding and the resource that needed it.

### Remote JWT issuer on a separate Worker

Use the generic JWT verifier for an issuer such as a standalone Better Auth Worker at `https://auth.example.com`, with the resource Worker at `https://api.example.com`. Both can use routes in the same Cloudflare zone. Configure the exact issuer and the token's expected audience separately:

```ts
import { createWorkersHandler } from '@ontrails/cloudflare/workers';
import { resolvePermitFromInput } from '@ontrails/permits';
import { createJwtAdapter } from '@ontrails/permits/jwt';
import { graph } from './app.js';

const adapter = createJwtAdapter({
  issuer: 'https://auth.example.com',
  audience: 'https://api.example.com',
  scopesClaim: 'scope',
});

export default createWorkersHandler(graph, {
  resolvePermit: ({ authorization, bearerToken, requestId }) =>
    resolvePermitFromInput({
      authorization,
      bearerToken,
      graph,
      requestId: requestId ?? crypto.randomUUID(),
      resources: { auth: adapter },
      surface: 'http',
    }),
});
```

Install `@ontrails/permits` at the same exact version as the other Trails packages. The adapter can be created at module scope. Discovery and key retrieval happen inside the request handler. The resource override supplies the configured verifier without requiring configuration files or filesystem access in the Worker.

For a separate issuer reached through its public HTTPS URL, configure the resource Worker's fetch behavior:

```ts
// cloudflare.config.ts
import { fromTrailsLock } from '@ontrails/cloudflare/deploy';
import { defineConfig } from 'cf/config';

export default defineConfig(({ mode }) => ({
  worker: {
    ...fromTrailsLock({ name: 'resource-api', profile: mode }),
    name: mode === undefined ? 'resource-api' : `resource-api-${mode}`,
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-12-03',
    compatibilityFlags: [
      'global_fetch_strictly_public',
      'fetch_redirect_error',
    ],
  },
}));
```

Cloudflare supports Worker-to-Worker fetch through service bindings or `global_fetch_strictly_public`. This verifier uses public HTTPS discovery and JWKS URLs, so enable the flag when the issuer is another Worker, including one in the same zone. It directs global fetch to the public route. Verify the issuer's route is publicly reachable and does not loop back into the resource Worker. [Cloudflare fetch documentation](https://developers.cloudflare.com/workers/runtime-apis/fetch/)

The verifier requests `redirect: 'error'` for discovery and key retrieval so a configured trust endpoint cannot silently redirect verification to another endpoint. Cloudflare enables this fetch mode for compatibility dates on or after December 22, 2026. Earlier dates require `fetch_redirect_error`. Keep the flag when using the earlier date above and use a Wrangler/workerd version that recognizes it. [Cloudflare redirect handling](https://developers.cloudflare.com/workers/runtime-apis/fetch/#parameters)

Discovery starts at the issuer's `/.well-known/openid-configuration` and falls back to OAuth authorization-server metadata on a 404. Metadata must return the exact configured issuer and an HTTPS `jwks_uri`. Both endpoints must respond directly without redirects. For an issuer without discovery, configure a trusted `jwksUrl` alongside `issuer` and `audience`. See [JWT adapter behavior](../../packages/permits/README.md#built-in-jwt-adapter).

#### Repeatable smoke check

From this repository, run:

```sh
bun test adapters/cloudflare/src/__tests__/remote-issuer.test.ts
```

The isolated fixture generates an ephemeral signing key, serves discovery and JWKS through Miniflare's outbound-service interceptor, and executes the resource Worker under workerd. It proves a valid token reaches one KV read, a wrong-audience token returns 401 without another read, and a redirected issuer returns 401 without contacting the redirect target or reading storage. Every outbound request is intercepted, so the check uses no deployed issuer or credentials.

The fixture enables `fetch_redirect_error`, so the pinned workerd rejects the redirect itself. This test covers native Worker verification, discovery, JWKS retrieval, redirect rejection and authorization order. Redirect rejection in production and same-zone public routing require the hosted check below.

For a deployed qualification, use a disposable issuer, resource Worker, KV namespace and short-lived machine token. Enable the flags above, then run the same cases over HTTPS. Record only response status, discovery/JWKS success and the storage-read count. A valid token should produce one protected read. A token signed by the same issuer with the wrong audience should return 401 and perform zero reads. Point a separate disposable issuer URL at a redirect and verify 401, zero reads and no request to its target. Remove the fixture resources after qualification. Keep bearer tokens, private keys and authorization headers out of logs and shell history.

If a valid token returns 401, first check the resource Worker's compatibility date, flags and deployed bundle. A Cloudflare 1042 or failed discovery/JWKS request can indicate Worker-to-Worker routing needs `global_fetch_strictly_public`. Confirm endpoint reachability from the resource Worker, exact issuer equality, the expected audience, and direct HTTPS metadata/key responses before investigating signature or key rotation. Verification deliberately returns a generic authentication error to clients, so use redacted endpoint status diagnostics in the disposable fixture to distinguish routing failure from a rejected credential.

The colocated Better Auth, D1 and MCP recipe is tracked separately in [TRL-1489](https://linear.app/outfitter/issue/TRL-1489). This standalone issuer recipe uses the existing generic verifier.

### Runtime notes

- The core execution path is runtime-portable (TRL-1198): `@ontrails/core` loads `bun:sqlite` and `node:` builtins lazily at first use, so a Worker bundle needs no stub plugin and no `nodejs_compat` flag to serve trails. The integration lane (`src/__tests__/miniflare.test.ts`) bundles the demo Worker with no externals and boots workerd without `nodejs_compat` as the structural regression gate.
- Tooling helpers on the core barrel (the trails-db store, workspace discovery) still require a Bun or Node runtime when actually called; on workerd they throw a clear `InternalError` naming the missing builtin instead of poisoning the module graph.
- Explicit `resources` overrides win over env-bound resolution, which is how tests substitute fakes.

## Portable role bindings

An app that declares portable `kv()`, `blob()` or `queueProducer()` resources connects them in the Worker entry, through the same `resources: (env) => ({ ... })` map:

| Role | Binding function |
| --- | --- |
| `kv()` | `createCloudflareKvBinding(env['NOTES'], { binding: 'NOTES' })` from `@ontrails/cloudflare/kv` |
| `blob()` | `createCloudflareBlobBinding(env['PHOTOS'], { binding: 'PHOTOS', maxBufferedBytes })` from `@ontrails/cloudflare/r2` |
| `queueProducer()` | `createCloudflareQueueBinding(env['SURVEYS'])` from `@ontrails/cloudflare/queues` |

[Cloudflare bindings](../../docs/surfaces/cloudflare.md) owns this subject: a complete example, limits, cursors, errors, and moving from the native resources below. The native resources are the ones recorded in [Lock facts](#lock-facts) and rendered by `fromTrailsLock`. Name the binding of a portable resource in the overlay's `bindings` option to record it there too. Without that, write the native binding in the deployment config yourself.

## `/kv` — the key-value resource

`cloudflareKv(id, { binding })` authors a resource wrapping a KV namespace binding. Trails declare it with `resources: [...]` and read it with `flags.from(ctx)` — the standard accessor pattern.

```ts
import { cloudflareKv } from '@ontrails/cloudflare/kv';
import { trail, Result } from '@ontrails/core';
import { z } from 'zod';

const flags = cloudflareKv('flags', { binding: 'FLAGS' });

const showFlag = trail('flag.show', {
  implementation: async (input, ctx) => {
    const value = await flags.from(ctx).get(input.key);
    return Result.ok({ value });
  },
  input: z.object({ key: z.string() }),
  intent: 'read',
  output: z.object({ value: z.string().nullable() }),
  resources: [flags],
});
```

The client surface is `get`/`put`/`delete`/`list`, with TTL options on `put` (`expirationTtl` in seconds, or an absolute `expiration` Unix timestamp) and prefix/limit/cursor pagination on `list`. A real `KVNamespace` binding satisfies the shape structurally, so the env bridge passes it through unchanged.

You do not declare the binding a second time. The resource names it, `cloudflareOverlay` records it in `trails.lock`, and [`fromTrailsLock`](#typed-cloudflare-deployment-configuration) puts it in the deployment config. The same holds for the D1, R2 and queue resources below.

### Testing with the mock

Every `cloudflareKv` resource carries an in-memory mock factory, so `testAll(app)` runs without configuration or a Cloudflare account:

```ts
import { testAll } from '@ontrails/testing';
import { graph } from '../src/app.js';

testAll(graph);
```

`createMemoryKv()` is also exported directly for hand-rolled tests, with an injectable clock for TTL assertions. Two documented divergences from the real binding: the mock does not enforce KV's 60-second minimum TTL, and when both `expiration` and `expirationTtl` are passed the mock prefers `expirationTtl` where the real binding rejects the combination.

## `/d1` — the store resource

`cloudflareD1(definition, { binding, id })` binds an `@ontrails/store` definition to a Cloudflare D1 database. Trails declare the returned resource and use the store accessors (`get`, `list`, `insert`, `update`, `upsert`, `remove`) through `db.from(ctx)`. `insert()` rejects with an `AlreadyExistsError` when the row exists. `update(id, changes)` sets only the fields you give it, keeps concurrent changes to other fields, and answers `null` when there is no such row.

```ts
import { cloudflareD1 } from '@ontrails/cloudflare/d1';
import { trail, Result } from '@ontrails/core';
import { store } from '@ontrails/store';
import { z } from 'zod';

const definition = store({
  notes: {
    identity: 'id',
    schema: z.object({ id: z.string(), body: z.string() }),
  },
});

const db = cloudflareD1(definition, { binding: 'DB', id: 'notes.store' });

const saveNote = trail('note.save', {
  implementation: async (input, ctx) =>
    Result.ok(await db.from(ctx).notes.upsert(input)),
  input: z.object({ id: z.string(), body: z.string() }),
  intent: 'write',
  output: z.object({ id: z.string(), body: z.string() }),
  resources: [db],
});
```

The first implementation stores one JSON entity per D1 row (`id TEXT PRIMARY KEY`, `entity TEXT NOT NULL`, nullable `version INTEGER`) in adapter-owned tables prefixed by the resource id. It preserves the backend-agnostic store contract, including generated identity fields, `createdAt`/`updatedAt` generation, versioned-table optimistic concurrency (`ConflictError` on stale `version`), fixture/mock seeding, and store-derived `created`/`updated`/`removed` signals.

Capability boundaries are explicit:

- Each field in `indexed`/`indexes` gets a D1 index when it holds a string, number, boolean, enum or literal. A field whose stored value can differ from its parsed value, such as a date or a field with a default, transform or coercion, gets no index.
- A field's transform runs once, on the value a write supplies. Reading a row never runs it again, and an update leaves the fields it does not name as they were saved. Reading does bring dates back, fill in the defaults of fields added later and check the row against the schema. A row saved before its field got a transform keeps its old value until a write supplies that field.
- `references` and `search` stay store metadata for this driver; the D1 adapter does not create foreign keys or FTS tables yet.
- `list(filters)` narrows the rows in D1 by the indexed fields it can compare exactly: strings, booleans and whole numbers. It applies the complete filter in the adapter, then `offset`/`limit`. A filter on any other field still reads every row.
- `connectD1(definition, database, options)` connects synchronously and performs no DDL or automatic seeding by default. Apply reviewed migrations before accessor use. `renderD1SchemaSql(definition, { tablePrefix })` renders deterministic create-only physical SQL; Wrangler owns application/history. Reuse the authored prefix (`options.tablePrefix ?? resource.id` for resources, `store` by default for direct connections).
- A D1 failure that Cloudflare [says to retry](https://developers.cloudflare.com/d1/best-practices/retry-queries/), such as a lost connection, rejects with a `NetworkError` that has the original error as its `cause`. It counts as retryable, so a queue delivers the message again. The store never repeats a write itself: D1 may have saved it before the failure, so make a repeated write safe. Every other D1 error, such as a missing table, is not retryable.
- Only explicit `autoCreate: true` enables lazy development/test bootstrap. Runtime `seed` requires that opt-in and stable identities, and remains insert-only. Configured runtime seed without opt-in throws `ValidationError`; table fixtures and `mockSeed` remain unchanged.

See [D1 schema migrations](../../docs/migration/d1-schema.md) for the default/seed compatibility change, initial and later migrations, existing lazy-database adoption, prefix rules and upgrade steps. `IF NOT EXISTS` does not verify an existing schema or migrate JSON entity data.

Every `cloudflareD1` resource carries an in-memory mock factory seeded from table fixtures or `mockSeed`, so `testAll(app)` remains configuration-free. Miniflare can provide a real D1 binding for local integration tests without a Cloudflare account.

## `/r2` — blob/object resource

`cloudflareR2(id, { binding })` authors a resource wrapping a Cloudflare R2 bucket binding. Trails declare it with `resources: [...]` and use `bucket.from(ctx)` to call the Worker binding's object operations (`put`, `get`, `head`, `delete`, and `list`).

```ts
import { NotFoundError, Result, blobRefSchema, trail } from '@ontrails/core';
import { cloudflareR2, r2ObjectToBlobRef } from '@ontrails/cloudflare/r2';
import { z } from 'zod';

const assets = cloudflareR2('assets', { binding: 'ASSETS' });

const readAsset = trail('asset.read', {
  implementation: async (input, ctx) => {
    const object = await assets.from(ctx).get(input.key);
    if (object === null || !('body' in object)) {
      return Result.err(new NotFoundError(`Asset "${input.key}" not found`));
    }
    return Result.ok(r2ObjectToBlobRef(object));
  },
  input: z.object({ key: z.string() }),
  intent: 'read',
  output: blobRefSchema,
  resources: [assets],
});
```

The resource surface follows the R2 Worker binding structurally. A real R2 bucket binding passes through unchanged, including Cloudflare's conditional operation behavior where `get()` can return metadata without a body and `put()` can return `null` when a precondition fails. `r2ObjectToBlobRef(object)` is the small bridge from a fetched R2 object body to core's `BlobRef` binary-output contract; the HTTP and MCP surfaces already know how to render `blobRefSchema`.

Capability boundaries are explicit:

- The adapter does not expose public bucket URLs, signed URLs, S3 clients, multipart upload helpers, or object-event subscriptions.
- The in-memory mock implements object bytes, metadata, `put`, `get`, `head`, `delete`, and lexicographic `list` pagination with prefix/cursor/delimiter grouping. It accepts SSE-C option shapes for binding compatibility but does not encrypt objects, validate keys, or emit `ssecKeyMd5`; it also does not model R2 preconditions, range reads, checksums, storage-tier billing behavior, or multipart uploads.
- For raw HTTP upload/download routes, keep authorization in your own trails or surface layer; the R2 resource only materializes the bucket binding.

Every `cloudflareR2` resource carries an in-memory mock (`createMemoryR2`) so object trails work in `testAll(app)` and focused unit tests without a Cloudflare account.

## `/queues` — Queue producer and consumer support

`cloudflareQueue(id, { binding })` authors a resource wrapping a Cloudflare Queue producer binding. Trails declare it with `resources: [...]` and send messages with `jobs.from(ctx).send(...)` or `sendBatch(...)`.

```ts
import { cloudflareQueue } from '@ontrails/cloudflare/queues';
import { Result, queue, trail } from '@ontrails/core';
import { z } from 'zod';

const jobs = cloudflareQueue<{ id: string }>('jobs', { binding: 'JOBS' });

const enqueueJob = trail('job.enqueue', {
  implementation: async (input, ctx) => {
    await jobs.from(ctx).send({ id: input.id });
    return Result.ok({ queued: true });
  },
  input: z.object({ id: z.string() }),
  output: z.object({ queued: z.boolean() }),
  resources: [jobs],
});
```

Queue consumers are authored with the core `queue()` activation source and materialized by `createWorkersHandler`:

```ts
const consumeJob = trail('job.consume', {
  implementation: async (input) => Result.ok({ processed: input.id }),
  input: z.object({ id: z.string() }),
  on: [
    queue('queue.jobs', {
      queue: 'jobs',
      parse: z.object({ id: z.string() }),
    }),
  ],
  output: z.object({ processed: z.string() }),
});
```

The overlay records the producer binding and the consumed queue in `trails.lock`, so `fromTrailsLock` binds and subscribes both. Batch size, retries and a dead-letter queue are Cloudflare settings that no trail declares. Add them to the trigger in `cloudflare.config.ts`:

```ts
import { fromTrailsLock } from '@ontrails/cloudflare/deploy';
import { defineConfig } from 'cf/config';

export default defineConfig(({ mode }) => {
  const facts = fromTrailsLock({ name: 'my-worker', profile: mode });
  return {
    worker: {
      ...facts,
      name: mode === undefined ? 'my-worker' : `my-worker-${mode}`,
      entrypoint: './src/worker.ts',
      compatibilityDate: '2026-12-04',
      triggers: facts.triggers.map((trigger) =>
        trigger.type === 'queue' && trigger.name === 'jobs'
          ? { ...trigger, deadLetterQueue: 'jobs-dlq', maxRetries: 3 }
          : trigger
      ),
    },
  };
});
```

The consumer materializer acknowledges each message after all matching Trails queue consumers succeed, skip by `where`, or return `CancelledError`. It also traces and acknowledges non-retryable Trails errors, including validation failures, so permanently invalid messages do not churn through the queue. Retryable Trails errors, and returned errors that are not a `TrailsError`, call `message.retry(...)`; Cloudflare's retry and dead-letter configuration decides when a retried message moves to a DLQ. Store and binding methods throw their errors, and a thrown error reaches the caller as an `InternalError`. When the thrown error is a retryable Trails error, the message is retried too. `RateLimitError.retryAfter` is passed through as `delaySeconds`.

When no eligible trail consumes the delivered queue, for example because the wrangler consumer names `jobs-staging` and the source declares `jobs`, or because the trail is internal and not listed in `include`, the handler writes a `console.warn` and calls `batch.retryAll()`, so the messages follow the same retry and dead-letter configuration.

Every `cloudflareQueue` resource carries an in-memory mock (`createMemoryQueue`) so producer trails work in `testAll(app)` and unit tests can inspect sent messages. The local Worker-env regression test exercises a queue-activated trail using KV through the env bridge, and the Miniflare lane covers native queue delivery and redelivery.

## `/secrets` — the Secrets Store resource

`cloudflareSecretsStoreSecret(id, { binding, secretName })` reads one secret from [Cloudflare Secrets Store](https://developers.cloudflare.com/secrets-store/), where a secret belongs to the account and several Workers can share it. `secretName` is the name in the store, and defaults to the binding name.

```ts
import { cloudflareSecretsStoreSecret } from '@ontrails/cloudflare/secrets';
import { trail, Result } from '@ontrails/core';
import { z } from 'zod';

const signingKey = cloudflareSecretsStoreSecret('signing.key', {
  binding: 'SIGNING_KEY',
});

const checkKey = trail('key.check', {
  implementation: async (_input, ctx) => {
    const key = await signingKey.from(ctx).get();
    return Result.ok({ longEnough: key.length >= 32 });
  },
  input: z.object({}),
  intent: 'read',
  output: z.object({ longEnough: z.boolean() }),
  resources: [signingKey],
});
```

`get()` asks the store on every call, so a rotated secret applies without a new deploy. It rejects when the store has no secret with that name. In tests, `testAll(app)` uses a mock that answers `mock-secret`. For another value, pass `createMemorySecretsStoreSecret('test-key')` as a resource override.

The store's ID belongs to your account, so `trails.lock` records the secret's name and not the store. Pass the ID in `cloudflare.config.ts`, as `fromTrailsLock({ name: 'my-worker', profile: mode, secretsStoreId })`. Without it the build stops and names the resource.

An ordinary Worker secret is a string on `env`, not a binding. Declare those in a resource's config schema instead, as in [Lock facts](#lock-facts).

## `/rate-limit` — the Rate Limiting resource and layer

`cloudflareRateLimit(id, { binding, limit, period })` declares a limit over the [Workers Rate Limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/). `rateLimitLayer(limiter)` checks it before the trail runs. A trail needs both: the limiter in `resources`, and the layer in `layers`. If the trail has forks in `versions`, add the limiter to the `resources` of each one, because they run with the same layers. A version without it fails every call.

```ts
import {
  cloudflareRateLimit,
  rateLimitLayer,
} from '@ontrails/cloudflare/rate-limit';
import { trail, Result } from '@ontrails/core';
import { z } from 'zod';

const searches = cloudflareRateLimit('search.limit', {
  binding: 'SEARCH_LIMIT',
  limit: 20,
  period: 60,
});

const search = trail('gear.search', {
  implementation: ({ term }) => Result.ok({ term }),
  input: z.object({ term: z.string() }),
  intent: 'read',
  layers: [rateLimitLayer(searches)],
  output: z.object({ term: z.string() }),
  resources: [searches],
});
```

A caller over the limit gets a `RateLimitError`, which HTTP reports as status 429. If Cloudflare cannot check the limit, the call fails with a `NetworkError`, which a queue retries. `period` is 10 or 60 seconds, the two Cloudflare supports.

**Limits are approximate.** Each Cloudflare location counts separately, and its count can lag, so a caller can go over the limit. Use this to protect an app from overload. For a strict limit, Cloudflare recommends a Durable Object.

Each caller has a separate count for each trail, taken from the permit. Trails checks permits first, so a call refused for its scopes is not counted. A dry run is counted. Callers without a permit share one count, so one of them can use up the limit for the others on a public trail. To count something else, pass `key`, as in `rateLimitLayer(searches, { key: ({ input }) => JSON.stringify(input) })`.

`trails.lock` records the limit, and `fromTrailsLock` renders the binding. It derives the rate limit's namespace from `name`, the profile and the resource ID, because Cloudflare counts bindings with the same namespace together across your account. `trails deploy check` reports a build whose limit differs from the lock.

In tests, `testAll(app)` uses a mock that never refuses. To test a refusal, pass `createMemoryRateLimiter(1)` as a resource override. It allows one call for each key.

## `/email` — the email sending resource

`cloudflareEmail(id, { binding })` sends email through [Cloudflare Email Service](https://developers.cloudflare.com/email-service/). Receiving email is not covered.

```ts
import { cloudflareEmail } from '@ontrails/cloudflare/email';
import { trail, Result } from '@ontrails/core';
import { z } from 'zod';

const mail = cloudflareEmail('mail', {
  allowedSenderAddresses: ['trips@example.com'],
  binding: 'EMAIL',
});

const confirm = trail('trip.confirm', {
  implementation: async ({ to }, ctx) => {
    const sent = await mail.from(ctx).send({
      from: 'trips@example.com',
      subject: 'Trip booked',
      text: 'See you at the trailhead.',
      to,
    });
    return sent.isErr() ? sent : Result.ok(sent.value);
  },
  input: z.object({ to: z.email() }),
  intent: 'write',
  output: z.object({ messageId: z.string() }),
  permit: { scopes: ['trips:write'] },
  resources: [mail],
});
```

**Set up the domain first.** The sender's domain has to be added to Email Sending in your Cloudflare account. A deploy does not check this, so a missing setup shows up as an error on the first send.

**Your plan limits who you can write to.** As of December 2026, Email Sending is in beta. The Workers Free plan sends only to destination addresses you have verified. The Workers Paid plan sends to anyone, and [charges for messages](https://developers.cloudflare.com/email-service/platform/pricing/) past a monthly allowance. A message has [limits](https://developers.cloudflare.com/email-service/platform/limits/) of its own on recipients, attachments and size.

`allowedSenderAddresses` and `allowedDestinationAddresses` make Cloudflare refuse any other address. `trails.lock` records both lists, `fromTrailsLock` renders them on the binding, and `trails deploy check` reports a build that changed them. Without them, a trail that takes its recipient from input can write to anyone your plan allows, so give such a trail a permit.

`send` returns a `Result`, and Cloudflare's own code is in the error's message and `context`:

| What went wrong | Error |
| --- | --- |
| The message is malformed or too large | `ValidationError` |
| The binding refuses the sender or the recipient, or your plan or a suppression list refuses the recipient | `PermissionError` |
| You reached a rate or daily limit | `RateLimitError` |
| Cloudflare had a temporary problem | `NetworkError` |
| Anything else, such as a sender's domain that is not set up | `InternalError` |

A queue retries the third and fourth. An accepted message can still bounce later, and `send` does not report that. It has no idempotency key, so a trail that repeats after a successful send sends the message again.

A dry run sends nothing. In tests, `testAll(app)` uses an in-memory sender. To check what a trail sent, pass `createMemoryEmailSender()` as a resource override and read its `sent` list.

## Local integration testing

Integration runs are local-first via [miniflare](https://miniflare.dev) (workerd in-process): the test lane bundles a demo Worker with `Bun.build`, boots it with real KV and D1 bindings, and exercises HTTP, webhook, KV, D1 store, and Cron Trigger paths. The portable KV, Blob, and Queue bindings run their shared contract cases against native Miniflare bindings in each subpath's `binding.miniflare.test.ts`, and `src/__tests__/role-bindings-worker.test.ts` runs a Worker with native KV, R2, and queue delivery. The native `cloudflareQueue` and `cloudflareR2` resources also have focused structural tests under `src/queues/__tests__/queues.test.ts` and `src/r2/__tests__/r2.test.ts`. Real-account deploys are manual and never CI-required.

## Lock facts

`cloudflareOverlay` derives `overlays["deploy.cloudflare"]` through the ordinary `trailsOverlays` registration. Each binding records its resource ID, binding name, role (`kv`, `blob`, `queue`, or `store`), and target-locked status. A Secrets Store resource has no role and records the name of its secret. A rate limit has no role and records its limit. An email binding has no role and records its allowed addresses. The overlay also records queue consumers, required secret environment names derived from resource config schemas, normalized cron sources with their UTC-only constraint, and the host's MCP, asset and analytics settings when supplied through `createCloudflareOverlay(host)`. Secret names come from declared schema metadata. When a schema cannot be read, `trails compile` fails and asks you to name that resource's secrets: `createCloudflareOverlay(host, { secrets: { auth: ['AUTH_SECRET'] } })`. Secret values never enter these facts.

The provider-neutral half of these facts, such as resources by role and declared schedules, lives in `overlays.deploy`. Export `deployOverlay` or `createDeployOverlay(host)` from [`@ontrails/deploy`](../../packages/deploy/README.md) beside this overlay to record it.

A portable resource such as `kv('sessions')` does not name a Cloudflare binding. Name the one your Worker reads, and the overlay records it like a native one:

```ts
import { createCloudflareOverlay } from '@ontrails/cloudflare';

export const trailsOverlays = [
  createCloudflareOverlay({}, { bindings: { sessions: 'SESSIONS' } }),
];
```

The Worker still connects the client itself, as shown in [Portable role bindings](#portable-role-bindings).

An app opts in by exporting the overlay list next to its topo, then compiling:

```ts
// src/app.ts
import { cloudflareOverlay } from '@ontrails/cloudflare';

export const app = topo('my-worker', { flags, readFlag });
export const trailsOverlays = [cloudflareOverlay];
```

`trails compile` validates the derived facts against the schema and embeds them as `overlays["deploy.cloudflare"]`; `trails wayfind --overlay deploy.cloudflare` reads them back. Toolchains that predate an overlay's namespace preserve it byte-for-byte — adding a new fact family never edits the lock schema or graph type.

## Check a Worker before you deploy

Export `createDeployOverlay` from `@ontrails/deploy` beside this overlay, give both the same host value, and run `trails deploy check --provider cloudflare`. Before a build it reports what Workers cannot run: a `process` host, a schedule outside UTC or with a day of the week, a portable resource with no binding, one binding name used twice, or a resource only another provider can run. It also lists the resources that use a Cloudflare-only API.

After `cf build --mode staging`, add `--profile staging`. The check then reads [Build Output](https://developers.cloudflare.com/cf/projects/build-output/) v1 and names each binding, cron, queue consumer or secret that the built Worker lost, and any binding whose type changed. It also fails when static assets could answer the MCP path before the Worker does, because a built file has that path or a not-found setting applies to it. IDs are not compared, because Cloudflare may create the resource on deploy. Another output version, an unknown shape or a preview build fails the check. A binding you registered yourself for something Trails has no role for, such as Workers AI, is checked by name only. The adapter accepts `cf` 1.x and is tested with 1.4.0.

The check covers the default Worker in the output. It does not check Durable Object exports, because the lock records none.

## Deploy a Worker

```sh
trails deploy --provider cloudflare --profile staging \
  --permit '{"actors":[],"id":"local-dev","scopes":["deploy:write"]}'
```

This runs the check, then `cf build --mode staging`, then the check on that build, then `cf deploy --prebuilt --mode staging`. A profile is a `cf` mode. `cf`'s own `--profile` flag chooses a sign-in and is unrelated.

Install `cf` in the app with `bun add --dev cf@^1.0.0` and sign in once with `bunx cf auth login`. In CI, give `cf` its credentials through the environment. Trails passes no other `cf` flags. If you need one, run `cf build`, `trails deploy check` and `cf deploy --prebuilt` yourself. See the [deploy guide](../../packages/deploy/README.md#deploy-an-app) for each step.

## `/schedules` — Cron Triggers for core `schedule()` sources

`createWorkersHandler` materializes every eligible `schedule()` activation source on the Worker's `scheduled()` entrypoint. The overlay records each cron in `trails.lock` and `fromTrailsLock` turns it into a Cron Trigger, so you do not declare it a second time. The handler normalizes whitespace on both sides before matching, runs every matching trail through the shared pipeline with activation provenance, and resolves env-bound resources through the same bridge the `fetch` and `queue` entrypoints use.

```ts
import { schedule, trail, topo, Result } from '@ontrails/core';
import { z } from 'zod';

const heartbeat = schedule('schedule.heartbeat', { cron: '*/5 * * * *' });

const recordHeartbeat = trail('heartbeat.record', {
  implementation: async (_input, ctx) => {
    await flags.from(ctx).put('heartbeat', new Date().toISOString());
    return Result.ok({ beat: true });
  },
  input: z.object({}),
  on: [heartbeat],
  output: z.object({ beat: z.boolean() }),
  resources: [flags],
});
```

Cloudflare realizes crons in UTC only. A `schedule()` that declares a `timezone` other than `UTC` or `Etc/UTC` fails at materialization with a `ValidationError` whose context carries `code: 'cloudflare_cron_utc_only'`, the source id, the trail id and the offending timezone; the invocation is logged and rethrown rather than running on the wrong clock. An unmatched cron is a no-op. A trail with `visibility: 'internal'` still runs on its schedule, as a queue consumer still receives its messages. Use `exclude` to keep one from running on this Worker. Trail failures rethrow as one `InternalError` so the invocation reports failure, and `controller.noRetry()` is called when every failure is non-retryable. A retryable Trails error that a store or binding method throws counts as retryable.

Workers schedules must use a plain `*` in the fifth (day-of-week) field. [Cloudflare numbers weekdays](https://developers.cloudflare.com/workers/configuration/cron-triggers/) from 1=Sunday to 7=Saturday; core `schedule()` uses 0/7=Sunday and 1=Monday. Numeric weekdays, lists, ranges, and steps (including `*/2`) are refused at materialization with a `ValidationError` carrying `code: 'cloudflare_cron_weekday_unsupported'`, `cron`, `dayOfWeek`, `sourceId`, and `trailId`. For example, `0 3 * * 1` is rejected rather than firing on Sunday instead of Monday. Core does not accept named weekdays, so `MON` is not a workaround. Other fields retain their supported numeric syntax; `0 3 * * *` runs daily at 03:00 UTC.

`createScheduledHandler(graph, options)` from `@ontrails/cloudflare/schedules` builds the same handler for a hand-assembled Worker export.

## Typed Cloudflare deployment configuration

The `@ontrails/cloudflare/deploy` helper reads the compiled `trails.lock` in Cloudflare's Node configuration runtime. It accepts lock schema v5 and returns native `cf/config` values for the bindings and triggers recorded in `deploy.cloudflare`. An unsupported lock version fails validation before rendering. `cf` loads the config in Node, so this entry also ships as JavaScript. `cf build` needs Wrangler or the Cloudflare Vite plugin installed beside it. The helper has been qualified with `cf` 1.4.0 and Wrangler 4.171.0. See Cloudflare's [programmatic configuration](https://developers.cloudflare.com/cf/projects/cloudflare-config/) and [build settings](https://developers.cloudflare.com/cf/wrangler/reference/#build-settings).

```ts
import { defineConfig } from 'cf/config';
import { fromTrailsLock } from '@ontrails/cloudflare/deploy';

export default defineConfig(({ mode }) => ({
  worker: {
    ...fromTrailsLock({ name: 'my-worker', profile: mode }),
    name: mode === undefined ? 'my-worker' : `my-worker-${mode}`,
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-12-04',
  },
}));
```

The developer owns this file and can supply account settings, Worker settings, and additional bindings or exports. The helper reads the lock synchronously and leaves both source and configuration files untouched. Set `path` to a string or URL when the lock is elsewhere. Compile the app after changing its declarations, then run `cf build --mode staging` under a supported Node LTS release to inspect the resulting `.cloudflare/output/v1/` artifact.

R2 buckets, D1 databases, and producer-only queues receive deterministic names derived from `name`, the profile and the resource ID. Cloudflare finds them by that name, so always pass the app's `name`: without it, two apps in one account that share a profile and a resource ID also share the bucket, database or queue. Changing `name` after a deploy starts with new, empty ones, and so does adding it to an app that deployed without it. Current typed KV bindings carry no resource-name field, so Cloudflare selects provisioned identity using the consumer's Worker and binding names. Queue activation sources already name a physical queue. Their trigger names are preserved, and a producer resource whose ID matches that queue uses that same physical name. Keep the authored queue names appropriate for the selected environment. The existing queue host matches those names literally.

An Analytics Engine dataset is named the same way, with `trails_` in front and underscores for hyphens, so a query can use the name without quotes. A deployment without a profile gets a different dataset from one with the profile `default`, because they are separate Workers.

Assets settings carry the authored binding and route the exact MCP pathname through the Worker first. Supply the asset directory through the build engine, such as `assetsDirectory` in `wrangler.config.ts`. Non-UTC schedules fail with the source ID and timezone. Custom bindings with no recognized deployment role fail with a resource diagnostic so the developer can author their native Cloudflare configuration.

This helper covers current KV, R2, D1, Queue, secret, Secrets Store, rate limit, email, schedule, MCP, asset and analytics facts. Durable Object exports arrive with their own resource and fact contract. Developers can author those exports directly in their config in the meantime.

D1 resources sharing one binding use one physical database, matching the runtime’s table-prefix separation. Its stable name derives from `name`, the profile and the binding name, so adding or removing a logical store does not rename the database. Other resource types keep their resource-ID naming. Cron rendering shares the runtime’s UTC (including `Etc/UTC`) and wildcard-weekday constraints; unsupported schedules fail before build. Archived version declarations do not contribute bindings or required secrets.

### Stay on Wrangler for now

`@ontrails/cloudflare/wrangler` is temporary. Cloudflare is replacing Wrangler with `cf`, which is in beta and runs under Node. This entry is for an app that cannot use `cf` yet, and it goes away once `cf` leaves beta or runs under Bun. Use `fromTrailsLock` in any app that can.

`wranglerFromTrailsLock` reads the same lock and returns the same facts as Wrangler settings. Write them to a file next to the settings that are yours:

```ts
// scripts/wrangler-config.ts
import { wranglerFromTrailsLock } from '@ontrails/cloudflare/wrangler';

const name = 'my-worker';
const config = {
  name,
  main: './src/worker.ts',
  compatibility_date: '2026-12-04',
  ...wranglerFromTrailsLock({ name }),
};

await Bun.write('wrangler.jsonc', `${JSON.stringify(config, null, 2)}\n`);
```

Compile, run the script, and check the result before you deploy it:

```sh
bun run scripts/wrangler-config.ts
bunx wrangler deploy --dry-run
```

- The options are the same as for `fromTrailsLock`, plus `assetsDirectory`, which an app with static files has to pass. A `profile` changes the resource names, so give each profile its own Worker `name` and file.
- D1 databases, R2 buckets and queues get the names `fromTrailsLock` gives them, so they keep their data when you move to `cf`. A KV namespace has no name in either config. `cf` looks for it by the Worker's name and the binding's, so keep both the same. The move has not been tested on a real account.
- The settings hold no resource IDs. When it deploys, Wrangler [finds or creates](https://developers.cloudflare.com/workers/wrangler/configuration/#automatic-provisioning) each database, bucket, namespace and queue that a binding uses. Create a queue that the app only consumes yourself.
- Running the script again replaces the file, with any IDs Wrangler wrote into it. Your Worker stays connected to its resources without them.
- `trails deploy` and its check do not cover a Wrangler deploy. Compile before you run the script, or the config describes the app as it was.

### Namespace migration

Recompile apps using `cloudflareOverlay` to refresh the saved namespace to `deploy.cloudflare`. For one minor release, `trails wayfind --overlay cloudflare` resolves the new namespace and logs a deprecation message. Use `trails wayfind --overlay deploy.cloudflare` in new commands.
