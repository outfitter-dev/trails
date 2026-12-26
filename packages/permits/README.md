# @ontrails/permits

Scope-based authorization for Trails.

The permits package owns adapter-agnostic auth resources, adapters, and helpers. Core `executeTrail` enforces trail `permit` declarations once a surface has resolved a permit into `ctx.permit`.

## The core pattern

### 1. Declare permit requirements on trails

```typescript
export const create = trail('gist.create', {
  input: z.object({ content: z.string() }),
  permit: { scopes: ['gist:write'] },
  implementation: async (input, ctx) => {
    // executeTrail enforces scopes before execution enters the implementation
    return Result.ok(newGist);
  },
});

export const search = trail('gist.search', {
  input: z.object({ query: z.string() }),
  permit: 'public',
  implementation: async (input, ctx) => {
    // No authentication required
    return Result.ok(results);
  },
});
```

### 2. Resolve a permit at the surface

```typescript
export const graph = topo('my-app', gistModule);
// Surface auth verifies credentials and passes { permit } into executeTrail.
```

The execution pipeline reads each trail's `permit` field:

- `'public'` or `undefined` — execution passes through
- `{ scopes: [...] }` — execution checks that `ctx.permit` contains all required scopes

Permit enforcement is intrinsic to `executeTrail`; there is no opt-in layer to wire. The previously deprecated `authLayer` compatibility wrapper has been removed (TRL-475).

### 3. Bind an adapter at bootstrap

```typescript
import { createJwtAdapter } from '@ontrails/permits/jwt';

const adapter = createJwtAdapter({
  secret: process.env.JWT_SECRET,
  issuer: 'https://auth.example.com',
  audience: 'api.example.com',
});
```

## Shared surface authorization

A network surface resolves the selected trail, normalizes credentials into `PermitExtractionInput`, and calls its existing `reconcilePermit` path. Pass that admission result to `resolveSurfaceAuthorization` before invoking user code. The helper returns an authorized permit or a challenge containing the status, headers, required scopes, missing scopes, and error. It consumes the already verified permit. Core continues enforcing literal scope membership during execution, including composition.

Call `deriveProtectedResourceMetadata` with the trusted `config.issuer`, optional fallback `config.authorizationServers`, the resolved `exposedTrails`, and the exact protected `resource` URL. It returns the public document and `resourceMetadataUrl`. Pass that URL, the selected `trail`, and the existing `permit` admission result to `resolveSurfaceAuthorization`. `deriveProtectedResourceMetadataUrl` computes only the discovery URL when metadata has already been derived.

The surface owns three hooks.

1. Resolve the operation and its selected trail before execution.
2. Extract transport credentials and use the existing configured verifier and reconciliation. The verifier retains responsibility for trusted issuer, expected audience, expiration, and effective scopes.
3. Render a shared challenge before user code runs, or execute with the admitted permit. HTTP uses `status` and `headers`; another transport maps those facts to its own response contract.

Protected trails with no admitted credential receive 401. Admission `AuthError` outcomes receive 401 with `invalid_token`, except the documented adapter `missing_credentials` code, which keeps the absent-credential challenge. A valid permit missing exact scopes receives 403 with `insufficient_scope` and the selected operation's full required scope set, so a replacement token can satisfy the operation. The structured `missingScopes` field and permission error context retain the missing subset. Other admission errors propagate. Public and undeclared trails retain current core behavior, while a presented invalid credential still fails admission. Pass only credential-admission results to this helper. Application failures retain the ordinary error boundary.

`deriveProtectedResourceMetadata` derives scopes only from the supplied exposed trails, keeps the configured primary issuer first, and preserves fallback authorization-server order. Its protected-resource URL is distinct from both the trusted issuer and the token's expected audience. The host chooses the trusted external resource identifier and serves the derived discovery URL. Direct discovery validates the configured identifier. For metadata discovered from a challenge, RFC 9728 section 3.3 requires `resource` to match the client's original request URL exactly, including path and query. A family resource identifier alone cannot satisfy that per-request challenge rule. [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728.html)

The package also exposes `renderBearerChallenge` for native challenge rendering and `renderAuthCacheHeaders` for public metadata or permit-filtered responses. Empty scope lists are omitted from metadata and challenge fields. Metadata is public and cacheable. Permit-filtered responses and challenges use `private, no-store` and vary on `Authorization, Cookie`. Hosts can apply stricter cache policy. [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750.html)

## Browser login runtime

`@ontrails/permits/login` supplies `selectLoginFlow` and `loginWithBrowser`. Declare the public native client's registration in the existing JWT auth resource configuration. Issuer metadata, registered grants and redirect URIs, and the terminal's capabilities all participate in flow selection. A browser-capable invocation uses S256 PKCE with a registered loopback IP redirect. Native clients use a fresh callback port under RFC 8252. The runtime tries registered addresses in order until one can bind, preserving every other byte of the registered redirect. Fixed callback queries are retained and checked. Query fields reserved for OAuth responses are ineligible as fixed registration fields.

```typescript
import { authResourceConfigSchema } from '@ontrails/permits';
import {
  loginWithBrowser,
  type LoginCredentialWriter,
  type LoginTerminal,
} from '@ontrails/permits/login';

const authConfig = authResourceConfigSchema.parse({
  adapter: 'jwt',
  issuer: 'https://auth.example.com',
  audience: 'api-service-audience',
  login: {
    clientId: 'my-app-native',
    grantTypes: ['authorization_code', 'refresh_token'],
    redirectUris: ['http://127.0.0.1/callback'],
    resource: 'https://api.example.com/mcp',
    scopes: ['items:read', 'offline_access'],
  },
});

async function signIn(
  credentials: LoginCredentialWriter,
  openBrowser: (url: URL) => Promise<void>,
  terminal: LoginTerminal
) {
  return await loginWithBrowser({
    auth: authConfig,
    credentials,
    openBrowser,
    terminal,
  });
}
```

Pass that same resolved `authConfig` to the auth resource. The issuer must register this client as public (`token_endpoint_auth_method: none`) and native (`application_type: native`), grant its listed flows, and allow the loopback redirect. Explicitly incompatible issuer metadata for public-client token authentication or code responses rejects login. Optional metadata fields can be omitted when the known client registration supplies those facts. Grant discovery describes issuer capabilities. The configuration describes what this particular client may use. `selectLoginFlow` returns a structured `PermitError` when those capabilities and the invocation have no eligible flow. With a usable browser, an issuer lacking loopback PKCE yields an error with an explicit `--device` recovery hint. Headless interactive device selection requires both issuer and client support.

The browser host supplies `openBrowser` explicitly. Cancellation or the five-minute login deadline closes the listener, including when the opener stalls. Discovery and token requests reject redirects and expire after fifteen seconds. Metadata must name the configured issuer exactly. HTTPS issuers require HTTPS endpoints. A configured HTTP loopback issuer permits HTTP endpoints only on that same origin for local fixtures.

`loginWithBrowser` sends the configured `login.resource` URI in both OAuth requests. That identifier is separate from `audience`, which remains the resource server's expected token audience and part of the credential key. Existing JWT configurations can continue using opaque audience strings. A new login registration requires an exact HTTPS resource URI. The runtime persists the token under the issuer/client/audience key and returns a receipt containing scopes, expiration in Unix milliseconds, and the active store. Token values stay in the credential writer. The credentials resource implements this narrow writer interface. A failed exchange or store write returns a redacted error, and the callback page asks the user to check the terminal for the final result. A request with missing or invalid state receives an error response while the listener continues waiting for the legitimate callback.

Browser PKCE and device polling are available through the explicit runtimes, and `authLogin(config)` contributes CLI-only `auth.login`, `auth.logout`, and `auth.status` trails when an issuer, audience and login client are statically configured. `auth.logout` discovers any `revocation_endpoint` advertised in issuer metadata, revokes stored tokens when permitted, clears the credentials store regardless, and reports whether provider revocation succeeded, only partially revoked (for example when one stored token could not be revoked), or only local credentials were cleared. `auth.status` reports the active credential source (`login`, `environment`, `flag`, `launch`, or `workload`), the store in use (`keychain`, `file` 0600 fallback, `memory`, or custom adapter), cleanup diagnostics, and safe metadata (`issuer`, `audience`, `clientId`, `subject`, `scopes`, `expiresAt`, `expired`, `hasRefreshToken`) without printing raw tokens. Eligible apps also receive top-level `<app> login` and `<app> logout` CLI shortcuts derived from `auth.login` and `auth.logout` by default (preserving trail identity under [ADR-0050](../../docs/adr/0050-surface-accommodations-preserve-trail-identity.md)), which can be turned off via `surfaceOverlay({ cliShortcuts: false })` or CLI rendering options. See [ADR-0060](../../docs/adr/0060-cli-credentials-and-app-login.md) for the design.

A remote client can send the stored credential. `createStoredCredentialSource` reads the entry for one issuer, client and audience, and refreshes the access token through the issuer when it is within 60 seconds of expiry. It returns no token when nobody is signed in, and a `PermitError` that names the login command when the credential can no longer be used. The app passes it the credentials store and key, and gives the result to `fetchTransport` as `credential`. See [`@ontrails/client`](../client/README.md) for a complete example.

## Device login

`login(options)` selects the terminal flow and delegates to the browser or device runtime. An explicit `device: true` selects device authorization. A usable browser keeps the PKCE path unless device mode was requested. Issuer discovery and the registered client's grants must both permit the selected flow.

`loginWithDevice(options)` accepts the same auth configuration and credential writer, plus `onAuthorization(prompt)`. This callback runs once with the public `userCode`, `verificationUri`, optional `verificationUriComplete`, and `expiresAt` in Unix milliseconds. Hosts can present the complete link or the manual URI and short code. Device mode leaves navigation to the host and user. Control and formatting characters in presentation data are rejected before the callback runs.

Polling waits the advertised interval, defaulting to five seconds. `slow_down` adds five seconds to subsequent waits, connection timeouts double the wait, and denial, expiry, cancellation or other protocol errors stop the session. The issuer deadline covers display and polling, and a completed session shares browser login's credential persistence and token-free receipt. The private device code stays inside the runtime. [RFC 8628](https://www.rfc-editor.org/rfc/rfc8628.html)

## Auth adapters

An auth adapter authenticates requests and produces permits.

### Built-in: JWT adapter

Verifies JWTs and extracts claims into permits using native WebCrypto. A `secret` selects HS256. Without a secret, configure an `issuer` and expected `audience` for OIDC discovery and JWKS verification:

```typescript
import { createJwtAdapter } from '@ontrails/permits/jwt';

const adapter = createJwtAdapter({
  issuer: 'https://auth.example.com',
  audience: 'https://api.example.com',
  scopesClaim: 'scope',
  rolesClaim: 'roles',
});
```

Issuer mode supports RS256, ES256 (P-256), and EdDSA (Ed25519). It checks the configured issuer and audience, requires `exp`, and validates `nbf` when present. The audience is the token's intended recipient; configure it separately from any protected-resource URL. Subjects map to `Permit.id`, and scopes and roles use the configured claim names. String scopes are space-separated; scopes and roles can also be arrays. Workload identity tokens, including GitHub Actions OIDC tokens, use the same verification path and must have the expected audience.

Discovery requests `/.well-known/openid-configuration` below the issuer path. A 404 falls back to RFC 8414's `/.well-known/oauth-authorization-server` before the issuer path. Metadata must identify the exact configured issuer and supply `jwks_uri`. For providers without discovery, set `jwksUrl` alongside `issuer` and `audience`. Configure only trusted HTTPS endpoints. Token-supplied `jku` and `x5u` headers never select a key endpoint. Fetches reject redirects and time out after five seconds.

Discovery metadata, public keys, and imported verification keys are shared across adapter instances in the current process or isolate. Tokens, permits, and authorization decisions are never cached. The cache holds at most 32 issuer and JWKS endpoint combinations; metadata and key sets expire after five minutes. Concurrent refreshes share one load. An unknown `kid` can trigger a key refresh once per 30 seconds; an unknown key is rejected after refresh. Failed loads have a 30-second cooldown and expired keys are not used when refreshing fails. A new key introduced during the cooldown may be rejected until the next refresh; publish rotated keys before issuing tokens that use them. Tokens without `kid` require exactly one compatible verification key.

DPoP proofs and tokens containing a `cnf` confirmation claim are rejected: this adapter cannot verify sender binding. Unsupported critical JOSE extensions are also rejected. `allowedAlgorithms` can narrow the algorithms accepted within the selected mode; it cannot enable HS256 in issuer mode or asymmetric algorithms in secret mode.

Existing secret-backed configuration remains supported, including optional issuer and audience checks:

```typescript
import { createJwtAdapter } from '@ontrails/permits/jwt';

const adapter = createJwtAdapter({
  secret: 'your-hmac-secret',
  issuer: 'https://auth.example.com',
  audience: 'api.example.com',
  scopesClaim: 'scope',
  rolesClaim: 'roles',
});
```

`@ontrails/permits/jwt` is the canonical built-in JWT adapter subpath. The root package intentionally keeps convenience re-exports for interactive discovery, but generated code, docs, and adapter-specific examples should import JWT names from the subpath.

The same options work in `authResource` configuration with `adapter: 'jwt'`. Existing `secret` configuration remains valid; custom permit producers still need the actor-shape migration described below. `requireExpiration: false` remains available for secret-backed tokens; issuer mode always requires expiration. The default clock tolerance for `exp` and `nbf` remains 60 seconds in both modes. Tokens are expired when `exp` equals the current time minus the tolerance; this corrects the previous HS256 boundary accepting equality. Issuer verification does not provide sign-in, token minting, or DPoP verification.

The JWT adapter accepts Bearer credentials only. A raw Authorization value with a Bearer scheme is selected before the normalized `bearerToken` candidate; malformed presented Bearer and selected empty tokens fail authentication rather than becoming anonymous access. An invalid selected Bearer is never rescued by an alternate API key or token. Other Authorization schemes are not JWT credentials. Existing normalized Bearer callers remain supported.

### Opaque tokens and API-key lookup

Use `createTokenCallbackAdapter` when verification delegates to a portable `kv` or `store` lookup, a provider API, or a Service Binding. The helper selects one credential before lookup and does not retry another source.

```typescript
import { Result } from '@ontrails/core';
import { createTokenCallbackAdapter } from '@ontrails/permits';

// keys is supplied by the app's portable kv/store resource, not a host SDK.
const adapter = createTokenCallbackAdapter({
  extractToken: (input) => input.apiKey,
  lookup: async (token) => Result.ok(await keys.get(token)),
});
```

This policy trusts only `x-api-key`. `undefined` means that source is absent, so lookup is skipped and authentication returns `Result.ok(null)`. A selected empty value, lookup miss (`Result.ok(null)` from `lookup`), or callback exception is an authentication error. Lookup errors remain errors. The selected bytes are preserved exactly; the helper never trims, decodes or applies JWT grammar. Both callbacks run at most once. An alternative candidate cannot rescue a failed selected credential. The original normalized input passed to `lookup` supports correlation and policy context, not another selection attempt.

`PermitExtractionInput` carries optional `apiKey` (`x-api-key`), `authToken` (`x-auth-token`), `authorization` (the raw Authorization value) and `bearerToken` candidates. Presence is not trust. The adapter explicitly chooses its accepted sources and syntax, including whether raw Authorization is an API key. An extractor must return an error sentinel (`''`) for its selected malformed source rather than treating it as absent. Credentials are never read from query strings. Custom `AuthAdapter` implementations remain available for richer extraction policies; once a credential is selected, failure must return an error.

Static API keys are supported as a fallback. Prefer exchanging them for short-lived tokens at the provider. An organization key identifies the organization in `Permit.id`; do not invent a person identity for it. Scope intersection with current roles and actor ceilings is separate work.

For surface integration, `resolvePermitFromInput` uses the existing auth resource lookup, materialization and runtime permit validation, returning `BasePermit | null`. `resolvePermitFromBearerToken` retains its strict contract: an adapter's null outcome is a missing-credentials error. Register the callback adapter through the existing auth resource override or an app-owned resource factory; function callbacks are not serialized into resource config or a lock.

Resource config uses the existing Config `env`/`secret` annotations for actual secret fields. Keep secret names in declaration metadata and values out of committed artifacts; do not add an API-key pepper unless the chosen lookup uses one. Profile derivation and deployment rendering remain owned by their deploy integration and are not provided by the callback helper.

### Static Bearer tokens

Use `createStaticBearerAdapter` when a local or private operator surface authenticates a fixed secret token (or a small rotation set) without external keypairs or OAuth discovery. Each token is hashed with an ephemeral per-adapter HMAC key and verified with `crypto.timingSafeEqual`, returning a cloned `Permit` (defaulting `id` to `'static-bearer'`) when matched:

```typescript
import { createStaticBearerAdapter } from '@ontrails/permits';

const token = process.env.MCP_OPERATOR_TOKEN;
if (!token) {
  throw new Error('MCP_OPERATOR_TOKEN is required');
}

const adapter = createStaticBearerAdapter({
  permit: { id: 'operator', scopes: ['ops:read'] },
  token,
});
```

### Custom adapters

Implement the `AuthAdapter` interface:

```typescript
import type {
  AuthAdapter,
  PermitExtractionInput,
  Permit,
} from '@ontrails/permits';

const myAdapter: AuthAdapter = {
  authenticate: async (input: PermitExtractionInput) => {
    if (!input.bearerToken) return Result.ok(null);
    const permit: Permit = {
      actors: [],
      id: 'user-42',
      scopes: ['user:read', 'user:write'],
      roles: ['admin'],
    };
    return Result.ok(permit);
  },
};
```

## Permits and scopes

A `Permit` is the resolved identity and scopes from successful authentication:

```typescript
interface PermitActor {
  readonly id: string;
  readonly issuer?: string;
  readonly kind: string;
  readonly verified: boolean;
}

interface PermitAdmission {
  readonly by: string;
  readonly kind: 'verified' | 'asserted' | 'synthetic';
}

interface Permit {
  readonly actors: readonly PermitActor[];
  readonly admission?: PermitAdmission;
  readonly expiresAt?: number;
  readonly issuer?: string;
  readonly id: string;
  readonly scopes: readonly string[];
  readonly roles?: readonly string[];
  readonly tenantId?: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}
```

Every execution permit requires an explicit `actors` array. `[]` means the trusted author has no known acting-party evidence; validation never fills it in. `issuer` identifies the permit attester, while each actor's optional `issuer` identifies that actor's namespace. Preserve exact strings and leave unknown namespaces absent. `expiresAt` is a finite Unix epoch timestamp in milliseconds; absence means unknown. Core validates the permit shape before execution, including public trails, but does not enforce this deadline or actor policy.

The stock JWT adapter retains validated `iss` and converts `exp` from seconds to milliseconds once, without adding clock tolerance. It maps an `act` chain current-first, then nearest-to-oldest history. An actor needs nonempty `sub`; explicit `iss` and `kind` are retained, and absent `kind` becomes `unknown`. `kind` is a Trails/provider extension. Every mapped actor has `verified: true` from credential validation; an `act.verified` claim never supplies provenance. Historical actors are audit evidence.

Without `act`, nonempty `client_id` or `azp` produces one `client` actor. When both appear they must match exactly. With `act`, valid client aliases do not replace or append to the acting-party chain. Malformed recognized client claim types are rejected in either case. The stock mapper leaves client actor issuer absent because a token attester alone does not establish the client's identity namespace. Custom adapters own their explicit evidence mapping.

Use `derivePermitIdentityKey(permit)` when subject identity crosses issuer boundaries. It returns `Result<string, ValidationError>` and encodes the exact tuple `[issuer, id, tenantId ?? null]`. Issuerless permits remain valid for local execution, but this helper rejects them. Do not substitute bare subjects, email addresses, or invented local issuers in global routing or shared persistence. Actor identities are separate from this subject key. See the [migration guide](../../docs/migration/permit-identity.md) for custom adapters and stored trace compatibility.

Access the permit in your implementation:

```typescript
import { getPermit } from '@ontrails/permits';

const myTrail = trail('do.something', {
  input: z.object({}),
  implementation: async (_input, ctx) => {
    const permit = getPermit(ctx);
    // undefined when the caller is anonymous
    return Result.ok({ userId: permit?.id ?? null });
  },
});
```

Scopes follow the `entity:action` convention: `user:read`, `gist:write`, etc.

## One door: reconciling credential candidates

On the CLI, MCP and network HTTP surfaces, a permit enters the pipeline only through the surface's credential input. Each of them extracts what it found (an inline permit, a request for the synthetic development permit, a presented credential), names its posture, and hands the candidates to `reconcilePermit`. The reconciliation is the CLI's `--permit` / `--token` / `--dev-permit` logic lifted into this package so they share one set of rules:

```typescript
import { reconcilePermit, resolvePermitFromInput } from '@ontrails/permits';

const result = await reconcilePermit({
  candidates: { credential: { bearerToken: token, label: '--token' } },
  graph,
  posture: 'in-process', // or 'network' for HTTP and Streamable HTTP MCP
  requestId,
  surface: 'cli',
  verifierName: 'auth',
  verify: (input) => resolvePermitFromInput({ ...input, graph }),
});
```

The outcomes are fixed:

- No candidate: `Result.ok(undefined)`. The caller is anonymous. These surfaces never fall back to a permit their `createContext` returned. `withoutSeededPermit` drops it and logs one warning through the logger that `createContext` returned. Without that logger, the permit is dropped silently.
- More than one candidate: `ValidationError` naming the labels (`--permit, --token are mutually exclusive; pass only one.`).
- A presented credential with no verifier: `AuthError` with `code: 'no_permit_resolver'` on every posture. A verifier that returns `null` selected no credential, which is absence.
- `inline` and `synthetic` are asserted kinds. They are refused on the network posture (`asserted_kind_refused`) and admitted in process only under host policy. The policy is derived from the topo when the surface passes none: allowed while the app declares no `auth` resource, denied once one exists (`asserted_kind_disabled`). An explicit `AssertedKindsPolicy` from app config (never argv) can re-enable them with a `maxScopes` ceiling. The CLI and MCP expose it as `assertedKinds`.

Whatever the reconciliation admits carries `admission`: `verified` with the verifier's name, `asserted` or `synthetic` with the policy's name. Asserted kinds never carry a verified actor: an authored chain is downgraded to `verified: false`, and a host-supplied `actor` (the launching client) is recorded the same way, so ceilings and step-up see local agents without trusting the label. Only this reconciliation constructs `admission`; network HTTP and MCP surfaces accept only permits produced by their own resolver path, so the serialized value feeds tracing, ceilings and Warden rather than acting as a trust signal on its own.

### Where a surface gets its identity

| Surface | The caller's credential | The host's own identity |
| --- | --- | --- |
| CLI | `--token`, or `--permit` / `--dev-permit` under host policy | `launchCredentials`: a `permit` or a `token` |
| MCP over stdio | None; one process serves one client | `launchCredentials`: a `permit`, a `token` or `devPermit` |
| HTTP, MCP over HTTP, Workers | The request, through `resolvePermit` | None. HTTP has no input for one, and MCP over HTTP refuses `launchCredentials` when the surface is built |
| RPC over WebSocket | The upgrade request, through `resolvePermit`; one permit per connection | None |

A permit flag on the CLI replaces the launch credential, and a refused flag fails the command instead of falling back to it. No surface in this table takes a permit from `createContext`. The library surface, the TUI, schedule runtimes and HTTP routes derived with the default `host` posture still do, because their caller is the host itself. An app that offers both an operator CLI and a network surface over the same topo gives each its own entry file. The Warden rule `asserted-permit-beside-network-surface` warns when one file sets up both.

### The network credential posture

A surface that other machines can reach accepts identity only from a verifier. This applies to every HTTP entry point (`@ontrails/http/fetch`, `@ontrails/http/bun`, `@ontrails/hono` and `@ontrails/cloudflare/workers`) and to MCP over HTTP (`@ontrails/mcp/fetch` and `@ontrails/mcp/bun`).

- **One way in.** Identity comes from `resolvePermit`, or from `bearerAuth` on MCP over HTTP. A permit returned by `createContext` is discarded, with one diagnostic through that context's logger. MCP also ignores `extra.permit` and refuses `launchCredentials` when the surface is built.
- **Protected trails need a verifier.** A surface that exposes a trail with required scopes and has no verifier is refused when it is built, with a `ValidationError` that lists the trails.
- **A credential nobody can check is an error.** A request that presents one to a surface with no verifier gets an `AuthError`, not anonymous access. HTTP looks at `Authorization`, `x-api-key` and `x-auth-token`; MCP looks at `Authorization`.
- **No credential means anonymous.** Public trails run. Protected trails fail when permits are enforced: over HTTP that is `403` with a `PermitError`, or a `401` Bearer challenge when `oauth` is configured.

The resolver runs once for each request, including requests for public trails and requests with no credential, because it decides which credential counts. MCP also calls it for resource lists and reads.

- Return `Result.ok(null)` or `undefined` only when the request had no credential of a kind you accept.
- Once you select a credential, an invalid value, a lookup miss or a failure must be an error. It stops the request, even for a public trail. Never try another credential after one fails.
- A malformed `Authorization` value reaches the resolver unchanged. A policy that accepts only Bearer tokens must reject a malformed one itself, and must not return a permit when there is no token.
- Query parameters, tool arguments and MCP `_meta` fields are never treated as header credentials.

A permit admitted this way carries `admission: { kind: 'verified', by: 'resolvePermit' }`.

The other posture is `host`, for callers in the same process, such as the test harness and MCP over stdio. It is the default for `deriveHttpRoutes()`, and `credentialPosture` sets it. A presented credential with no verifier is refused there too.

If a network host used to return a permit from `createContext`, move that credential into a verifier: pass a JWKS or opaque adapter through `resolvePermitFromInput`, which turns adapter errors into `AuthError`, as `resolvePermit`. Keep `createContext` for the logger, extensions and resources. `--dev-permit` is not a way to migrate a network surface.

## The auth.verify trail

An infrastructure trail that verifies bearer tokens and returns permits:

```typescript
import { authVerify } from '@ontrails/permits';

// Returns { valid: true, permit: { actors, id, scopes, roles, ... } }
// or { valid: false, error: 'Token has expired', errorCode: 'expired_token' }
```

## Testing with mock permits

Use `createTestPermit()` and `createPermitForTrail()` in tests:

```typescript
import {
  createTestPermit,
  createPermitForTrail,
} from '@ontrails/permits/testing';

const permit = createTestPermit({
  id: 'user-123',
  scopes: ['gist:read', 'gist:write'],
  roles: ['editor'],
});

// Create a permit matching a trail's requirements
const trailPermit = createPermitForTrail(myTrail);
// { actors: [], id: 'test-...', scopes: ['gist:write'] }
```

## Permit governance

Use `validatePermits()` to check trails against governance rules:

```typescript
import { validatePermits } from '@ontrails/permits';

const diagnostics = validatePermits(app.list());
```

Built-in rules:

- `destroyWithoutPermit` — error if a destroy trail has no permit or declares `permit: 'public'`
- `writeWithoutPermit` — warning if a write trail has no permit
- `scopeNamingConsistency` — warning if a scope doesn't follow `entity:action`
- `orphanScopeDetection` — warning if a scope appears in only one trail
- `composeScopeCoverage` — warning if a parent omits a scope required by a
  reachable composed trail

Composition scope coverage walks transitively, including through public or undeclared intermediate trails. A public or undeclared permit declares no scopes; a child with either posture adds none of its own. Scope comparison is exact: a scope such as `entity:*` does not cover `entity:read`. Missing scopes are deduplicated and sorted into one diagnostic per parent. Cycles terminate. The walk includes the current declarations and every non-archived fork's declarations because one permit contract applies across trail versions. It does not infer call-specific version options from `composes`; revisions share the current implementation graph. Existing reference checks own unknown targets and unsupported versions.

These diagnostics are exposed by Warden's existing `permit-governance` topo rule as `permit.composeScopeCoverage`. Declare the required scopes on every composing parent to make its entry contract accurate. Runtime still checks the selected child's permit at each composition; this governance check does not grant authority or replace enforcement.

## Installation

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact @ontrails/permits@0.9.0 @ontrails/core@0.9.0 zod
```

## CLI credential storage

Import credential storage from `@ontrails/permits/credentials`. This local CLI subpath uses OS and filesystem APIs. Declare the resource in the app and use its typed accessor from auth trails.

```typescript
import { credentials } from '@ontrails/permits/credentials';

const tokens = credentials('tokens');
// Include tokens in the app resources. In a trail, use tokens.from(ctx).
```

`credentialsResource` provides the default `credentials` resource. Its default `system` adapter reads and writes through `Bun.secrets`. The resource is lazy, so defining it never prompts for keychain access. `createCredentialsMock()` returns an isolated memory store, and the resource supplies that mock automatically to the testing harness.

Every entry is keyed by the exact issuer, client ID and audience tuple. Changing any of those fields requires a distinct entry. Stored bearer credentials contain `accessToken`, `tokenType: 'Bearer'`, optional `refreshToken`, optional `expiresAt` in Unix milliseconds, and optional `scopes`. The credential store persists token state; login and refresh select and verify the OAuth flow separately.

The active store is available as `store.storage` (`keychain`, `file` or `memory`) for `auth.status`. The `system` adapter uses a private file only when Bun positively reports that libsecret or its secret-service daemon is unavailable. Missing entries return `null`. An absent runtime API, denied access, locked keychain, corrupt credential, and other failures return a sanitized `PermitError`. Platform error text and token values stay out of that error.

File fallback defaults to `~/.local/share/trails/credentials`. Resource config can set `directory` and the keychain `service` namespace. The directory must be owned by the current user with mode 0700, and files have mode 0600. Each entry is replaced atomically, preventing partial reads and lost updates between different identities. Reads refuse symlinks and unsafe permissions. Native reads use only the keychain and do not access or migrate file credentials. After a successful native write, the store tries to remove any corresponding fallback entry. Failed cleanup preserves the completed write and exposes a sanitized `store.cleanupError` for `auth.status` or another caller to report. That instance refuses to use the affected identity through file fallback until a later successful write or deletion clears it. The diagnostic is process-local; callers should resolve it before creating another store instance because an unavailable keychain cannot prove whether a file was superseded in another process. A failed native write leaves existing file credentials unchanged. Atomic fallback write failures preserve the prior file credential. Logout clears both stores. If the keychain is unavailable during deletion, the resource clears the file entry and returns a `PermitError` explicitly stating that native credentials could not be cleared. The caller must surface that incomplete logout and retry when the OS service is available.

Additional adapters are supplied when declaring `credentials('tokens', { adapters: { custom: config => store } })` and selected by resource config `adapter: 'custom'`. Each adapter implements `CredentialsStore` and identifies itself through `storage`. No migration is needed for existing auth configurations. This adds storage primitives for the CLI auth family.
