<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/permits` exports

Every name the package exports, by import path. See the [API reference](../../api-reference.md) for the other packages, and the [package source](../../../packages/permits) for full types.

## `@ontrails/permits`

### `@ontrails/permits` functions

| Name | Call | Description |
| --- | --- | --- |
| [`authLogin`](../../../packages/permits/src/auth-login.ts) | `authLogin(configuration): AuthLoginModule` | Contribute the canonical login trail before topo construction. |
| [`collectDeclaredScopes`](../../../packages/permits/src/reconcile.ts) | `collectDeclaredScopes(graph): readonly string[]` | Collect every scope declared by any trail on the resolved topo. |
| [`createAuthStatusHost`](../../../packages/permits/src/auth-status.ts) | `createAuthStatusHost(options): AuthStatusHost` | Bind an explicit `CredentialsStore` (such as `createCredentialsMock()`) into `authStatusHostResource` for tests and custom CLI hosts. |
| [`createJwtAdapter`](../../../packages/permits/src/adapters/jwt.ts) | `createJwtAdapter(options): AuthAdapter` | Create a JWT auth adapter using native WebCrypto. |
| [`createStaticBearerAdapter`](../../../packages/permits/src/adapters/static-bearer.ts) | `createStaticBearerAdapter(options): AuthAdapter` | Create a timing-safe static Bearer token auth adapter for private/local endpoints. |
| [`createStoredCredentialSource`](../../../packages/permits/src/login/refresh.ts) | `createStoredCredentialSource(options): StoredCredentialSource` | Read the profile's stored credential for remote calls, refreshing it through the issuer's token endpoint before it expires. |
| [`createTokenCallbackAdapter`](../../../packages/permits/src/adapters/token-callback.ts) | `createTokenCallbackAdapter(options): AuthAdapter` | Delegate opaque-token verification while preserving absence versus failure. |
| [`deriveAssertedKindsPolicy`](../../../packages/permits/src/reconcile.ts) | `deriveAssertedKindsPolicy(graph, explicit?): AssertedKindsPolicy` | The asserted-kinds policy in force: explicit, or derived from the topo. |
| [`derivePermitIdentityKey`](../../../packages/permits/src/identity.ts) | `derivePermitIdentityKey(permit): Result<string, ValidationError>` | Derive a stable issuer-qualified subject key without guessing a namespace. |
| [`deriveProtectedResourceMetadata`](../../../packages/permits/src/oauth-metadata.ts) | `deriveProtectedResourceMetadata(options): Result<DerivedProtectedResourceMetadata, ValidationError>` | Derive RFC 9728 metadata from existing issuer config and exposed trail scopes. |
| [`deriveProtectedResourceMetadataUrl`](../../../packages/permits/src/oauth-metadata.ts) | `deriveProtectedResourceMetadataUrl(resource): Result<string, ValidationError>` | Derive the RFC 9728 discovery URL for an exact HTTPS resource identifier. |
| [`getAuthLoginConfiguration`](../../../packages/permits/src/auth-login.ts) | `getAuthLoginConfiguration(value): AuthResourceConfig \| undefined` | Read the static factory configuration when the CLI installs its host port. |
| [`getPermit`](../../../packages/permits/src/permit.ts) | `getPermit(ctx): Permit \| undefined` | Type-safe accessor for `ctx.permit` with a downcast to `Permit`. |
| [`inspectAuthStatus`](../../../packages/permits/src/auth-status.ts) | `inspectAuthStatus(options): Promise<Result<AuthStatus, PermitError>>` | Inspect the active CLI credential, its source (`login`, `environment`, `flag`, `launch` or `workload`) and the store in use without exposing token values. |
| [`reconcilePermit`](../../../packages/permits/src/reconcile.ts) | `reconcilePermit(options): Promise<Result<BasePermit \| undefined, Error>>` | Reconcile a surface's candidates into one permit, or none. |
| [`renderAuthCacheHeaders`](../../../packages/permits/src/oauth-challenge.ts) | `renderAuthCacheHeaders(kind): Readonly<Record<string, string>>` | Render cache guidance for public static metadata or permit-dependent data. |
| [`renderBearerChallenge`](../../../packages/permits/src/oauth-challenge.ts) | `renderBearerChallenge(options): Result<string, ValidationError>` | Render a header-safe Bearer challenge without inferring authentication status. |
| [`resolvePermitFromBearerToken`](../../../packages/permits/src/boundary.ts) | `resolvePermitFromBearerToken(options): Promise<Result<BasePermit, Error>>` | Resolve a Bearer token, rejecting an adapter's null outcome as before. |
| [`resolvePermitFromInput`](../../../packages/permits/src/boundary.ts) | `resolvePermitFromInput(options): Promise<Result<BasePermit \| null, Error>>` | Resolve normalized input; null means the adapter selected no credential. |
| [`resolveSurfaceAuthorization`](../../../packages/permits/src/surface-authorization.ts) | `resolveSurfaceAuthorization(options): Result<SurfaceAuthorization, Error>` | Derive a selected operation's auth outcome from an already admitted permit. |
| [`validatePermits`](../../../packages/permits/src/rules.ts) | `validatePermits(trails): readonly PermitDiagnostic[]` | Run all permit governance rules against a set of trails. |
| [`withoutSeededPermit`](../../../packages/permits/src/seeded-permit.ts) | `withoutSeededPermit(factory, diagnostic): SurfaceContextFactory \| undefined` | Wrap a `createContext` factory so the permit it returns is dropped. |

### `@ontrails/permits` classes

| Name | Description |
| --- | --- |
| [`PermitError`](../../../packages/core/src/errors.ts) | Error for a missing scope or a failed credential storage or login step. |

### `@ontrails/permits` values

| Name | Kind | Description |
| --- | --- | --- |
| [`AUTH_RESOURCE_ID`](../../../packages/permits/src/boundary.ts) | `'auth'` | Resource id of the auth adapter resource provided by `@ontrails/permits`. |
| [`DEFAULT_REFRESH_SKEW_MS`](../../../packages/permits/src/login/refresh.ts) | `60000` | Refresh this long before `expiresAt` so a request never leaves with a dying token. |
| [`SYNTHETIC_PERMIT_ID`](../../../packages/permits/src/reconcile.ts) | `'dev-permit'` | Synthetic permit identifier; distinctive so accidental use shows in traces. |
| [`authAdapterSchema`](../../../packages/permits/src/adapters/adapter.ts) | Zod schema | |
| [`authErrorSchema`](../../../packages/permits/src/adapters/adapter.ts) | Zod schema | Errors from auth adapters. |
| [`authLoginHostResource`](../../../packages/permits/src/auth-login.ts) | resource | The CLI supplies local interaction and credential storage through this port. |
| [`authLoginInputSchema`](../../../packages/permits/src/auth-login.ts) | Zod schema | |
| [`authLoginReceiptSchema`](../../../packages/permits/src/auth-login.ts) | Zod schema | |
| [`authLogoutHostResource`](../../../packages/permits/src/auth-logout.ts) | resource | The CLI supplies local credential clearing and issuer revocation through this port. |
| [`authLogoutInputSchema`](../../../packages/permits/src/auth-logout.ts) | Zod schema | |
| [`authLogoutOutcomeSchema`](../../../packages/permits/src/auth-logout.ts) | Zod schema | Outcome reported by `auth.logout`. |
| [`authLogoutReceiptSchema`](../../../packages/permits/src/auth-logout.ts) | Zod schema | Structured token-free receipt returned by `auth.logout`. |
| [`authResource`](../../../packages/permits/src/auth-resource.ts) | resource | Auth resource — manages the auth adapter lifecycle. |
| [`authResourceConfigSchema`](../../../packages/permits/src/auth-resource.ts) | Zod schema | |
| [`authStatusCredentialSourceSchema`](../../../packages/permits/src/auth-status.ts) | Zod schema | Source that supplied the active CLI credential. |
| [`authStatusHostResource`](../../../packages/permits/src/auth-status.ts) | resource | The CLI supplies local credential inspection and store discovery through this port. |
| [`authStatusInputSchema`](../../../packages/permits/src/auth-status.ts) | Zod schema | |
| [`authStatusOutputSchema`](../../../packages/permits/src/auth-status.ts) | Zod schema | Structured diagnostic report returned by `auth.status`, never containing raw tokens. |
| [`authVerify`](../../../packages/permits/src/trails/auth-verify.ts) | trail | Infrastructure trail that verifies a bearer token and returns the resolved permit. |
| [`permitExtractionInputSchema`](../../../packages/permits/src/extraction.ts) | Zod schema | |
| [`permitSchema`](../../../packages/permits/src/permit.ts) | Zod schema | Validate the full adapter-owned permit without dropping identity evidence. |

### `@ontrails/permits` types

| Name | Description |
| --- | --- |
| [`AssertedKindsPolicy`](../../../packages/permits/src/reconcile.ts) | Host policy for asserted kinds on an in-process surface. |
| [`AuthAdapter`](../../../packages/permits/src/adapters/adapter.ts) | Auth adapter port. |
| [`AuthError`](../../../packages/permits/src/adapters/adapter.ts) | |
| [`AuthLoginHost`](../../../packages/permits/src/auth-login.ts) | |
| [`AuthLoginModule`](../../../packages/permits/src/auth-login.ts) | |
| [`AuthLogoutHost`](../../../packages/permits/src/auth-logout.ts) | Host capability for `auth.logout`, keeping credential I/O out of portable apps. |
| [`AuthLogoutOutcome`](../../../packages/permits/src/auth-logout.ts) | |
| [`AuthLogoutReceipt`](../../../packages/permits/src/auth-logout.ts) | |
| [`AuthResourceConfig`](../../../packages/permits/src/auth-resource.ts) | |
| [`AuthStatus`](../../../packages/permits/src/auth-status.ts) | |
| [`AuthStatusCredentialReader`](../../../packages/permits/src/auth-status.ts) | Narrow read-only store capability required for status inspection. |
| [`AuthStatusCredentialSource`](../../../packages/permits/src/auth-status.ts) | |
| [`AuthStatusFlagCredential`](../../../packages/permits/src/auth-status.ts) | Credential admitted for this invocation, from a CLI flag or from the host's launch credentials. |
| [`AuthStatusHost`](../../../packages/permits/src/auth-status.ts) | Host capability for `auth.status`, keeping OS credential imports out of portable apps. |
| [`AuthStatusWorkloadCredential`](../../../packages/permits/src/auth-status.ts) | Explicit workload credential details or token supplied by a host or CI environment. |
| [`BearerChallengeOptions`](../../../packages/permits/src/oauth-challenge.ts) | Selected operation's challenge facts, never the entire surface scope union. |
| [`CreateAuthStatusHostOptions`](../../../packages/permits/src/auth-status.ts) | |
| [`CredentialCandidate`](../../../packages/permits/src/reconcile.ts) | A presented credential the surface's verifier must check. |
| [`DeriveProtectedResourceMetadataOptions`](../../../packages/permits/src/oauth-metadata.ts) | The host supplies its chosen identifier and already-resolved exposed trails. |
| [`DerivedProtectedResourceMetadata`](../../../packages/permits/src/oauth-metadata.ts) | Public document and discovery URL derived from the same exact identifier. |
| [`InlinePermitCandidate`](../../../packages/permits/src/reconcile.ts) | An operator-authored permit presented as-is (`--permit '<json>'`). |
| [`InspectAuthStatusOptions`](../../../packages/permits/src/auth-status.ts) | |
| [`JwtAdapterOptions`](../../../packages/permits/src/adapters/jwt.ts) | Configuration for the JWT auth adapter. |
| [`JwtAlgorithm`](../../../packages/permits/src/adapters/jwt.ts) | JWT algorithms this adapter can verify today. |
| [`Permit`](../../../packages/permits/src/permit.ts) | The resolved identity and scopes from a successful authentication. |
| [`PermitActor`](../../../packages/core/src/permits.ts) | Identity and provenance of an acting party, current actor first in a chain. |
| [`PermitCandidates`](../../../packages/permits/src/reconcile.ts) | Everything a surface found that could become the permit. |
| [`PermitDiagnostic`](../../../packages/permits/src/rules.ts) | A single governance finding from a permit rule. |
| [`PermitDiagnosticSeverity`](../../../packages/permits/src/rules.ts) | |
| [`PermitExtractionInput`](../../../packages/permits/src/extraction.ts) | Normalized input for auth adapters. |
| [`PermitVerifier`](../../../packages/permits/src/reconcile.ts) | A verifier: the surface's resolver over a normalized extraction input. |
| [`ProtectedResourceMetadata`](../../../packages/permits/src/oauth-metadata.ts) | Public RFC 9728 document; audience remains a separate verification setting. |
| [`ReconcilePermitOptions`](../../../packages/permits/src/reconcile.ts) | |
| [`ResolvePermitFromBearerTokenOptions`](../../../packages/permits/src/boundary.ts) | Options for the strict Bearer-token compatibility boundary. |
| [`ResolvePermitFromInputOptions`](../../../packages/permits/src/boundary.ts) | |
| [`ResolveSurfaceAuthorizationOptions`](../../../packages/permits/src/surface-authorization.ts) | A selected operation after the surface's existing credential admission. |
| [`StaticBearerAdapterOptions`](../../../packages/permits/src/adapters/static-bearer.ts) | Configuration for `createStaticBearerAdapter`. |
| [`StaticBearerPermitOptions`](../../../packages/permits/src/adapters/static-bearer.ts) | Optional permit fields attached when a static Bearer token matches. |
| [`StaticBearerTokenEntry`](../../../packages/permits/src/adapters/static-bearer.ts) | One static Bearer token paired with an optional permit override. |
| [`StoredCredentialSource`](../../../packages/permits/src/login/refresh.ts) | Returns the access token to send, `undefined` when signed out, or a `PermitError` when the stored credential can no longer be used. |
| [`StoredCredentialSourceOptions`](../../../packages/permits/src/login/refresh.ts) | Options for `createStoredCredentialSource`. |
| [`SurfaceAuthorization`](../../../packages/permits/src/surface-authorization.ts) | Transport-independent outcome rendered before the selected implementation. |
| [`SurfaceContextFactory`](../../../packages/permits/src/seeded-permit.ts) | A surface's `createContext` factory. |
| [`SurfacePosture`](../../../packages/permits/src/reconcile.ts) | Where the caller of a surface sits. |
| [`SyntheticPermitCandidate`](../../../packages/permits/src/reconcile.ts) | A request for the synthetic full-scope development permit (the CLI's dev flag). |
| [`TokenCallbackAdapterOptions`](../../../packages/permits/src/adapters/token-callback.ts) | Credential selection and lookup for a token-callback auth adapter. |

## `@ontrails/permits/credentials`

### `@ontrails/permits/credentials` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createCredentialsMock`](../../../packages/permits/src/credentials.ts) | `createCredentialsMock(): CredentialsStore` | An isolated in-memory credential store for testAll and login fixtures. |
| [`createCredentialsStore`](../../../packages/permits/src/credentials/system.ts) | `createCredentialsStore(options?): CredentialsStore` | Store tokens in Bun.secrets, falling back only on proven service absence. |
| [`credentials`](../../../packages/permits/src/credentials.ts) | `credentials(id, options?)` | Declare app credential storage with a safe default and an isolated mock. |

### `@ontrails/permits/credentials` values

| Name | Kind | Description |
| --- | --- | --- |
| [`credentialKeySchema`](../../../packages/permits/src/credentials/types.ts) | Zod schema | A credential belongs to exactly one issuer, registered client and resource. |
| [`credentialsConfigSchema`](../../../packages/permits/src/credentials.ts) | Zod schema | Config selects a named adapter; secret token values never enter config. |
| [`credentialsResource`](../../../packages/permits/src/credentials.ts) | resource | Default credentials resource for the auth trail family. |
| [`storedCredentialSchema`](../../../packages/permits/src/credentials/types.ts) | Zod schema | The supported OAuth bearer credential persisted by the CLI. |

### `@ontrails/permits/credentials` types

| Name | Description |
| --- | --- |
| [`CredentialKey`](../../../packages/permits/src/credentials/types.ts) | Trusted issuer, registered client and target audience for a stored token. |
| [`CredentialKeychain`](../../../packages/permits/src/credentials/system.ts) | The Bun.secrets operations, injectable so tests never touch a real keychain. |
| [`CredentialsOptions`](../../../packages/permits/src/credentials.ts) | Named credential adapters are selected by the resource config. |
| [`CredentialsStore`](../../../packages/permits/src/credentials/types.ts) | Infrastructure methods reject with sanitized PermitError failures. |
| [`CredentialsStoreOptions`](../../../packages/permits/src/credentials/system.ts) | System storage options for a dedicated app credential namespace. |
| [`StoredCredential`](../../../packages/permits/src/credentials/types.ts) | OAuth token fields. |

## `@ontrails/permits/jwt`

### `@ontrails/permits/jwt` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createJwtAdapter`](../../../packages/permits/src/adapters/jwt.ts) | `createJwtAdapter(options): AuthAdapter` | Create a JWT auth adapter using native WebCrypto. |

### `@ontrails/permits/jwt` types

| Name | Description |
| --- | --- |
| [`JwtAdapterOptions`](../../../packages/permits/src/adapters/jwt.ts) | Configuration for the JWT auth adapter. |
| [`JwtAlgorithm`](../../../packages/permits/src/adapters/jwt.ts) | JWT algorithms this adapter can verify today. |

## `@ontrails/permits/login`

### `@ontrails/permits/login` functions

| Name | Call | Description |
| --- | --- | --- |
| [`login`](../../../packages/permits/src/login.ts) | `login(options)` | Select the requested terminal flow, then let its runtime validate issuer and client support. |
| [`loginWithBrowser`](../../../packages/permits/src/login/browser.ts) | `loginWithBrowser(options): Promise<Result<LoginReceipt, PermitError>>` | Complete a public native client's S256 loopback sign-in and persist its token. |
| [`loginWithDevice`](../../../packages/permits/src/login/device.ts) | `loginWithDevice(options): Promise<Result<LoginReceipt, PermitError>>` | Complete one device approval without launching a browser or revealing private device credentials. |
| [`logout`](../../../packages/permits/src/login/logout.ts) | `logout(options): Promise<Result<AuthLogoutReceipt, PermitError>>` | Revoke stored OAuth tokens at the configured issuer when it advertises a revocation endpoint, then clear the local credential store regardless. |
| [`selectLoginFlow`](../../../packages/permits/src/login/flow.ts) | `selectLoginFlow(options): Result<LoginFlow, PermitError>` | Select using the issuer, the app's registered public native client, and this invocation. |

### `@ontrails/permits/login` types

| Name | Description |
| --- | --- |
| [`BrowserLoginOptions`](../../../packages/permits/src/login/browser.ts) | |
| [`DeviceAuthorizationPrompt`](../../../packages/permits/src/login/device.ts) | |
| [`DeviceLoginOptions`](../../../packages/permits/src/login/device.ts) | |
| [`LoginCredentialWriter`](../../../packages/permits/src/login/token.ts) | The credential resource supplies this write capability without exposing token values in results. |
| [`LoginFlow`](../../../packages/permits/src/login/flow.ts) | |
| [`LoginIssuerMetadata`](../../../packages/permits/src/login/flow.ts) | Public metadata discovered from the configured issuer. |
| [`LoginOptions`](../../../packages/permits/src/login.ts) | |
| [`LoginReceipt`](../../../packages/permits/src/login/token.ts) | |
| [`LoginTerminal`](../../../packages/permits/src/login/flow.ts) | |
| [`LogoutCredentialStore`](../../../packages/permits/src/login/logout.ts) | Narrow credential store contract required by `logout`. |
| [`LogoutOptions`](../../../packages/permits/src/login/logout.ts) | |
| [`SelectLoginFlowOptions`](../../../packages/permits/src/login/flow.ts) | |

## `@ontrails/permits/testing`

### `@ontrails/permits/testing` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createPermitForTrail`](../../../packages/permits/src/testing.ts) | `createPermitForTrail(trail): Permit \| undefined` | Create a test permit matching a trail's permit requirement. |
| [`createTestPermit`](../../../packages/permits/src/testing.ts) | `createTestPermit(options?): Permit` | Create a synthetic test permit with exactly the declared scopes. |
