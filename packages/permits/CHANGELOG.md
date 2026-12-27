# @ontrails/permits

## 0.10.0

### Minor Changes

- [`d3d6fc8`](https://github.com/outfitter-dev/trails/commit/d3d6fc8698e931d9a5ca469ff219ba5152d9115c): Breaking: the CLI no longer takes a permit from `createContext`. The permit is discarded with one warning, and the rest of the context still applies. A CLI host passes its permit or token in the new `launchCredentials` option instead, and `@ontrails/commander` also accepts `assertedKinds`. `auth status` reports that identity with the new source `launch`. A credential presented with no verifier is now an `AuthError` with code `no_permit_resolver` on every surface; the CLI and in-process HTTP routes returned a `ValidationError` before. `@ontrails/permits` exports `withoutSeededPermit`, which surfaces use to drop a seeded permit. See `docs/migration/permit-identity.md`.
- [`375ec6e`](https://github.com/outfitter-dev/trails/commit/375ec6e456634ae0076dea4ba93aafb3a202169e): Add `createStoredCredentialSource`, which reads the profile's stored credential by its exact issuer, client and audience, refreshes it through the issuer's token endpoint before it expires (single-flight, keeping an unrotated refresh token), and re-stores it. Signed out is anonymous rather than an error. A credential that has expired and cannot be refreshed returns a `PermitError` naming the app's login command.
- [`ef9e52a`](https://github.com/outfitter-dev/trails/commit/ef9e52ab042208a5316bbefbae1529be1cb2ef9e): Add `readLaunchCredentials`, `reconcileLaunchPermit`, `hasLaunchCredentials` and the `LaunchCredentials` type to `@ontrails/permits`, so that every stdio host reads its permit and token the same way. The MCP names `readMcpLaunchCredentials` and `McpLaunchCredentials` stay and now refer to them. The Warden rule `asserted-permit-beside-network-surface` also recognizes `readLaunchCredentials`.

### Patch Changes

- [`3e39999`](https://github.com/outfitter-dev/trails/commit/3e39999d4ae07f5b8c315a1c6d3afdf77626ac68): Add doc comments to the exports of the remaining packages that had none, and to `AssertionError` in `@ontrails/core`, so editors and the API reference describe them.
- [`84ab2b2`](https://github.com/outfitter-dev/trails/commit/84ab2b2808addab2d312d792a12add7c40fedbd2): Correct the package READMEs against the code: examples that no longer compiled, commands missing their required permit, and stale lists of options, exports and dependencies. New apps from `trails create` now name RPC as a surface that ships, and show the full `trails add trail` command instead of a script that only printed help.
- [`e27c92e`](https://github.com/outfitter-dev/trails/commit/e27c92e817d46b00a61bcb37cf266e0bf8afde58): Say in the HTTP README that every Trails package needs Bun 1.4.0 or newer, and use braces around the guard clauses in the permits README so that the example passes the lint rules of a new app.
- [`0d6c06d`](https://github.com/outfitter-dev/trails/commit/0d6c06d8969a941c7826d8dfa3f8afd4963d084f): `auth.logout` reports `partial` when the issuer revoked the access token and refresh token revocation did not succeed. It reported `local_only`, beside `accessRevoked: true`. The receipt's message and the CLI's sign-out line name the refresh token as the one that was not revoked.
- [`d4e07c0`](https://github.com/outfitter-dev/trails/commit/d4e07c032d3418cd643be65db48edaee56560b63): Say what each package is for in its npm description, and name the family it belongs to.
- [`dc4d81a`](https://github.com/outfitter-dev/trails/commit/dc4d81a931c76bff24c4efbe577f9db336e94174): The package README is now a reference for adapters, permit fields, network credential rules, login runtimes and credential storage. Requiring a permit, supplying one on each surface and testing a refusal moved to the Permits guide, and accepting tokens from an identity provider and adding login to a CLI moved to the Sign-in guide.
- [`28d1632`](https://github.com/outfitter-dev/trails/commit/28d16324d5bb89d0dd9af29ac888f47c8efdce3a): Test protected trails with `scenario()`, and suggest only permits the host accepts.

  - `scenario()` gives each step a fixture permit with the scopes its trail declares, as `testExamples` does. Pass `{ permit }` after the steps to run them as one caller, or set `permit` on a step. Composed trails run with the step's permit, or with what a layer changed it to.
  - A CLI refusal suggests `--permit` only when the command has the flag and the host's policy allows it, and `--token` when only a token works. `CliCommand.grantFlags` reports this to other CLI adapters.
  - A refused or malformed `launchCredentials` value on an MCP server is named by its option instead of by a CLI flag. `reconcilePermit` takes `tokenLabel`, so that a refusal suggests a token only where the host takes one.
  - `permit.orphanScopeDetection` reports a scope that looks like a misspelling, such as `peak:wirte`, and no longer reports every scope that one trail uses.
  - `permit.destroyWithoutPermit` says so when a trail declares `permit: 'public'`.
- [`4b1f641`](https://github.com/outfitter-dev/trails/commit/4b1f6413e9813363df76fcdf1b530b4f595c06df): Documentation only: the `reconcilePermit` comment now states that a credential presented with no verifier fails with `AuthError` (`no_permit_resolver`) on every posture.
- [`a0dd9e1`](https://github.com/outfitter-dev/trails/commit/a0dd9e192854f3dcae42946dfa506f01c35e23c8): Document where each surface gets its identity: which credential a caller presents, and which hosts may supply their own through `launchCredentials`.
- [`34b8862`](https://github.com/outfitter-dev/trails/commit/34b886265dc8263a0d6efb926d41383a27197a14): Format the code examples in the package READMEs the way the repository formats its source. The examples do the same thing as before.
- [`22266c7`](https://github.com/outfitter-dev/trails/commit/22266c79b00914459a40d327145ecf0ef96328f9): Package READMEs link to the surface guides for naming, flags, output and resource rules instead of repeating them. The permits README now holds the rules for credentials on network surfaces, and the CLI examples that build commands by hand pass `onResult`, so they print output and exit with the right code.

## 0.9.0

No changes in this release.

## 0.8.0

### Minor Changes

- [`a8d7020`](https://github.com/outfitter-dev/trails/commit/a8d7020f6d328718bf9a7ad0205046a0797feb91): Derive `<app> login` and `<app> logout` CLI shortcuts by default for remote-login apps while preserving `auth.login` and `auth.logout` trail identity, add `surfaceOverlay({ cliShortcuts: false })` and option-level opt-out shared across CLI derivation, Topography, Wayfinder, and Warden, and update `cli-command-route-coherence` guidance for shortcut clashes.
- [`2f893fd`](https://github.com/outfitter-dev/trails/commit/2f893fde77379a6ed474682d5840456014ba0106): Add the CLI-only `auth.logout` factory trail (`logout` in `@ontrails/permits/login`, `authLogoutHostResource`, and `authLogoutReceiptSchema`) to discover issuer `revocation_endpoint` metadata, revoke stored tokens where advertised, clear local credentials regardless, and report whether provider revocation occurred.
- [`95642c3`](https://github.com/outfitter-dev/trails/commit/95642c3f80211dc31ac03d5d208e1563a9109254): Add the CLI-only `auth.status` factory trail to `authLogin` along with `inspectAuthStatus`, `createAuthStatusHost`, `authStatusHostResource`, and `authStatusOutputSchema` to report the active credential source (`login`, `environment`, `flag`, or `workload`), safe metadata without printing tokens, and the active credentials store (including 0600 file fallback and cleanup diagnostics). Wire `auth.status-host` and default CLI `--token` resolution for `authLogin` trails in `@ontrails/cli`.
- [`194f370`](https://github.com/outfitter-dev/trails/commit/194f370c7da13a6c54d31029f4da3ef6191319f7): Add `createStaticBearerAdapter` for timing-safe static Bearer token verification, non-OAuth HTTP Bearer gating (`bearerAuth`) in `@ontrails/mcp/fetch`, and `@ontrails/mcp/bun` (`createApp`, `surface`) with `/health` wiring and graceful `drainResources()` shutdown.

## 0.7.0

### Minor Changes

- [`eeee154`](https://github.com/outfitter-dev/trails/commit/eeee154362b2c46700704fcfd457b728a91ae7b9): Contribute a canonical `auth.login` trail from static app auth configuration, with an injectable local interaction port and safe receipt output. Carry explicit `allowedSurfaces` availability through shared derivation and stored facts so CLI-only trails stay unavailable through HTTP, MCP, RPC and library exports, including expanded app bindings. Preserve historical `surfaces` hints and make survey, parity and governance readers honor effective availability.

  Resolve CLI aliases against the same available trails in runtime and stored facts. Cloudflare Worker resource selection respects HTTP and MCP availability while retaining resources reached through composition.
- [`07ac605`](https://github.com/outfitter-dev/trails/commit/07ac605d87a3205967108c367bb90939793f3666): Add a CLI credentials resource with Bun keychain storage, an isolated test mock, and an atomic private-file fallback for positively unavailable keychain services. Isolate entries by issuer, client and audience, redact storage failures, and expose config-selected adapter ownership through `@ontrails/permits/credentials`.
- [`793c41e`](https://github.com/outfitter-dev/trails/commit/793c41ead33d2eb64366dd1fbee1154c4076db70): Add device authorization with one public approval prompt, issuer-paced polling, slow-down and timeout backoff, expiry and cancellation. Export a login dispatcher that honors explicit device mode and terminal capabilities while retaining issuer and client-registration checks. Device codes and tokens remain outside login output.
- [`c8532b0`](https://github.com/outfitter-dev/trails/commit/c8532b0c891b6b757e1e7cbd86129931927cc9d5): Add a public native browser login runtime with S256 PKCE and loopback callbacks. Resolve the issuer, registered client, target resource and terminal capabilities from one auth-resource configuration, and persist credentials through an injected writer keyed by issuer, client and audience. Keep token values out of login receipts and errors.

## 0.6.0

No changes in this release.

## 0.5.0

### Minor Changes

- [`d364eb0`](https://github.com/outfitter-dev/trails/commit/d364eb044a1487edda3e05efd140d4ddafe030c0): Expose shared protected-resource metadata and authorization challenge derivation for surface adapters. Render selected-operation authorization from the existing credential admission result, preserving exact scope checks and keeping application failures outside the challenge boundary.

## 0.4.1

No changes in this release.

## 0.4.0

### Patch Changes

- [`539dbbd`](https://github.com/outfitter-dev/trails/commit/539dbbdda40b081151a553cbc3d345a54a12ed34): Warn when a composing trail omits scopes required by reachable composed trails, including public intermediates and live historical forks. Expose the finding through Warden's existing permit-governance rule without changing runtime enforcement.

## 0.3.0

### Minor Changes

- [`dffba59`](https://github.com/outfitter-dev/trails/commit/dffba590dc569d1af8e93fe449ee8be8aa6d689e): Add a token-callback adapter and shared nullable credential boundary for opaque lookup, preserving strict Bearer-helper behavior. Normalize API-key and raw Authorization candidates for configured HTTP policies, including public trails and requests without Bearer credentials. Resolvers must handle optional credentials and return errors for selected invalid credentials or lookup misses. The JWT adapter rejects malformed presented Bearer and selected empty tokens instead of treating them as absent.
- [`dffba59`](https://github.com/outfitter-dev/trails/commit/dffba590dc569d1af8e93fe449ee8be8aa6d689e): Require explicitly authored actor evidence on execution permits, retain optional issuer and finite millisecond expiry, and derive collision-free issuer-qualified subject keys. This is a breaking 0.x shape migration: custom adapters, contexts and inline CLI permits must supply `actors`, including `[]` when no acting party is known.

  Retain validated JWT attester, expiry and current-first actor chains without inventing actor namespaces or trusting caller provenance. Preserve full permits at existing authentication boundaries and update test factories and generated permit commands.

  Carry identity evidence through traces, queries and OTel output. Upgrade version-2 developer trace stores without deleting records; preserve unknown historical actors separately from known empty chains. See the permit identity migration guide for compatibility details.

  The RPC conformance suite's shared writer permit now carries `actors: []`, so hosts running `createRpcConformanceCases` need no change.
- [`3866198`](https://github.com/outfitter-dev/trails/commit/3866198b00af9a6b8b49f74808854828b2fc4b97): Add the shared permit reconciliation. `BasePermit` gains optional `admission` evidence (`{ kind: 'verified' | 'asserted' | 'synthetic', by }`) validated by `permitAdmissionSchema`. `@ontrails/permits` exports `reconcilePermit`, the one reconciliation every surface calls with its credential candidates and posture: conflicts are a `ValidationError`, a presented credential with no verifier is a `ValidationError` in process and an `AuthError` (`no_permit_resolver`) on the network, asserted kinds are refused on the network and admitted in process only under an `AssertedKindsPolicy` derived from the topo (allowed with no `auth` resource, denied once one exists) or declared explicitly with a `maxScopes` ceiling, and admitted permits carry `admission` with an unverified actor chain for asserted kinds.

  The CLI's `--permit`, `--token` and `--dev-permit` reconciliation now runs through it, so `@ontrails/cli` depends on `@ontrails/permits` and `deriveCliCommands` accepts `assertedKinds`. Behavior change: an app whose topo declares an `auth` resource now refuses `--permit` and `--dev-permit` unless it passes `assertedKinds: { allow: true, ... }` from its own config; apps without an auth resource are unchanged. Permits admitted through the CLI carry `admission`.
- [`0593d5b`](https://github.com/outfitter-dev/trails/commit/0593d5b1b7ef6c73515123d718b9338a75cc2de5): Add issuer-backed JWT verification through OIDC discovery or explicit JWKS
  endpoints using native WebCrypto for RS256, ES256 and EdDSA. Share bounded public
  key caches across adapter instances, refresh rotated key IDs, enforce issuer,
  audience and expiration, and reject unsupported sender-constrained tokens.
  Existing secret-backed HS256 configuration remains supported.

  Correct the preexisting shared expiration boundary: HS256 and issuer-backed tokens
  are now rejected when expiration equals the current time minus clock tolerance.
  Secret-backed issuer/audience checks and the remaining supported configuration
  semantics are preserved.

## 0.2.5

No changes in this release.

## 0.2.4

No changes in this release.

## 0.2.3

No changes in this release.

## 0.2.2

No changes in this release.

## 0.2.1

### Patch Changes

- [`d785a07`](https://github.com/outfitter-dev/trails/commit/d785a07b458899a7da14999e9b7856b8a7446e66): Align current installation examples with the 0.2.1 scaffold correction and keep Homebrew version checks explicit while preserving the 0.2.0 repair guidance.
- [`fdef61f`](https://github.com/outfitter-dev/trails/commit/fdef61feeef9b2250d537640db147cb9a9e484bd): Update package installation guidance to reflect the verified npm and Homebrew 0.2.0 release, with the published CLI scaffold repair linked from its README.

## 0.2.0

### Patch Changes

- [`664e8bb`](https://github.com/outfitter-dev/trails/commit/664e8bb049e61f1d47cec1dd246606707af5d1a8): Point public installation examples at exact approved 0.2.0 versions and distinguish the prepared source release from pending npm publication.
- [`b3ddf91`](https://github.com/outfitter-dev/trails/commit/b3ddf918ada8211f44983512e2bbdfbc5b66d722): Prepare the first normal Trails release at `0.2.0` on `latest`, replacing the unpublished 1.0.0 source release. The target advances the original `0.1.0` source minor, which was never published under the current package names. Public packages remain in lockstep. Update consumer installation guidance and provide a temporary manifest bridge for old 1.0 beta sources. Published beta versions remain unchanged; minor 0.x releases may carry documented breaking changes.

  The `1.0.0` section retained below records an unpublished preparation, not an npm release. Its accumulated changes are included in `0.2.0`; the section remains as source history alongside the published beta entries.

## 1.0.0

### Major Changes

- [`200bece`](https://github.com/outfitter-dev/trails/commit/200bece897d79af9029492d7cbbe400cf9e4d25c): BREAKING: rename auth connector vocabulary to adapter.

  This stays on the current `1.0.0-beta` prerelease line: the package is part of
  the fixed `@ontrails/*` beta group, so beta-breaking API renames advance the
  next beta rather than opening a stable-major release line.

  - `AuthConnector` -> `AuthAdapter`
  - `authConnectorSchema` -> `authAdapterSchema`
  - `JwtConnectorOptions` -> `JwtAdapterOptions`
  - `createJwtConnector` -> `createJwtAdapter`
  - auth resource config discriminant `{ connector: 'jwt' | 'none' }` -> `{ adapter: 'jwt' | 'none' }`

  The `@ontrails/permits/jwt` subpath is unchanged. The internal `connectors/`
  source directory becomes `adapters/`. See
  `docs/migration/connector-to-adapter.md` for the full rename map.

  The Trails CLI package updates its generated auth-resource configuration to use
  the new `adapter` discriminant.

### Minor Changes

- [`73622ae`](https://github.com/outfitter-dev/trails/commit/73622aec93125756d589af3e056d252bdb91169e): Thread `ResourceSpec.config` through the built-in auth resource. Resource config schemas that accept `undefined` now receive their parsed default when config values are omitted, and `authResource` can materialize the no-op or JWT adapter from typed config while preserving existing mock and override paths.
- [`6944147`](https://github.com/outfitter-dev/trails/commit/694414712949a1107235684a2492ac982ed39a20): Complete trifecta for config, permits, and tracker (formerly tracks)

  - **config**: Add `configResource`, `config.trail`, and `config.workspace` trails with full `defineConfig`, `resolve`, `describe`, `explain`, `doctor`, and code generation support
  - **permits**: Add `authResource` and `auth.verify` trail for runtime authorization checks
  - **tracing**: Rename tracks to tracing; add `tracingResource` and `tracing.status` trail for structured signal tracking
  - **cli**: Fix build flag handling and improve bootstrap scaffolding
  - **testing**: Expand test context helpers and example-based testing utilities
  - **core/mcp/http**: Internal alignment for resource and composition updates

- [`69057e9`](https://github.com/outfitter-dev/trails/commit/69057e9348006b2b70c9f6237572a5aa8de3ee1f): Add hierarchical CLI command trees and structured input, enforce established-only topo exports across surfaces, move developer topo and tracing state onto shared `trails.db` with pins and maintenance flows, and ship schema-derived stores through `@ontrails/store` and its Drizzle runtime.
- [`4b8d13b`](https://github.com/outfitter-dev/trails/commit/4b8d13b6bbac0de4e78bcb0ea0aae6cf06638f1e): **BREAKING:** Remove the deprecated `AuthCredentials` alias from the permits public API.

  Use `PermitExtractionInput` instead. See `docs/migration/trailhead-to-surface.md` for the full migration map.

- [`5adb995`](https://github.com/outfitter-dev/trails/commit/5adb99551c2dda6190d46cce7f60bb08d63c99aa): Complete the v1 hard cutover from the authored `blaze` field to
  `implementation` across trail contracts, surface projections, tests, examples,
  and public source-analysis helpers. Existing applications must rename authored
  trail behavior fields and direct trail-object access before upgrading.
- [`66056ac`](https://github.com/outfitter-dev/trails/commit/66056ac3325e513519bc788e4bf27ccba202ddb0): **BREAKING:** TRL-475 drops user-facing exports of `authLayer`, `autoIterateLayer`, and `dateShortcutsLayer`. Breaking change for any app still wiring these layers manually.

  Migration:

  - **`autoIterateLayer`** — remove from `blaze`/`run`/`surface` options. The CLI surface now derives the `--all` flag and multi-page collection automatically from any trail whose output matches the pagination pattern (`items`, `hasMore`, `nextCursor`). See TRL-469.
  - **`dateShortcutsLayer`** — remove from `blaze`/`run`/`surface` options. The CLI surface now expands `since`/`until` shortcut strings (`today`, `yesterday`, `7d`, `30d`, `this-week`, `this-month`) automatically from input schema shape. See TRL-470.
  - **`authLayer`** — remove from `blaze`/`run`/`surface` options. Permit scope enforcement is intrinsic to `executeTrail` (`enforcePermitRequirement` runs before resource creation and layer composition). The compatibility shim was already a no-op.

  The `Layer` type, `composeLayers`, and canonical per-call `executeTrail({ layers })` option remain available; only the legacy layer exports were removed.

- [`fde5516`](https://github.com/outfitter-dev/trails/commit/fde5516ad396faa718936b10ff658b3ade3383b9): Trail-native vocabulary cutover. Breaking API field renames across all packages:

  - Trail spec: `run:` → `blaze:`, `follow:` → `crosses:`, `services:` → `resources:`, `metadata:` → `meta:`, `emits:` → `fires:`
  - Runtime: `ctx.follow()` → `ctx.cross()`, `ctx.emit()` → `ctx.fire()`, `ctx.signal` (abort) → `ctx.abortSignal`
  - Entry points: `trailhead(app)` → `surface(app)`
  - Package rename: `@ontrails/crumbs` / `@ontrails/tracker` → `@ontrails/tracing`
  - Wrapper types: retired gate/middleware vocabulary in favor of `Layer` and `layers`
  - Package taxonomy: retired connector vocabulary in favor of adapters

### Patch Changes

- [`3e5c0fc`](https://github.com/outfitter-dev/trails/commit/3e5c0fc1f2db8fae130782d167cd6b7bb141f4e5): Export shared diagnostic base types from core and align governance diagnostic
  severity vocabulary across adapter checks, permits, and Warden.
- [`199304e`](https://github.com/outfitter-dev/trails/commit/199304ec8d46dff22d65c81a5c8a9dd2d037bfa9): Harden JWT permit validation by requiring `exp` by default, validating the
  header algorithm allowlist before signature verification, and enforcing finite
  clock skew for `exp` and `nbf` checks.
- [`e4beec9`](https://github.com/outfitter-dev/trails/commit/e4beec9e756dbd44b333a26215ea03d50eafd7e7): Document `@ontrails/permits/jwt` as the canonical JWT adapter import while keeping root JWT re-exports as intentional convenience exports.
- [`88a6a62`](https://github.com/outfitter-dev/trails/commit/88a6a62a9e9e230ca6d368fa78dc3ece6c816204): Complete the v1 classification-first cutover from projection/project vocabulary
  to derive/derived for contract-owned fact production and render/rendered for
  surface presentation. Public type, helper, rule, relation, and report names move
  without compatibility aliases; ordinary repository/project nouns remain
  explicit preserves or structured review inventory.
- [`b1fbe57`](https://github.com/outfitter-dev/trails/commit/b1fbe574e6f44d1fecb5e3a000270955c0a77b7b): Publish Bun-validated package tarballs through an npm trusted-publishing adapter
  binding, add exact repository metadata for each public workspace package, and
  correct the native Bun release descriptor to its pack-only runtime boundary.
- [`5d88104`](https://github.com/outfitter-dev/trails/commit/5d88104c6c269e2ef1e92ba3b9e09a410df10c7b): Polish Trails blaze terminology across package docs and Warden guidance.
- [`99523f2`](https://github.com/outfitter-dev/trails/commit/99523f2a67e92091781165b6c847252b910554e2): Clean up resource context naming in shipped source and examples so resource
  factories consistently use resource vocabulary.

## 1.0.0-beta.50

## 1.0.0-beta.49

## 1.0.0-beta.48

## 1.0.0-beta.47

## 1.0.0-beta.46

## 1.0.0-beta.45

## 1.0.0-beta.44

### Patch Changes

- [`b1fbe57`](https://github.com/outfitter-dev/trails/commit/b1fbe574e6f44d1fecb5e3a000270955c0a77b7b): Publish Bun-validated package tarballs through an npm trusted-publishing adapter
  binding, add exact repository metadata for each public workspace package, and
  correct the native Bun release descriptor to its pack-only runtime boundary.

## 1.0.0-beta.43

### Patch Changes

- [`88a6a62`](https://github.com/outfitter-dev/trails/commit/88a6a62a9e9e230ca6d368fa78dc3ece6c816204): Complete the v1 classification-first cutover from projection/project vocabulary
  to derive/derived for contract-owned fact production and render/rendered for
  surface presentation. Public type, helper, rule, relation, and report names move
  without compatibility aliases; ordinary repository/project nouns remain
  explicit preserves or structured review inventory.

## 1.0.0-beta.42

## 1.0.0-beta.41

## 1.0.0-beta.40

### Minor Changes

- [`5adb995`](https://github.com/outfitter-dev/trails/commit/5adb99551c2dda6190d46cce7f60bb08d63c99aa): Complete the v1 hard cutover from the authored `blaze` field to
  `implementation` across trail contracts, surface projections, tests, examples,
  and public source-analysis helpers. Existing applications must rename authored
  trail behavior fields and direct trail-object access before upgrading.

## 1.0.0-beta.39

## 1.0.0-beta.38

## 1.0.0-beta.37

## 1.0.0-beta.36

## 1.0.0-beta.35

## 1.0.0-beta.34

## 1.0.0-beta.33

## 1.0.0-beta.32

### Patch Changes

- 3e5c0fc: Export shared diagnostic base types from core and align governance diagnostic
  severity vocabulary across adapter checks, permits, and Warden.
- Updated dependencies [3e5c0fc]
- Updated dependencies [f3c4fef]
- Updated dependencies [cb0a9d8]
- Updated dependencies [21c6dda]
- Updated dependencies [fe72b84]
  - @ontrails/core@1.0.0-beta.32

## 1.0.0-beta.31

### Patch Changes

- Updated dependencies [4cd5d4e]
- Updated dependencies [38907cc]
  - @ontrails/core@1.0.0-beta.31

## 1.0.0-beta.30

### Patch Changes

- @ontrails/core@1.0.0-beta.30

## 1.0.0-beta.29

### Patch Changes

- @ontrails/core@1.0.0-beta.29

## 1.0.0-beta.28

### Patch Changes

- @ontrails/core@1.0.0-beta.28

## 1.0.0-beta.27

### Patch Changes

- @ontrails/core@1.0.0-beta.27

## 1.0.0-beta.26

### Patch Changes

- Updated dependencies [1307568]
- Updated dependencies [371d19e]
  - @ontrails/core@1.0.0-beta.26

## 1.0.0-beta.25

### Patch Changes

- Updated dependencies [c36aca9]
- Updated dependencies [3befcf1]
- Updated dependencies [a4f9cf6]
- Updated dependencies [9bcf34e]
  - @ontrails/core@1.0.0-beta.25

## 1.0.0-beta.24

### Patch Changes

- @ontrails/core@1.0.0-beta.24

## 1.0.0-beta.23

### Patch Changes

- @ontrails/core@1.0.0-beta.23

## 1.0.0-beta.22

### Patch Changes

- @ontrails/core@1.0.0-beta.22

## 1.0.0-beta.21

### Patch Changes

- 99523f2: Clean up resource context naming in shipped source and examples so resource
  factories consistently use resource vocabulary.
- Updated dependencies [99523f2]
  - @ontrails/core@1.0.0-beta.21

## 1.0.0-beta.20

### Patch Changes

- Updated dependencies [851a2a3]
  - @ontrails/core@1.0.0-beta.20

## 1.0.0-beta.19

### Patch Changes

- 5d88104: Polish Trails blaze terminology across package docs and Warden guidance.
- Updated dependencies [e41c382]
- Updated dependencies [1eb5bdc]
- Updated dependencies [f8d80b9]
- Updated dependencies [846a597]
- Updated dependencies [223aaad]
- Updated dependencies [3125f4d]
- Updated dependencies [2494dc6]
- Updated dependencies [2d53717]
- Updated dependencies [16cb740]
- Updated dependencies [8894ecb]
- Updated dependencies [fdf7ec9]
- Updated dependencies [d76be13]
- Updated dependencies [84f56a5]
- Updated dependencies [431b04c]
- Updated dependencies [5d88104]
- Updated dependencies [f04a9ef]
  - @ontrails/core@1.0.0-beta.19

## 1.0.0-beta.18

### Patch Changes

- @ontrails/core@1.0.0-beta.18

## 1.0.0-beta.17

### Patch Changes

- Updated dependencies [3dc8254]
  - @ontrails/core@1.0.0-beta.17

## 1.0.0-beta.16

### Major Changes

- 200bece: BREAKING: rename auth connector vocabulary to adapter.

  This stays on the current `1.0.0-beta` prerelease line: the package is part of
  the fixed `@ontrails/*` beta group, so beta-breaking API renames advance the
  next beta rather than opening a stable-major release line.

  - `AuthConnector` -> `AuthAdapter`
  - `authConnectorSchema` -> `authAdapterSchema`
  - `JwtConnectorOptions` -> `JwtAdapterOptions`
  - `createJwtConnector` -> `createJwtAdapter`
  - auth resource config discriminant `{ connector: 'jwt' | 'none' }` -> `{ adapter: 'jwt' | 'none' }`

  The `@ontrails/permits/jwt` subpath is unchanged. The internal `connectors/`
  source directory becomes `adapters/`. See
  `docs/migration/connector-to-adapter.md` for the full rename map.

  The Trails CLI package updates its generated auth-resource configuration to use
  the new `adapter` discriminant.

### Minor Changes

- 73622ae: Thread `ResourceSpec.config` through the built-in auth resource. Resource config schemas that accept `undefined` now receive their parsed default when config values are omitted, and `authResource` can materialize the no-op or JWT adapter from typed config while preserving existing mock and override paths.
- 4b8d13b: **BREAKING:** Remove the deprecated `AuthCredentials` alias from the permits public API.

  Use `PermitExtractionInput` instead. See `docs/migration/trailhead-to-surface.md` for the full migration map.

- 66056ac: **BREAKING:** TRL-475 drops user-facing exports of `authLayer`, `autoIterateLayer`, and `dateShortcutsLayer`. Breaking change for any app still wiring these layers manually.

  Migration:

  - **`autoIterateLayer`** — remove from `blaze`/`run`/`surface` options. The CLI surface now derives the `--all` flag and multi-page collection automatically from any trail whose output matches the pagination pattern (`items`, `hasMore`, `nextCursor`). See TRL-469.
  - **`dateShortcutsLayer`** — remove from `blaze`/`run`/`surface` options. The CLI surface now expands `since`/`until` shortcut strings (`today`, `yesterday`, `7d`, `30d`, `this-week`, `this-month`) automatically from input schema shape. See TRL-470.
  - **`authLayer`** — remove from `blaze`/`run`/`surface` options. Permit scope enforcement is intrinsic to `executeTrail` (`enforcePermitRequirement` runs before resource creation and layer composition). The compatibility shim was already a no-op.

  The `Layer` type, `composeLayers`, and canonical per-call `executeTrail({ layers })` option remain available; only the legacy layer exports were removed.

### Patch Changes

- 199304e: Harden JWT permit validation by requiring `exp` by default, validating the
  header algorithm allowlist before signature verification, and enforcing finite
  clock skew for `exp` and `nbf` checks.
- e4beec9: Document `@ontrails/permits/jwt` as the canonical JWT adapter import while keeping root JWT re-exports as intentional convenience exports.
- Updated dependencies [73622ae]
- Updated dependencies [6300f70]
- Updated dependencies [d172013]
- Updated dependencies [c3fc5c3]
- Updated dependencies [20d7a5c]
- Updated dependencies [be5fb46]
- Updated dependencies [e898cc4]
- Updated dependencies [3395234]
- Updated dependencies [bcdc484]
- Updated dependencies [331e3a9]
- Updated dependencies [4399fdb]
- Updated dependencies [4b8d13b]
- Updated dependencies [112b9f2]
- Updated dependencies [893025e]
- Updated dependencies [eec5e9d]
- Updated dependencies [ebd4434]
- Updated dependencies [863d473]
- Updated dependencies [344f2f7]
- Updated dependencies [26f9ffd]
- Updated dependencies [10eae9a]
- Updated dependencies [22c6c06]
  - @ontrails/core@1.0.0-beta.16

## 1.0.0-beta.15

### Patch Changes

- Updated dependencies [4ad6b25]
  - @ontrails/core@1.0.0-beta.15

## 1.0.0-beta.14

### Minor Changes

- 69057e9: Add hierarchical CLI command trees and structured input, enforce established-only topo exports across trailheads, move developer topo and tracker state onto shared `trails.db` with pins and maintenance flows, and ship schema-derived stores through `@ontrails/store` and its Drizzle runtime.

### Patch Changes

- Updated dependencies [69057e9]
  - @ontrails/core@1.0.0-beta.14

## 1.0.0-beta.13

### Minor Changes

- 6944147: Complete trifecta for config, permits, and tracker (formerly tracks)

  - **config**: Add `configProvision`, `configGate`, `config.trail`, and `config.workspace` trails with full `defineConfig`, `resolve`, `describe`, `explain`, `doctor`, and code generation support
  - **permits**: Add `authService` and `auth.verify` trail for runtime authorization checks
  - **tracker**: Rename tracks to tracker; add `trackerProvision` and `tracker.status` trail for structured signal tracking
  - **cli**: Fix build flag handling and improve bootstrap scaffolding
  - **testing**: Expand test context helpers and example-based testing utilities
  - **core/mcp/http**: Internal alignment for provision and composition updates

- Trail-native vocabulary cutover. Breaking API field renames across all packages:

  - Trail spec: `run:` → `blaze:`, `follow:` → `crosses:`, `services:` → `provisions:`, `metadata:` → `meta:`, `emits:` → `signals:`
  - Runtime: `ctx.follow()` → `ctx.cross()`, `ctx.emit()` → `ctx.signal()`, `ctx.signal` (abort) → `ctx.abortSignal`
  - Entry points: `blaze(app)` → `trailhead(app)`
  - Package rename: `@ontrails/crumbs` → `@ontrails/tracker`
  - Wrapper types: `Layer` → `Gate`, `layers`/`middleware` → `gates`
  - Transport: `surface` → `trailhead`, `adapter` → `connector`

### Patch Changes

- Updated dependencies [6944147]
- Updated dependencies
  - @ontrails/core@1.0.0-beta.13

## 1.0.0-beta.12

### Minor Changes

- Complete trifecta for config, permits, and tracker (formerly tracks)

  - **config**: Add `configProvision`, `config.gate`, `config.trail`, and `config.workspace` trails with full `defineConfig`, `resolve`, `describe`, `explain`, `doctor`, and code generation support
  - **permits**: Add `authProvision` and `auth.verify` trail for runtime authorization checks
  - **tracker**: Rename tracks to tracker; add `trackerProvision` and `tracker.status` trail for structured event tracking
  - **cli**: Fix build flag handling and improve bootstrap scaffolding
  - **testing**: Expand test context helpers and example-based testing utilities
  - **core/mcp/http**: Internal alignment for provision and composition updates

### Patch Changes

- Updated dependencies
  - @ontrails/core@1.0.0-beta.12
