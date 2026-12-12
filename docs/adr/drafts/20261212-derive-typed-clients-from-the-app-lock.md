---
slug: derive-typed-clients-from-the-app-lock
title: Derive Typed Clients from the App Lock
status: draft
created: 2026-12-12
updated: 2026-12-12
owners: ['[galligan](https://github.com/galligan)']
depends_on: [26, 35, 54, merge-friendly-lock-v6, rpc-surface-hosted-on-websocket]
---

# ADR: Derive Typed Clients from the App Lock

## Context

Trails can already turn one trail contract into local CLI, HTTP, and RPC surfaces. Remote TypeScript callers write their own methods, parallel TypeScript types, HTTP request builders, and error and credential handling. Those copies can drift with every schema edit.

The committed `trails.lock` is the right input. It records trail IDs, input and output schemas, intent, permit requirements, allowed surfaces, typed layer schemas, CLI routes, and graph integrity evidence. Junction's v5 lock records the `delivery.list` input and its `pagination` layer. Every entry has an empty `surfaces` array. That field cannot establish availability.[^junction-lock]

Two surface details are not yet first-class decoded-lock APIs. HTTP derives the method from intent and the path from the trail ID in a private helper. RPC renders the trail ID as the JSON-RPC method and independently flattens typed layer inputs into `params`.[^http-build][^rpc-methods] A client generator must reuse those rules through their owners. Copying them into generated files would turn the client into another source of surface drift.

The proposed v6 lock removes the stored graph aggregate. A client needs to detect a change anywhere in the app and still tell a caller which public trail changed. Topography owns both the normalized facts and the integrity evidence for this decision.[^lock-v6]

## Decision

### Read a normalized v6 app lock

The design targets the v6 read view. The generator asks Topography to decode one app lock and verify the header and every unit before selecting callable trails. `headerHash` covers the app scope and format version. A unit's hash covers its canonical facts with its own hash omitted.

Use Topography's public helper for the aggregate. It binds the header hash to sorted `(unit type, unit key, unit hash)` tuples for every entry, overlay namespace, activation source and trailhead. Equal-content units keep their distinct keys. Unknown overlay facts participate in integrity checks and stay opaque to generation. Tombstones participate in integrity checks and never become methods.

The client reads visibility and surface eligibility from lossless owner facts in the normalized view. It rejects missing or ambiguous evidence, corrupt units and unsupported versions before emitting a file. The v6 format remains a proposal. The compatibility path below supports the app locks that Topography can read today.

### Derive the client from the app lock

`@ontrails/client` ships a build-time generator and a small browser-safe runtime. `trails client generate` reads one committed app lock and writes one consumer-owned TypeScript module. The generated file contains JSON-plain contract data and types. It contains no copied request builder, credential, URL, retry policy, trail implementation, examples, or permit declaration.

V1 does not derive types directly from an imported JSON lock. JSON Schema conversion needs an explicit supported subset, diagnostics at a stable build boundary, deterministic output, and a place to record source hashes. Code generation provides those properties now. A later type-level convenience may wrap the same generated contract, but it cannot become a second schema interpreter.

```sh
trails client generate \
  --lock ./trails.lock \
  --out ./src/generated/junction-client.ts \
  --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'
```

Generation is deterministic. The output records the source lock version, app scope, derived aggregate and a verified hash for each callable trail ID. The generated contract contains each eligible trail's current input and output schemas, description, intent, surface eligibility, and CLI-enabled route. The generated file lives in the consumer repository and may be committed there.

The generator fails instead of weakening a contract. Unsupported JSON Schema produces a diagnostic with the trail ID and schema path. It emits `unknown` only for a genuinely unconstrained schema. It never emits `any`, silently drops a required field, guesses visibility, or generates a callable trail whose request placement cannot be represented faithfully.

### One typed call preserves trail identity

The generated contract drives one call API keyed by the original trail ID. It does not invent a second nested method vocabulary.

```ts
import { createClient, fetchTransport } from '@ontrails/client';
import { contract } from './generated/junction-client.js';

const client = createClient({
  contract,
  transport: fetchTransport({
    baseUrl: 'https://junction.example.com/api',
    credential: () => tokenStore.readBearerToken(),
  }),
});

const result = await client.call('delivery.list', {
  limit: 5,
  status: 'failed',
});

if (result.isErr()) {
  console.error(result.error.category, result.error.message);
} else {
  console.log(result.value.items);
}
```

For each generated trail ID, `call()` infers the flattened request input and output from the lock. It returns `Result<Output, TrailsError>` and never rejects for remote, protocol, compatibility, cancellation, or network failure. Generated TypeScript prevents an absent trail ID statically. A dynamic contract lookup returns `ValidationError`.

Typed layer fields join the same input object using the surface packages' shared field-rendering policy. A pagination layer therefore makes `limit` and `offset` available without changing the authored trail input or asking a remote CLI to copy layer declarations. V1 makes one request and returns one page. It does not auto-iterate, prefetch, or infer a cursor policy from fields named `items`, `offset`, or `hasMore`.

Callers pass cancellation separately from trail input.

```ts
await client.call(
  'delivery.list',
  { limit: 5 },
  { signal: abortController.signal }
);
```

Cancellation aborts fetch or sends `trails.cancel` for an in-flight RPC request where supported. Neither path retries automatically. A caller may make another call after inspecting a retryable error. Write retries still require the separately governed idempotency contract.

### Transports own wire behavior

`createClient` accepts a transport. Both transports use the same generated contract.

```ts
export interface ClientTransport {
  readonly surface: 'http' | 'jsonRpc';
  call(request: ClientTransportRequest): Promise<Result<unknown, TrailsError>>;
}

const fetchClient = createClient({
  contract,
  transport: fetchTransport({ baseUrl: 'https://junction.example.com/api' }),
});

const rpcClient = createClient({
  contract,
  transport: webSocketTransport({ url: 'wss://junction.example.com/rpc' }),
});
```

The HTTP owner exports pure decoded-lock derivation for method, canonical path, and input source. This promotes the existing private path helper rather than copying `trail.id.replaceAll('.', '/')` into the client. RPC needs no parallel binding API. It rejects reserved methods through `isReservedRpcMethod` and uses the trail ID as the method. The HTTP surface, RPC surface and client generator share `renderLayerInputField`, which applies core’s `renderLayerFieldName` collision policy to JSON field names. CLI flags use the same policy with kebab-case names.

The caller supplies location. `baseUrl`, HTTP `basePath`, WebSocket URL, and deployment-specific host selection are not trail facts and do not enter generated code. The surface owner must be able to derive a faithful canonical binding from normalized entry fields. The generator records only eligible bindings. An unrepresentable binding fails generation. Choosing an excluded surface fails locally before sending. For example, the generator refuses HTTP query arrays when the wire cannot represent an empty list, and blob responses whose wire format is ambiguous.

This version targets the canonical surface. A host that hides principal-owned fields behind a named boundary needs a separate, verified external schema before it can use a generated client. The callable set excludes activation-only trails, internal trails, drafts, and trails that do not allow the selected surface (`http` or `jsonRpc`). The normalized view must preserve this evidence when v6 retires the stored library table. `surfaces: []` alone never excludes a trail.

HTTP and WebSocket transports normalize their wire envelopes into `Result<Output, TrailsError>`. The client looks up fixed public names in core's `errorClasses` registry and constructs the matching class with public-safe data. A remote `PermissionError` therefore produces a local `PermissionError` carrying the public message. Its redacted `context.remote` preserves the wire name, code, and whether retryability came from the wire or the category default. An unknown name falls back to the core class for its validated category. The decoder never invents private stack, cause, attempts, detour, or rate-limit timing.

`RetryExhaustedError` is the exception to name-based construction because its constructor requires a wrapped error and attempt metadata that public responses do not carry. The client uses core's non-retryable `InternalError` and preserves the wire category, name and code in `context.remote`. The local category loses precision for this case so a wrapped timeout can never become retryable again.

RPC supplies `data.category`, `data.name`, and `data.retryable` directly. The current HTTP envelope supplies category, class name in `code`, and message. The HTTP transport derives the category's default retryability from the core-owned taxonomy and marks its provenance as `category-default`. HTTP may add `name` and `retryable` without changing the client API. When present, provenance is `wire`.[^http-fetch][^rpc-errors]

Protocol failures, malformed responses, network failures, cancellation, and compatibility failures map to the matching core taxonomy classes. A manifest mismatch returns core's `ConflictError` with `context.reason` set to `contract_mismatch` and the comparison report in `context.contractMismatch`. A protocol error is not mislabeled as a trail failure. Unknown server error categories return `ValidationError` rather than widening the taxonomy silently.

### Credentials configure transports and permits stay on the server

The source lock may describe permit requirements, but the public client artifact does not copy them or imply client-granted authority. A permit is a server decision. Passing a token does not let a client construct or claim a permit.

The fetch transport obtains a credential at call time and places a bearer token in `Authorization`. It never puts credentials in a query string or trail input. Server-side `resolvePermit` verifies the candidate and enforces the trail's permit requirement.

The current Bun WebSocket host also resolves `Authorization` before upgrade. Node and Bun clients that can set upgrade headers may use that path. Browser `WebSocket` cannot set an arbitrary `Authorization` header, so authenticated browser WebSocket calls are excluded from the v1 browser subset until RPC/Auth ships a same-origin cookie or admission-ticket path. The client does not fall back to a credential query parameter. Anonymous browser WebSocket calls to public trails remain representable.[^rpc-auth]

The browser-safe runtime uses platform `fetch`, `WebSocket`, `AbortSignal`, and JSON. It excludes the generator, filesystem access, Bun server APIs, Node-only WebSocket header configuration, and generated lock-reading code. [TRL-1165] must prove this boundary by bundling and running a generated client for a browser target.

### Compatibility is explicit evidence

The runtime exports one pure comparison function. A server or deployment can publish a manifest independently of HTTP or RPC protocol envelopes.

```ts
import { compareContract } from '@ontrails/client';
import { contract } from './generated/junction-client.js';

const compatibility = compareContract(contract.manifest, serverManifest);

// {
//   status: 'mismatch',
//   changed: ['delivery.list'],
//   missing: [],
//   unexpected: ['delivery.archive']
// }
```

The manifest records app scope, lock version, the derived aggregate in `topoGraphHash` and a map of callable IDs to their verified entry hashes. Only the generated manifest needs an aggregate field with v6. Compare scope, version, aggregate and entries. A changed overlay can invalidate the aggregate with empty lists of changed, missing and unexpected methods. A renamed ID appears once as missing and once as unexpected.

Compatibility checking does not require a universal endpoint or RPC method. The caller may pass a fetched, embedded, deployment-provided, or test manifest.

`createClient` accepts an optional explicit `serverManifest`. When present, it compares at construction and blocks calls with `contract_mismatch` without sending on mismatch. When absent, calls proceed without a compatibility claim. The client never fetches a manifest implicitly.

Hash equality proves agreement with the server's published manifest. It does not prove that the server manifest is fresh against current source or implementation. The server or deployment must establish that separate provenance under ADR-0054.

### Support current v5 files through Topography

For v5, recompute the aggregate through Topography's public `deriveTopoGraphHash` and reject disagreement with the stored value. Put the computed result in the manifest. Use `deriveTopoGraphEntryHash` for each callable entry. The manifest and comparison API stay the same across versions.

Read `topoGraph.library.excluded` for internal and activation evidence because v5 entries omit visibility. Honor `meta.internal`, activation sources, draft IDs and `allowedSurfaces`. Follow Topography's default of `write` for omitted intent. Refuse ambiguous bindings where v5 loses array length constraints or uses a JSON descriptor for a streamed blob.

### The generated contract drives remote CLI binding

The generated contract retains each CLI-enabled route, description, request schema, intent, eligibility, and trail ID as one keyed record. It does not copy examples or permit declarations into the public client artifact. The CLI owner derives standard flags and the default positional heuristic from that schema through the same pure rendering policy used by local commands. A remote CLI adapter consumes the result to render argv and calls the same `client.call(trailId, input)` path. It does not import a trail implementation or maintain a second command declaration.

V5 records the CLI route but not the complete derived args and flags, and it does not preserve every authored CLI-only declaration. V1 derives standard flags and promotes exactly one required string field without a default to a positional argument. The adapter refuses unsupported schema features and requests for local-only behavior. Custom flags absent from the lock cannot be reproduced or detected, so only the standard derivation is guaranteed. Selecting an eligible current endpoint is normal generation. The adapter explicitly refuses historical versions and unsupported CLI modes. This bridge does not require new CLI-only declarations or endpoint evidence in the lock.

This means a schema or typed-layer edit changes generated TypeScript, CLI help and parsing, and request placement in one regeneration. The Worker still resolves credentials and enforces permits. Wiring those commands and proving exit behavior belongs to [TRL-1587]. This decision supplies the no-copy contract it consumes.

## Non-goals

- Generating a server, trail implementation, OpenAPI document, or deployment URL.
- Automatically retrying, paginating, reconnecting, resubscribing, or acknowledging work.
- Shipping subscriptions in v1. The transport interface must not preclude a later separately typed subscription API, but request/response `call()` does not pretend `trails.subscribe` is implemented.
- Calling historical trail versions. V1 generates only the current contract and refuses version-selection modes.
- Making a saved lock prove source freshness or server deployment identity.
- Supporting authenticated browser WebSockets before a browser-compatible host credential path exists.

## Consequences

### Positive

- A committed app lock becomes a usable, typed consumer artifact without another authored contract.
- Fetch and WebSocket callers share one generated API and one error model while their transports retain honest wire responsibilities.
- Layer-derived pagination fields and CLI arguments change with the contract instead of with wrapper maintenance.
- Callers can distinguish an app-wide mismatch from a change to a specific public method on either lock version.
- Credentials stay runtime configuration and permits remain server decisions.

### Tradeoffs

- Code generation adds a regeneration step and a generated file to the consumer repository. Deterministic hash evidence makes stale output visible.
- V1 supports a deliberate JSON Schema subset. Failing generation is less convenient than `any`, but it preserves the meaning of a typed client.
- One `call()` API is less discoverable than generated nested methods until the user supplies a trail ID. It preserves trail identity and keeps the generated surface small.
- The current HTTP transport can infer default retryability only from the core taxonomy because the current HTTP error body omits it. The result marks that weaker evidence.
- Preflight compatibility needs an explicit server manifest chosen by the deployment. Trails does not invent a mandatory endpoint in this decision.

### Risks

- Surface packages could expose nominally shared helpers while continuing different layer field rules internally. [TRL-1165] must prove one generated contract against fetch and RPC test transports with overlapping trail and layer field names.
- A generated module can remain committed after its source lock changes. Generation embeds source evidence so consumer CI can regenerate and compare the file deterministically.
- Browser-safe claims can regress through an accidental Bun or filesystem import. A real browser-target bundle and runtime smoke test are acceptance evidence.

## Sequencing and acceptance proof

[TRL-1165] uses the available v5 reader and implements the shared decoded-lock derivation path, generator, runtime, fetch transport, RPC transport, Junction demo, and deterministic stale-output proof. Its acceptance covers strict TypeScript with no `any`, unsupported-schema diagnostics, current-contract-only generation, internal and activation-only exclusion, draft and surface eligibility, flattened pagination, overlapping-field cases, identical call types across fetch and RPC, public taxonomy class decoding, HTTP and JSON-RPC envelope normalization, credential placement, cancellation, zero automatic retries, v5 aggregate and per-entry comparison, explicit manifest mismatch, browser bundling, a live Junction fetch call, and a real or conformance-backed WebSocket call.

[TRL-1644] adds v6 file support when Topography ships its normalized reader. Generate from a real v6 lock with no stored aggregate. Verify ordering stability, header-only drift, distinct equal-content units, opaque overlays and tombstone removal. Reject tampering before emission and mismatched manifests before either transport sends. Keep the v5 fixture through the supported migration window.

[TRL-1587] binds derived CLI commands to the generated contract. Its proof edits a trail or typed pagination field, regenerates once, and observes updated help, parsing, and wire placement without editing a wrapper. Exit behavior remains a CLI concern and permit enforcement remains a server concern.

This draft and its generated ADR map/index outputs qualify for `release:none` because they change no package API or runtime behavior. Package changesets, runtime documentation, migration guidance, and demo documentation belong to the implementation issues.

## References

- [ADR-0000](../0000-core-premise.md#the-trail-is-the-product) — one trail contract renders across peer surfaces.
- [ADR-0026](../0026-error-taxonomy-as-transport-independent-behavior-contract.md#decision) — the core-owned error taxonomy and public surface mappings.
- [ADR-0035](../0035-surface-apis-render-the-graph.md#decision) — surface packages own pure derivation before runtime hosting.
- [ADR-0054](../0054-project-substrate-names-its-truth.md#freshness-is-proved-not-inferred-from-the-graph-hash) — lock ownership, integrity, and freshness evidence boundaries.
- [Merge-Friendly Lock v6](20261028-merge-friendly-lock-v6.md#decision) — Topography owns unit integrity and aggregate derivation.
- [RPC Surface Hosted on WebSocket](20260331-rpc-surface-hosted-on-websocket.md#json-rpc-carries-trail-identity) — JSON-RPC identity, errors, credentials, cancellation, and subscription boundary.

[TRL-1165]: https://linear.app/outfitter/issue/TRL-1165
[TRL-1587]: https://linear.app/outfitter/issue/TRL-1587
[TRL-1644]: https://linear.app/outfitter/issue/TRL-1644

[^junction-lock]: [`examples/junction/trails.lock`](../../../examples/junction/trails.lock) is a v5 app lock. Its `delivery.list` entry carries trail schemas, the `pagination` layer, CLI routing, permit requirements, and `surfaces: []`. Its library exclusions retain the internal `delivery.send` and activation-only trails.
[^http-build]: [`packages/http/src/build.ts`](../../../packages/http/src/build.ts) derives the HTTP method from intent and the path from trail ID, merges typed layer fields into route input, and selects query versus body placement from the method.
[^rpc-methods]: [`packages/rpc/src/methods.ts`](../../../packages/rpc/src/methods.ts) renders each trail ID as a method, merges typed layer inputs into `params`, and preserves field routing for execution.
[^lock-v6]: [Merge-Friendly Lock v6](20261028-merge-friendly-lock-v6.md#decision) removes the stored aggregate in favor of a header hash, per-unit hashes, and one aggregate through Topography's hash owner.
[^http-fetch]: [`packages/http/src/fetch.ts`](../../../packages/http/src/fetch.ts) returns `{data}` on success and a public `{error: {category, code, message}}` envelope on trail failure.
[^rpc-errors]: [`packages/rpc/src/kernel.ts`](../../../packages/rpc/src/kernel.ts) returns successful trail values directly and core-rendered JSON-RPC failures with category, name, and retryability data.
[^rpc-auth]: [RPC Surface Hosted on WebSocket](20260331-rpc-surface-hosted-on-websocket.md#identity-is-established-before-upgrade) records current pre-upgrade bearer resolution and the unimplemented browser cookie and admission-ticket paths.
