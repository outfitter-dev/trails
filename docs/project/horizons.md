# Horizons

> Directions, not commitments. These capabilities follow naturally from the Trails architecture but are not part of v1.

## Shipped

**HTTP surface (`@ontrails/http`).** The third surface adapter. `intent: 'read'` maps to GET, mutations to POST, `'destroy'` to DELETE. Route paths derived from trail IDs. Error taxonomy maps to HTTP status codes. `@ontrails/http` owns the framework-agnostic route derivation and shared Web Fetch kernel; `@ontrails/hono` provides Hono portability, while `@ontrails/http/bun` provides Bun-native serving without a third-party framework.

**OpenAPI generation (`@ontrails/http`).** `deriveOpenApiSpec()` produces a complete OpenAPI 3.1 spec from the topo for HTTP clients. The topo already carries everything OpenAPI needs; the HTTP package owns the surface-specific derivation.

**Resources (`resource()` and trail `resources: [...]`).** Trails now declare infrastructure dependencies explicitly. `executeTrail()` resolves app-scoped singletons before layers compose and before execution enters each implementation. Testing can auto-resolve `mock` factories, and survey / schema tooling exposes the full resource graph.

**Config resolution (`@ontrails/config`).** `defineConfig()` provides schema-validated config with profiles (named environment profiles), env variable mapping, and `ResourceSpec.config` for resource-level config schemas. Includes diagnostics (`checkConfig`), introspection (`deriveConfigFields`, `deriveConfigProvenance`), and generation (`deriveConfigEnvExample`).

**Auth and permit model (`@ontrails/permits`).** The `permit` field on trail specs declares scope requirements. Surface-specific extraction resolves credentials, `AuthAdapter` turns them into a `Permit` (identity, scopes, roles), and `executeTrail` enforces scope intrinsically before execution enters the implementation. Includes JWT adapter, governance rules (`validatePermits`), and test helpers through `@ontrails/permits/testing`.

**Tracing and observability.** Intrinsic execution recording lives in `@ontrails/core`: with a real sink installed, `executeTrail` produces a `TraceRecord` automatically, `ctx.trace(label, fn)` records nested spans inside a trail implementation, and activation materializers record `activation.*` boundary entries. Production sink contracts and built-in console/file/memory sinks live in `@ontrails/observability`; developer state, query/status trails, SQLite dev stores, and sampling helpers live at `@ontrails/observability/dev`, while the supported OTel adapter lives at `@ontrails/observability/otel`. With `NOOP_SINK`, the tracing path short-circuits without layer attachment or per-trail wiring.

**RPC surface, hosted on WebSocket (`@ontrails/rpc`).** A peer surface to CLI, MCP, and HTTP for long-lived request/response sessions. The wire is JSON-RPC 2.0: a trail id is the method, `params` is the input, and errors carry core's codes and data shape. `@ontrails/rpc` owns the protocol kernel. `@ontrails/rpc/websocket` was the first host, and `@ontrails/rpc/stdio` serves editors and local agents over standard input and output. MCP stays a separate surface that shares core's error codes.

**Typed clients (`@ontrails/client`).** `trails client generate` writes a typed TypeScript client from a committed app lock. Each trail becomes a call with typed input and output, over HTTP or the RPC surface.

## Mid-term (v1.3+)

**RPC subscriptions.** Subscription-style updates where the contract supports them.

**MCP tasks.** Let a long-running trail return a handle that the client polls, instead of holding the request open. The [design note](mcp-tasks.md) has the model and the two events that would start the work.

**Derived dependency graphs.** Instead of hand-maintaining `composes` declarations, the framework infers them from `ctx.compose()` calls in the implementation via static analysis. The same idea could eventually extend beyond today's declared `resources: [...]` model to richer resource capability inference. The TopoGraph captures the graph. Changes show up in diffs.

**Implementation synthesis from examples.** For trails with comprehensive examples that fully specify behavior (pure transformations, mapping logic, validation rules), an agent could synthesize the implementation from the examples alone. The examples become the source of truth; the code becomes the derived artifact.

**Cross-app composition (mount).** One Trails app consumes another's trails over an adapter boundary. Contract compatibility verified at startup — input schemas match, expected errors exist, required trails are present. Version compatibility becomes structural, not documentary.

**Resource-level recovery declarations.** A mechanism for resources to declare their own recovery policies that apply uniformly to every trail using them — for cases where the recovery is not uniform retry (handled by core's `retry()` helper on `retryable` errors), not derivable from store declarations (handled by `deriveTrail` synthesis), and not domain-specific (handled by authored trail-level `detours:`). The motivating cases are third-party adapters with protocol-specific recovery semantics — OAuth token refresh on 401, idiosyncratic retry windows in API response bodies, credential-aware recovery actions. Deferred from ADR-0033 pending a concrete case; prerequisite is a backend-agnostic taxonomy extension. The `detours` vocabulary is trail-specific per ADR-0023 — if this lands, it needs its own word.

**Packs.** Distributable capability bundles. A pack carries trails, resources, signals, and config for a domain. The unit of sharing and reuse across apps.

## Long-term (v2+)

**Progressive contract tightening.** A new trail starts loose — minimal schema, no examples. As it matures, the contract tightens: output schema added, examples written, error types specified. The framework tracks progression and suggests next steps.

**Behavioral types from runtime observation.** The tracing system already records execution data. Over time, runtime data validates or challenges authored declarations. A trail declared `intent: 'read'` that causes database writes has a contract violation. The framework reveals the discrepancy.

**Derived documentation sites.** A live site that reads the topo and renders it. Examples become interactive widgets. Error taxonomy becomes a searchable reference. The `compose` graph becomes a visual diagram. Always accurate because it reads the same data the framework uses at runtime.

**Cross-app contract negotiation (junction).** Two Trails apps negotiate compatibility at connection time. "I need `entity.show` with at least `{ name: string }` input." The mounted app confirms or rejects.

---

Each horizon follows the same principle: **author what's new, derive what's known, override what's wrong.** If the information exists in the system, don't ask the developer to restate it.

See [Architecture](../concepts/architecture.md) for how the current v1 implements this principle across derivation, rendering, enforcement, inference, and overrides.
