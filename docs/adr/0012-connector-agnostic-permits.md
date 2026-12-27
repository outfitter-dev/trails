---
id: 12
slug: connector-agnostic-permits
title: Adapter-Agnostic Permits
status: accepted
created: 2026-03-30
updated: 2026-11-25
owners: ['[galligan](https://github.com/galligan)']
---

# ADR-0012: Adapter-Agnostic Permits

The historical slug is preserved for reference stability. The 2026-05-08 amendment renames the current auth boundary from connector vocabulary to adapter vocabulary.

[ADR-0056](0056-permits-as-oauth-resource-server.md#decision) amends this decision's auth boundary: Trails is an OAuth resource server, surfaces normalize supported credentials, and shared permit policy owns verification, challenges and effective scopes. The bearer-only and informational-role descriptions below record the earlier model; they do not override ADR-0056 or establish that its implementations have shipped. [ADR-0055](0055-mcp-stateless-core-on-sdk-v2.md#authorization-is-resolved-for-every-request) still owns stateless MCP authorization. Exact-match scope enforcement and explicit permit declarations remain foundational.

[ADR-0060](0060-cli-credentials-and-app-login.md#decision) adds provider-backed remote CLI login and credential storage, with conditional CLI-only auth trails and coherent login/logout shortcuts. It preserves local permit flags and environment behavior and keeps token issuance at the provider; it does not turn Trails into an authorization server or claim the client implementation already ships.

## Context

### The vocabulary is already reserved

`ctx.permit` exists on `TrailContext` typed as `unknown`. The name is claimed. The question isn't whether auth belongs on the context — it's how to structure the type, how surfaces populate it, and how the framework enforces it.

### Surfaces resolve auth differently

HTTP reads a bearer token from the `Authorization` header. MCP HTTP credentials must be resolved per request under [ADR-0055](0055-mcp-stateless-core-on-sdk-v2.md#authorization-is-resolved-for-every-request), with bearer credentials and untrusted application `_meta`. A protocol session or transport handshake does not grant MCP authority. Stdio remains outside OAuth and may use explicit local host permit configuration. CLI might pull credentials from a keyring or environment variable. Each surface has its own extraction mechanism, but the blaze shouldn't know or care which one ran. The blaze needs a single, surface-agnostic permit — or the knowledge that no permit was required.

### Auth is a resource + layer hybrid

Auth doesn't fit cleanly into one primitive. The auth provider (JWT verification, external identity service) is a service — it has lifecycle, configuration, and state. But enforcement is a layer — it wraps execution, short-circuits on failure, and runs on every invocation. The permit model needs to account for both halves without forcing them into one shape.

### Intent compounds with auth

A `destroy` trail with no auth requirement is a governance problem. Intent already tells the framework how dangerous a trail is (ADR-0004). Permit declarations tell it who's allowed to trigger that danger. The two fields compound: the warden can flag unprotected destructive trails before deployment, not after an incident.

## Decision

### Explicit permit declarations, not convention-derived

The trail spec gains an optional `permit` field:

```typescript
const deleteUser = trail('user.delete', {
  intent: 'destroy',
  permit: { scopes: ['user:write'] },
  // ...
});
```

Auth is policy, not projection. `derivePermit()` is dropped entirely — scopes are always explicitly authored. Convention-derived scopes sound convenient, but they create a mapping that's invisible to the developer and hard to audit. Explicit scopes are easier to review, easier to grep, and harder to get wrong silently.

### `permit: 'public'` as first-class

The `permit` field is a union: `PermitRequirement | 'public'`. Public trails skip auth enforcement entirely. This is visible to the warden and to survey — an agent inspecting a topo can see which trails are open and which require credentials.

Omitting `permit` and setting `permit: 'public'` mean different things. Omission means the trail hasn't declared an auth posture. `'public'` means the trail has explicitly opted out of auth. The warden treats these differently.

### The Permit type

```typescript
interface Permit {
  readonly id: string;
  readonly scopes: readonly string[];
  readonly roles?: readonly string[];
  readonly tenantId?: string;
  readonly metadata?: Record<string, unknown>;
}
```

Core enforcement keys off `scopes` only. Roles are adapter output — the auth adapter resolves them, and blazes can read them, but the framework's own enforcement doesn't branch on roles. `metadata` stays `Record<string, unknown>` for v1. No generic `Permit<T>` — the complexity isn't justified until concrete use cases demand it.

### `ctx.permit` is `Permit | undefined`

`undefined` means no permit declaration or public trail. `Permit` means auth succeeded. Failed auth never reaches the blaze — the execution pipeline short-circuits with `Result.err(PermitError)` before execution enters the blaze.

This means blazes can trust `ctx.permit` structurally. If it's present, it's valid. No defensive checks inside domain logic.

### Three-part model: declaration + extraction + enforcement

The permit model separates into three distinct responsibilities:

1. **Trail declaration.** `permit: { scopes: ['entity:write'] }` on the spec. Declares what's required.
2. **Surface extraction.** Each surface normalizes raw credentials into `PermitExtractionInput`. No surface types cross into core.
3. **Pipeline enforcement.** Core `executeTrail` checks `ctx.permit.scopes` against the trail's declared scopes. Same stage, every surface.

### Normalized extraction input

```typescript
interface PermitExtractionInput {
  readonly surface: 'http' | 'mcp' | 'cli';
  readonly bearerToken?: string;
  /** Optional legacy host context; MCP protocol sessions do not grant authority. */
  readonly sessionId?: string;
  readonly headers?: Headers;
  readonly requestId: string;
}
```

This is the generic `@ontrails/permits` adapter port. Its optional `sessionId` remains available as legacy host context; removing MCP protocol-session input does not remove that generic field or prescribe app-cookie handling. The MCP-specific `ResolveMcpPermitInput` carries `authorization`, `bearerToken`, and per-request `_meta`, with no `sessionId`. `_meta` is untrusted credential context at the MCP boundary; it is not a field of this normalized adapter input.

Surfaces do raw extraction — pulling credentials from headers, adapter-owned application context, or environment. The auth adapter receives this normalized input and returns a `Permit` or an error. Core auth never imports `Request`, `McpSession`, or any surface-specific type.

### Auth adapter interface

```typescript
interface AuthAdapter {
  authenticate(
    credentials: AuthCredentials
  ): Promise<Result<Permit | null, AuthError>>;
}
```

The port is deliberately narrow. No session management, no token refresh, no user lookup. Adapters can provide those as additional resources outside the core interface. The framework needs exactly one capability: given credentials, produce a permit or an error.

### Auth layer re-checks on every invocation including composes

`ctx.compose()` doesn't bypass auth. If a parent trail composes a child that declares its own `permit`, the auth layer re-checks. Defense in depth — composition doesn't create privilege escalation paths.

[Warden's composition scope coverage rule](../guides/warden.md#composition-scope-coverage) warns when a parent's declared scopes omit scopes from any reachable trail. If `user.delete` requires `user:write` and composes `audit.log` which requires `audit:write`, it should declare both. The check ([TRL-1450](https://linear.app/outfitter/issue/TRL-1450)) is a topo-aware warning, not a compile-time or runtime authorization guarantee.

### Warden governance

New rules by intent:

- **`destroy` + no permit** — error. Destructive trails without auth requirements are a governance failure.
- **`write` + no permit** — warning, unless `permit: 'public'` is set. Explicit public opt-out silences the warning.
- **`read` + no permit** — no finding. Read trails are commonly public.

New rules for scope hygiene:

- **Scope naming consistency** — warning for scope strings that don't follow the `entity:action` convention used by other trails in the topo.
- **Orphan scope detection** — warning for a scope that only one trail requires and that is one letter away from another scope or a common action. Catches typos like `user:wirte`.

### Testing: minimal synthetic permits

`testExamples` auto-mints permits with exactly the declared scopes. No admin permit, no wildcard. If a trail declares `permit: { scopes: ['user:write'] }`, the test context receives a permit with `scopes: ['user:write']` and nothing more.

Strict mode disables auto-minting entirely. Tests must provide explicit permits, which validates that the auth surface works end-to-end rather than being papered over by test conveniences.

### Adapter strategy

Built-in: JWT/JWKS verification, provider-agnostic. Validates tokens, extracts claims, maps to `Permit`. No provider lock-in.

[ADR-0057](0057-auth-adapter-packaging.md#the-selected-targets-have-concrete-homes) selects Better Auth and Clerk as the first extracted provider adapters. It records the package boundaries and criteria for adding other adapters; this does not commit to an OpenAuth adapter.

### Bearer-only for v1

No cookies. No session-based auth at the framework level. Session management via cookies is an adapter concern — a future adapter can extract session tokens from cookies and feed them into the same `PermitExtractionInput`. The core model doesn't change; only the extraction surface does.

## Consequences

### Positive

- **Auth requirements are part of the trail contract.** Visible, verifiable, introspectable. An agent can query a topo and see every trail's auth posture without reading blaze code.
- **Same auth model works across all surfaces.** HTTP, MCP, CLI — one enforcement path. No surface-specific auth bugs.
- **Testing fails closed.** Auto-minted permits match declared scopes exactly. No silent privilege escalation in tests. Strict mode proves the full auth path.
- **Warden catches unprotected destructive trails before deployment.** The `destroy` + no permit rule is a structural guarantee, not a code review convention.

### Tradeoffs

- **Explicit scopes require more authoring than convention-derived.** Every trail that needs auth must declare its scopes. This is intentional — auth policy should be visible and authored, not inferred — but it's more work.
- **Bearer-only limits session-based auth patterns in v1.** Cookie-based session auth is deferred to adapters. Apps that need it will build extraction logic outside the core model.
- **`permit: 'public'` is another thing to learn.** The distinction between omitted and explicitly public adds a concept. The warden makes the distinction actionable rather than academic.

### What this does NOT decide

- **Cookie/session auth.** An adapter concern. The extraction input has the seam; the core model doesn't prescribe it.
- **Resource-level authorization.** "Can this user access *this specific* entity?" is a blaze concern. The permit model covers capability scopes, not resource ownership.
- **RBAC framework.** Role-based access control is an app-level pattern. `roles` on the Permit type is informational, not enforced by the framework.
- **Scope derivation helpers.** Convenience functions that suggest scopes from trail ID patterns may ship later. They won't replace explicit declaration — they'll accelerate authoring it.

## References

- [ADR-0004: Intent as a First-Class Property](0004-intent-as-first-class-property.md) — intent compounds with permit for governance; `destroy` + no permit is an error
- [ADR-0009: Resources as a First-Class Primitive](0009-first-class-resources.md) — auth adapter is a resource; auth layer consumes it via `resource.from(ctx)`
- [ADR-0010: Trails-Native Infrastructure Pattern](0010-native-infrastructure.md) — auth layer follows the shared layer model for cross-cutting enforcement

## Amendment log

- 2026-11-25: [ADR-0057](0057-auth-adapter-packaging.md) replaces the provisional
  first-adapter choice with separate Better Auth and Clerk packages. The
  provider-agnostic JWT/JWKS verifier remains in permits.

- 2026-10-29: [TRL-1561] makes the credential input the only door for a permit
  on a surface. `@ontrails/permits` owns one reconciliation (`reconcilePermit`)
  that every surface calls with its candidates and posture; it stamps explicit
  admission evidence (`verified`, `asserted`, `synthetic`, plus the responsible
  verifier or policy) on the permit. Asserted kinds (`--permit`, `--dev-permit`)
  are refused on network surfaces and admitted in process only under host
  policy derived from the topo or declared in app config. CLI and HTTP call
  the shared reconciliation; MCP integration is still pending.
  [ADR-0056](0056-permits-as-oauth-resource-server.md#the-credential-input-is-the-only-way-to-admit-a-permit)
  carries the normative per-surface matrix adopted through [TRL-1429].
- 2026-10-28: [ADR-0060](0060-cli-credentials-and-app-login.md#decision)
  amends the bearer-only CLI stance with provider-backed remote login, a
  credentials resource and CLI-only auth trails. Local in-process permit use
  remains; provider issuance and resource-server verification stay separate.
- 2026-10-28: [ADR-0056](0056-permits-as-oauth-resource-server.md#decision)
  establishes the OAuth resource-server boundary, generalized credential
  extraction, per-request MCP authorization, role/actor policy and bounded
  long-lived authorization. It preserves explicit scopes and separates accepted
  direction from the implementing issues; provider packaging and CLI login keep
  their own decisions.
- 2026-10-28: [TRL-1435] implements the promised provider-agnostic JWT/JWKS path
  in `@ontrails/permits/jwt` with native WebCrypto. A configured secret preserves
  HS256 behavior, including optional issuer/audience checks; issuer without a
  secret selects discovery and requires audience and expiration verification.
  RS256, ES256 (P-256), and EdDSA (Ed25519) use cached public keys with bounded
  refresh on key rotation. Sender-constrained tokens are rejected because this
  adapter does not verify their proof. The existing Permit shape is unchanged;
  resource-server doctrine and provider packaging amendments remain separate.
- 2026-10-28: MCP permits resolve per request under ADR-0055. The MCP-specific session input is removed; the generic adapter context seam remains available without implying MCP protocol-session authority.
- 2026-05-08: Connector-to-adapter taxonomy cutover — current permit docs and
  examples use `AuthAdapter` and auth adapter vocabulary. Historical slug kept
  stable.

[TRL-1429]: https://linear.app/outfitter/issue/TRL-1429
[TRL-1435]: https://linear.app/outfitter/issue/TRL-1435
[TRL-1561]: https://linear.app/outfitter/issue/TRL-1561
