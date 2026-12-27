# @ontrails/permits

Authorization for Trails apps. A trail declares the scopes it needs, a surface turns a credential into a [permit](../../docs/lexicon.md#permit), and `executeTrail` in `@ontrails/core` compares the two before the implementation runs. This package holds what sits between them: the adapters that verify credentials, the rules for admitting a permit, sign-in for CLIs, and test helpers.

To protect a trail and supply a permit on each surface, follow the [Permits guide](../../docs/guides/permits.md). To accept tokens from an identity provider or add `login` to a CLI, follow [Sign-in](../../docs/guides/sign-in.md).

## Installation

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact @ontrails/permits@0.9.0 @ontrails/core@0.9.0 zod
```

## Usage

Declare the scopes on the trail, and give the surface a verifier:

```typescript
import { Result, topo, trail } from '@ontrails/core';
import { surface } from '@ontrails/hono';
import {
  createStaticBearerAdapter,
  resolvePermitFromInput,
} from '@ontrails/permits';
import { z } from 'zod';

const create = trail('gist.create', {
  implementation: (_input, ctx) =>
    Result.ok({ createdBy: ctx.permit?.id ?? null }),
  input: z.object({ content: z.string() }),
  output: z.object({ createdBy: z.string().nullable() }),
  permit: { scopes: ['gist:write'] },
});

const app = topo('gists', { create });

const token = process.env['GISTS_TOKEN'];
if (!token) {
  throw new Error('GISTS_TOKEN is required');
}

const auth = createStaticBearerAdapter({
  permit: { actors: [], id: 'operator', scopes: ['gist:write'] },
  token,
});

await surface(app, {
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

`permit: 'public'` and an omitted `permit` both let every caller through. Enforcement is part of `executeTrail`, so there is no layer to add.

| Import | What it holds |
| --- | --- |
| `@ontrails/permits` | Adapters, the `auth` resource, permit resolution and reconciliation, `authLogin`, governance |
| `@ontrails/permits/jwt` | The JWT adapter. Prefer this path for JWT names in code; the root re-exports them for discovery |
| `@ontrails/permits/login` | The browser and device login runtimes |
| `@ontrails/permits/credentials` | Local credential storage for CLIs. It uses operating system and file APIs |
| `@ontrails/permits/testing` | `createTestPermit` and `createPermitForTrail`, shown in [Test both paths](../../docs/guides/permits.md#test-both-paths) |

## Auth adapters

An auth adapter checks a credential and produces a permit. Pass one to `resolvePermitFromInput` as the `auth` entry of `resources`, or register `authResource` in the topo and configure it. Once the topo has an `auth` resource, in-process surfaces refuse permits that are only stated, as [One door](#one-door-reconciling-credential-candidates) explains.

`resolvePermitFromInput` returns `BasePermit | null` and turns adapter errors into `AuthError`. `resolvePermitFromBearerToken` is the strict form: a `null` from the adapter becomes a missing-credentials error.

### Built-in: JWT adapter

It verifies JWTs with native WebCrypto and turns claims into a permit. With an `issuer` and `audience` it finds the issuer's public keys itself:

```typescript
import { createJwtAdapter } from '@ontrails/permits/jwt';

const adapter = createJwtAdapter({
  audience: 'https://api.example.com',
  issuer: 'https://auth.example.com',
  rolesClaim: 'roles',
  scopesClaim: 'scope',
});
```

With a `secret`, read from the environment, it verifies HS256 tokens instead, and `issuer` and `audience` are optional extra checks.

The same options work in `authResource` configuration with `adapter: 'jwt'`.

**Algorithms.** Issuer mode supports RS256, ES256 (P-256) and EdDSA (Ed25519). `allowedAlgorithms` can narrow the set within a mode. It cannot enable HS256 in issuer mode or asymmetric algorithms in secret mode.

**Claims.** `sub` becomes `Permit.id`. Scopes are a space-separated string or an array, and roles are an array. `nbf` is checked when present. `exp` is required in issuer mode; with a secret, `requireExpiration: false` lifts that. The clock tolerance is 60 seconds by default, and a token is expired when `exp` equals the current time minus the tolerance. The audience is the token's intended recipient; configure it separately from any protected-resource URL. Workload identity tokens, including GitHub Actions OIDC tokens, take the same path and must have the expected audience.

**Finding keys.** Discovery requests `/.well-known/openid-configuration` below the issuer path. A 404 falls back to RFC 8414's `/.well-known/oauth-authorization-server` before the issuer path. Metadata must name the exact configured issuer and supply `jwks_uri`. For a provider without discovery, set `jwksUrl` alongside `issuer` and `audience`. Configure only trusted HTTPS endpoints. A token's `jku` and `x5u` headers never select a key endpoint. Fetches reject redirects and time out after five seconds.

**Caching.** Metadata and keys are shared across adapter instances in the process or isolate, for at most 32 issuer and JWKS endpoint combinations, and expire after five minutes. Tokens, permits and authorization decisions are never cached. Concurrent refreshes share one load. An unknown `kid` can trigger a refresh once per 30 seconds, and is rejected if the refreshed set lacks it. A failed load has a 30-second cooldown, and expired keys are not used when refreshing fails. A key introduced during the cooldown may be rejected until the next refresh, so publish rotated keys before issuing tokens that use them. A token without `kid` needs exactly one compatible key.

**What it rejects.** DPoP proofs and tokens with a `cnf` confirmation claim, because this adapter cannot verify sender binding, and unsupported critical JOSE extensions. It accepts Bearer credentials only. A raw `Authorization` value with a Bearer scheme is selected before `bearerToken`. A malformed or empty Bearer token fails instead of becoming anonymous access, and no other credential rescues it. Other `Authorization` schemes are not JWT credentials.

The adapter does not provide sign-in, token minting or DPoP verification.

### Opaque tokens and API-key lookup

Use `createTokenCallbackAdapter` when a `kv` or `store` lookup, a provider API or a Service Binding decides whether a token is good:

```typescript
import { Result } from '@ontrails/core';
import { createTokenCallbackAdapter } from '@ontrails/permits';

// keys is supplied by the app's portable kv/store resource, not a host SDK.
const adapter = createTokenCallbackAdapter({
  extractToken: (input) => input.apiKey,
  lookup: async (token) => Result.ok(await keys.get(token)),
});
```

This policy trusts only `x-api-key`. `extractToken` chooses one credential, and each callback runs at most once:

- `undefined` means that source is absent. The lookup is skipped, and authentication returns `Result.ok(null)`.
- A selected empty value, a lookup miss (`Result.ok(null)`), a lookup error or a thrown exception is an error. No other candidate rescues it.
- An extractor that finds its source malformed must return `''`, not `undefined`, so that it fails instead of counting as absent.

The token reaches `lookup` byte for byte, never trimmed or decoded. The original input is passed too, for correlation and policy context, not to select another credential.

`PermitExtractionInput` carries the candidates: `apiKey` (`x-api-key`), `authToken` (`x-auth-token`), `authorization` (the raw value) and `bearerToken`. Presence is not trust. The adapter chooses which sources and syntax it accepts, including whether a raw `Authorization` value is an API key. Credentials are never read from query strings.

Prefer exchanging static API keys for short-lived tokens at the provider. An organization's key identifies the organization in `Permit.id`; do not invent a person for it. Intersecting scopes with current roles or actor ceilings is left to your code.

Function callbacks are not serialized into resource config or a lock. Mark secret fields with the `env` and `secret` annotations from [`@ontrails/config`](../config/README.md), keep secret names in declaration metadata and values out of committed files, and add an API-key pepper only if your lookup uses one. Profiles and deployment rendering belong to the deploy integration.

### Static Bearer tokens

`createStaticBearerAdapter` accepts one fixed secret, or a small rotation set in `tokens`, for a local or private operator surface. Each token is hashed with an ephemeral per-adapter HMAC key and compared with `crypto.timingSafeEqual`. A match returns a clone of the configured permit, whose `id` defaults to `'static-bearer'`. See [Usage](#usage).

### Custom adapters

Implement `AuthAdapter`. Return `Result.ok(null)` only when the request has no credential of your kind. Once you select one, a failure must be an error. That includes a malformed Bearer header, which arrives in `authorization` without a `bearerToken`.

```typescript
import { Result } from '@ontrails/core';
import type { AuthAdapter, Permit } from '@ontrails/permits';

declare const findSessionUser: (token: string) => Promise<string | null>;

const myAdapter: AuthAdapter = {
  authenticate: async ({ authorization, bearerToken }) => {
    if (bearerToken === undefined) {
      return /^\s*bearer\b/iu.test(authorization ?? '')
        ? Result.err({ code: 'invalid_token', message: 'Malformed credential' })
        : Result.ok(null);
    }
    const userId = await findSessionUser(bearerToken);
    if (!userId) {
      return Result.err({ code: 'invalid_token', message: 'Unknown session' });
    }
    const permit: Permit = {
      actors: [],
      id: userId,
      roles: ['admin'],
      scopes: ['user:read', 'user:write'],
    };
    return Result.ok(permit);
  },
};
```

## Permits and scopes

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

Core validates this shape before execution, on public trails too. It does not enforce `expiresAt` or any actor policy.

- `actors` is required. `[]` means the trusted author knows of no acting party; validation never fills it in.
- `issuer` identifies who attests the permit. Each actor's optional `issuer` identifies that actor's own namespace. Preserve exact strings, and leave an unknown namespace absent.
- `expiresAt` is a finite Unix timestamp in milliseconds. Absence means unknown.
- Scopes follow the `entity:action` convention, such as `gist:write`, and are compared as exact strings.

`ctx.permit` holds the permit inside an implementation, and `getPermit(ctx)` returns it typed as `Permit`. Both are `undefined` for an anonymous caller. See [Find out who is calling](../../docs/guides/permits.md#find-out-who-is-calling).

### How the JWT adapter fills in identity

It keeps the validated `iss` and converts `exp` from seconds to milliseconds once, without adding clock tolerance.

It maps an `act` chain current actor first, then nearest to oldest. Each actor needs a nonempty `sub`. An explicit `iss` and `kind` are kept, and an absent `kind`, which is a Trails and provider extension, becomes `unknown`. Every mapped actor has `verified: true` because the credential was validated; an `act.verified` claim never supplies that. Historical actors are audit evidence.

Without `act`, a nonempty `client_id` or `azp` produces one `client` actor, and the two must match exactly when both appear. With `act`, they neither replace nor extend the chain. A recognized client claim of the wrong type is rejected either way. The client actor has no `issuer`, because a token's attester does not establish the client's namespace. Custom adapters own their own mapping.

### Subject identity across issuers

Use `derivePermitIdentityKey(permit)` when a subject crosses issuer boundaries. It returns `Result<string, ValidationError>` and encodes the exact tuple `[issuer, id, tenantId ?? null]`. A permit without an issuer is valid for local execution, but this helper rejects it. Do not substitute bare subjects, email addresses or invented local issuers in global routing or shared persistence. Actor identities are separate from this key. The [migration guide](../../docs/migration/permit-identity.md) covers custom adapters and stored traces.

## One door: reconciling credential candidates

On the CLI, MCP and network HTTP surfaces, a permit enters only through the surface's credential input. Each surface extracts what it found, names its posture, and hands the candidates to `reconcilePermit`:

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

- **No candidate:** `Result.ok(undefined)`. The caller is anonymous. These surfaces never fall back to a permit from `createContext`. `withoutSeededPermit` drops it and logs one warning through the logger that `createContext` returned, or drops it silently without one.
- **More than one candidate:** `ValidationError` naming the labels (`--permit, --token are mutually exclusive; pass only one.`).
- **A credential with no verifier:** `AuthError` with `code: 'no_permit_resolver'` on every posture. A verifier that returns `null` selected no credential, which counts as absence.
- **A stated permit:** `inline` and `synthetic` candidates are asserted kinds. The network posture refuses them (`asserted_kind_refused`). In process, they are allowed while the app declares no `auth` resource and denied once one exists (`asserted_kind_disabled`). An explicit `AssertedKindsPolicy` from app config, never argv, can allow them again with a `maxScopes` ceiling. The CLI, MCP and RPC over stdio expose it as `assertedKinds`.

Every admitted permit carries `admission`: `verified` with the verifier's name, or `asserted` or `synthetic` with the policy's name. Asserted kinds never carry a verified actor. An authored chain is downgraded to `verified: false`, and a host-supplied `actor` (the launching client) is recorded the same way, so ceilings and step-up see local agents without trusting the label. Only this reconciliation constructs `admission`. Network surfaces accept only permits from their own resolver path, so the serialized value feeds tracing, ceilings and Warden and is not a trust signal on its own.

### Where a surface gets its identity

| Surface | The caller's credential | The host's own identity |
| --- | --- | --- |
| CLI | `--token`, or `--permit` / `--dev-permit` under host policy | `launchCredentials`: a `permit` or a `token` |
| MCP or RPC over stdio | None; one process serves one client | `launchCredentials`: a `permit`, a `token` or `devPermit` |
| HTTP, MCP over HTTP, Workers | The request, through `resolvePermit` | None. HTTP has no input for one, and MCP over HTTP refuses `launchCredentials` when the surface is built |
| RPC over WebSocket | The upgrade request, through `resolvePermit`; one permit per connection | None |

A stdio host reads its launch credentials from the process arguments and environment with `readLaunchCredentials`, which takes `--permit`, `--dev-permit`, `--token` and a token variable the host names.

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

The [RPC WebSocket host](../../docs/migration/permit-identity.md#websocket-hosts-verify-each-connection) follows the same rules, but verifies each connection once instead of each request.

If a network host used to return a permit from `createContext`, move that credential into a verifier: pass a JWKS or opaque adapter through `resolvePermitFromInput`, which turns adapter errors into `AuthError`, as `resolvePermit`. Keep `createContext` for the logger, extensions and resources. `--dev-permit` is not a way to migrate a network surface.

## Shared surface authorization

This section is for authors of a network surface. An app passes `oauth` to its [HTTP](../http/README.md#oauth-protected-resource-discovery) or [MCP](../../docs/surfaces/mcp-http.md#oauth) surface and gets this behavior.

1. Resolve the operation and its trail before execution.
2. Extract the credentials into `PermitExtractionInput` and run your configured verifier through `reconcilePermit`. The verifier remains responsible for the trusted issuer, expected audience, expiration and effective scopes.
3. Call `deriveProtectedResourceMetadata` with the trusted `config.issuer`, optional fallback `config.authorizationServers`, the resolved `exposedTrails` and the exact protected `resource` URL. It returns the public document and `resourceMetadataUrl`. `deriveProtectedResourceMetadataUrl` computes only the URL.
4. Pass that URL, the selected `trail` and the `permit` admission result to `resolveSurfaceAuthorization` before any user code runs. It returns an authorized permit, or a challenge with the status, headers, error, required scopes and missing scopes to render. HTTP uses `status` and `headers`; another transport maps them to its own response.

| Admission result | Outcome |
| --- | --- |
| Protected trail, no credential, or an `AuthError` with code `missing_credentials` | 401, with no error code in the challenge |
| Any other `AuthError`, on public trails too | 401 with `invalid_token` |
| Valid permit without the exact scopes | 403 with `insufficient_scope` |
| Any other admission error | Returned as it is |
| Public or undeclared trail otherwise | Authorized |

A 403 challenge advertises the operation's full scope set, so a replacement token can satisfy it. `missingScopes` and the error's context hold the missing subset. Pass only credential-admission results to this helper; application failures keep the ordinary error boundary. Core still compares scopes during execution, including composition.

Metadata lists scopes only from the exposed trails you supply, and keeps the primary issuer first and the fallback order. Its protected-resource URL is distinct from both the issuer and the token's audience. The host chooses that trusted external identifier and serves the discovery URL. Direct discovery validates the configured identifier. For metadata found through a challenge, [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728.html) section 3.3 requires `resource` to match the client's original request URL exactly, including path and query, so one identifier for a family of resources cannot satisfy it.

`renderBearerChallenge` renders a challenge ([RFC 6750](https://www.rfc-editor.org/rfc/rfc6750.html)) and `renderAuthCacheHeaders` the cache headers. Empty scope lists are omitted. Metadata is public and cacheable. Permit-filtered responses and challenges use `private, no-store` and vary on `Authorization, Cookie`. Hosts can apply a stricter cache policy.

## Browser login runtime

Apps add sign-in with `authLogin`, which [Sign-in](../../docs/guides/sign-in.md#add-login-to-the-cli) shows. The [CLI package](../cli/README.md#app-sign-in) describes the `auth.login`, `auth.logout` and `auth.status` trails it contributes, and [ADR-0060](../../docs/adr/0060-cli-credentials-and-app-login.md) the design. This section covers the runtime underneath, for hosts that drive a flow themselves.

Call `loginWithBrowser({ auth, credentials, openBrowser, terminal })` from `@ontrails/permits/login`. `auth` is the auth resource's own resolved configuration, including its `login` client. `credentials` is any store that implements `LoginCredentialWriter`, which the credentials resource does.

**Choosing a flow.** `selectLoginFlow` considers the issuer's metadata, the client's registered grants and redirect URIs, and the terminal, and returns a structured `PermitError` when no flow is eligible. The issuer must register the client as public (`token_endpoint_auth_method: none`) and native (`application_type: native`), grant its listed flows and allow the loopback redirect. Discovery describes what the issuer can do; the configuration describes what this client may use. Metadata that explicitly rules out public clients or code responses rejects login, and optional fields can be missing when the registration supplies the fact. With a usable browser, an issuer without S256 PKCE yields an error that suggests `--device`.

**The callback.** The browser flow uses S256 PKCE and a loopback IP redirect on a fresh port, under [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252.html). Registered addresses are tried in order until one can bind, and every other byte of the redirect is preserved. A fixed query on the callback is kept and checked, but cannot use a field reserved for OAuth responses. A request with a missing or invalid state gets an error response while the listener keeps waiting. The callback page sends the user to the terminal for the final result.

**Limits.** The host supplies `openBrowser`. Cancellation or the five-minute deadline closes the listener, even when the opener stalls. Discovery and token requests reject redirects and expire after fifteen seconds. Metadata must name the configured issuer exactly. HTTPS issuers require HTTPS endpoints. A configured HTTP loopback issuer permits HTTP only on that same origin, for local fixtures.

**The result.** `login.resource`, an exact HTTPS URI, is sent in both OAuth requests. It is separate from `audience`, which can be an opaque string and is part of the credential key. The token is stored under the issuer, client and audience, and the returned receipt has the scopes, the expiry in Unix milliseconds and the active store. Token values stay in the credential writer, and a failed exchange or store write returns a redacted error.

**Using it later.** `createStoredCredentialSource` reads the entry for one issuer, client and audience, and refreshes the access token when it is within 60 seconds of expiry. It returns no token when nobody is signed in, and a `PermitError` that names the login command when the credential can no longer be used. Give it to `fetchTransport` as `credential`; [`@ontrails/client`](../client/README.md#use-the-stored-sign-in) has the example.

## Device login

`login(options)` selects a flow and runs it. It uses the browser when one is usable, unless `device: true` asks for device authorization. The issuer and the client's registered grants must both permit the flow.

`loginWithDevice(options)` takes the same auth configuration and credential writer, plus `onAuthorization(prompt)`. That callback runs once with the public `userCode`, `verificationUri`, optional `verificationUriComplete` and `expiresAt` in Unix milliseconds. The host presents them, and the user opens the page. Control and formatting characters in them are rejected before the callback runs, and the private device code stays inside the runtime.

Polling waits the advertised interval, five seconds by default. `slow_down` adds five seconds to later waits, and a connection timeout doubles the wait. Denial, expiry, cancellation and other protocol errors stop the session. The issuer's deadline covers display and polling. A completed session is stored and reported as browser login is. [RFC 8628](https://www.rfc-editor.org/rfc/rfc8628.html)

## The auth.verify trail

`authVerify` is a trail that verifies a bearer token through the `auth` resource and returns the permit:

```typescript
import { authVerify } from '@ontrails/permits';

// Returns { valid: true, permit: { actors, id, scopes, roles, ... } }
// or { valid: false, error: 'Token has expired', errorCode: 'expired_token' }
```

## Permit governance

`validatePermits(app.list())` returns a diagnostic for each problem in a topo's permit declarations. Warden runs it as the `permit-governance` rule.

| Rule | Severity | Reports |
| --- | --- | --- |
| `destroyWithoutPermit` | error | A destroy trail with no permit, or with `permit: 'public'` |
| `writeWithoutPermit` | warning | A write trail with no permit |
| `scopeNamingConsistency` | warning | A scope that does not follow `entity:action` |
| `orphanScopeDetection` | warning | A scope that only one trail uses, when at least two trails require scopes |
| `composeScopeCoverage` | warning | A parent that omits a scope a reachable composed trail requires |

[Composition Scope Coverage](../../docs/guides/warden.md#composition-scope-coverage) explains the last one. Runtime still checks the selected child's permit at each composition; no check here grants authority or replaces that.

## CLI credential storage

`@ontrails/permits/credentials` stores sign-ins on the local machine. Declare the resource in the app and use its typed accessor from auth trails:

```typescript
import { credentials } from '@ontrails/permits/credentials';

const tokens = credentials('tokens');
// Include tokens in the app resources. In a trail, use tokens.from(ctx).
```

`credentialsResource` is the default, with the ID `credentials`. It is lazy, so defining it never prompts for keychain access. Its mock, `createCredentialsMock()`, is an isolated memory store that the testing helpers use automatically.

**Entries.** Each is keyed by the exact issuer, client ID and audience, and holds `accessToken`, `tokenType: 'Bearer'`, and optional `refreshToken`, `expiresAt` in Unix milliseconds and `scopes`. The store only keeps token state; login and refresh verify the OAuth flow. `store.storage` names the active store: `keychain`, `file` or `memory`.

**Keychain first.** The default `system` adapter uses `Bun.secrets`. It uses a private file only when Bun positively reports that libsecret or its secret-service daemon is unavailable. A missing entry returns `null`. A missing runtime API, denied access, a locked keychain, a corrupt credential and any other failure return a sanitized `PermitError`, without platform error text or token values.

**The file fallback.** It defaults to `~/.local/share/trails/credentials`. Resource config can set `directory` and the keychain `service` namespace. The directory must be owned by the current user with mode 0700, and files have mode 0600. Reads refuse symlinks and unsafe permissions. Each entry is replaced atomically, which prevents partial reads and lost updates between identities, and a failed write keeps the prior file credential.

**Moving between the two.** Native reads use only the keychain and never access or migrate file credentials. After a successful native write, the store tries to remove the matching file entry. If that fails, the write stands and `store.cleanupError` holds a sanitized error to report. That instance then refuses to use the identity through the file until a later write or deletion clears it. The diagnostic lives only in the process, so resolve it before creating another store: an unavailable keychain cannot prove that another process superseded the file. A failed native write leaves file credentials unchanged.

**Signing out.** Deletion clears both stores. If the keychain is unavailable, it clears the file entry and returns a `PermitError` that says native credentials could not be cleared. The caller must surface that incomplete logout and retry when the service is available.

**Other stores.** Supply adapters as `credentials('tokens', { adapters: { custom: (config) => store } })` and select one with resource config `adapter: 'custom'`. Each implements `CredentialsStore` and names itself through `storage`.
