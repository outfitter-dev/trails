# @ontrails/cloudflare

## 0.10.0

### Minor Changes

- [`20a5a3b`](https://github.com/outfitter-dev/trails/commit/20a5a3bdcdd5437d2e1119ed1320b88febb21362): The D1 store now creates an index for each field in a table's `indexes`, and `list()` uses it, so a filter on that field no longer reads the whole table. `renderD1SchemaSql()` includes the `CREATE INDEX` statements after each table. Fields whose stored value can differ from the parsed value, such as dates and fields with a default, get no index.

  An existing database keeps working without the indexes. To add them, copy the new `CREATE INDEX` lines into a migration. If a test compares your migration with the rendered SQL, it fails until you do.
- [`70484f8`](https://github.com/outfitter-dev/trails/commit/70484f8a1e4125a67f895e3f833a52dbaf212885): Add `trails deploy check`, which compares an app with a deploy provider before anything ships. It stops on a stale `trails.lock`, reports what the provider cannot run, and compares the provider's last build with the lock. The Cloudflare check names each binding, cron, queue consumer or secret the built Worker is missing. A blocking finding exits with code 1, and the command never builds or deploys.

  `@ontrails/deploy` exports the `DeployProvider` contract that an adapter implements, and `resolveDeployProvider`. `@ontrails/cloudflare` exports `cloudflareDeployProvider`, and its overlays carry it.

  `createCloudflareOverlay(host, { bindings })` records the Cloudflare binding of a portable resource, such as `kv('sessions')`. `@ontrails/cloudflare` now needs a stable `cf` 1.x, not a prerelease.
- [`865aa9b`](https://github.com/outfitter-dev/trails/commit/865aa9bf2e9c3920937ba1aeea8570730f6f2d70): Add `trails deploy`, which checks an app, builds it with the deploy provider's own tool, checks that build, and ships it. For Cloudflare it runs `cf build` and then `cf deploy --prebuilt`. A stale `trails.lock` or a fact the provider cannot run stops it before the build, and a build that lost a binding, trigger or secret is not shipped. `--dry-run` prints the commands without running them. When `cf` is not installed, the result lists the commands to run next.

  A `DeployProvider` now has an `engine` that names the provider's tool and its commands.

  The stale-lock error from `trails validate` and `trails deploy check` now names the contracts and overlays that changed.
- [`d651f7d`](https://github.com/outfitter-dev/trails/commit/d651f7dce91549386e829abdc109c5781e683863): A paginated list from `createCloudflareKvBinding` or `createCloudflareBlobBinding` can continue on another Worker instance. Pass the binding's name, as in `createCloudflareKvBinding(env['FLAGS'], { binding: 'FLAGS' })`. Without a name, a cursor still works only on the client that issued it, and the error now says how to fix that.

  The KV conformance cases accept keys in any order and short or empty pages. A fixture can supply `reopen` to check that cursors outlive the client that issued them.
- [`5cd5ff5`](https://github.com/outfitter-dev/trails/commit/5cd5ff5769697d64ebb5e84c3ec4397486e7220f): Breaking: `createMemoryR2()` keeps the trailing delimiter in `delimitedPrefixes`, as a real R2 bucket does: listing with `delimiter: '/'` returns `foo/`, not `foo`. Update tests that expect the prefix without the delimiter or append it themselves.
- [`5cd5ff5`](https://github.com/outfitter-dev/trails/commit/5cd5ff5769697d64ebb5e84c3ec4397486e7220f): Breaking: a missing or malformed native binding is reported as a server error. `createCloudflareKvBinding`, `createCloudflareBlobBinding`, and `createCloudflareQueueBinding` now throw `InternalError` instead of `ValidationError`, so an HTTP client gets a redacted 500 rather than a 400 with the internal message. If you catch `ValidationError` around these calls, catch `InternalError` instead. The native `cloudflareKv`, `cloudflareR2`, and `cloudflareQueue` resources already behaved this way.
- [`5cd5ff5`](https://github.com/outfitter-dev/trails/commit/5cd5ff5769697d64ebb5e84c3ec4397486e7220f): Breaking: a Queues batch that no eligible trail consumes is returned for retry and reported with `console.warn`. Before, the handler acknowledged the whole batch without running anything, so a consumer queue name that did not match its `queue()` source lost every message. Messages now follow the queue's retry and dead-letter configuration. If you consumed a queue only to discard its messages, add a trail for it or remove the consumer from the wrangler configuration.

### Patch Changes

- [`5cd5ff5`](https://github.com/outfitter-dev/trails/commit/5cd5ff5769697d64ebb5e84c3ec4397486e7220f): `z.date()` fields work in D1 stores. The store reads such rows back instead of failing on `get`, `list`, and `remove`, matches a date filter by time, and accepts generated `createdAt` and `updatedAt` declared as dates. Dates inside objects and arrays are covered; a date inside a union or a record is not.
- [`5cd5ff5`](https://github.com/outfitter-dev/trails/commit/5cd5ff5769697d64ebb5e84c3ec4397486e7220f): Update D1 store rows after the store schema changes. Before, adding a field with a default, removing a field, or reordering fields made every `upsert` of an existing row fail with a conflict or a repeated-concurrent-writes error, even with no other writer.
- [`c2180df`](https://github.com/outfitter-dev/trails/commit/c2180dfd9f094de19de3a926b94b3aed50ba8240): Add `@ontrails/deploy`, which records what an app needs from any deploy provider in `trails.lock`. Export `deployOverlay`, or `createDeployOverlay(host)` for an app that serves MCP or static assets, in `trailsOverlays`. `trails compile` then writes resources by role, triggers, host shape and secret names to `overlays.deploy`.

  Cloudflare native resources and the Drizzle and JSON file stores now carry a `role` field that this overlay reads. `createCloudflareOverlay(host, { secrets })` accepts the secret names of a resource whose config schema cannot be read, such as `authResource`; before, such an app could not compile the overlay.

  `overlays["deploy.cloudflare"]` now includes the resources a webhook source declares for `verify`, and what those and other declared resources depend on, which it left out before. An app that calls `registerEnvBinding` on its own resource can set the `role` field to have the binding rendered; the `cloudflare.service` metadata still works. The other facts do not change; run `trails compile` after upgrading.
- [`3e39999`](https://github.com/outfitter-dev/trails/commit/3e39999d4ae07f5b8c315a1c6d3afdf77626ac68): Add doc comments to the exports of the remaining packages that had none, and to `AssertionError` in `@ontrails/core`, so editors and the API reference describe them.
- [`84ab2b2`](https://github.com/outfitter-dev/trails/commit/84ab2b2808addab2d312d792a12add7c40fedbd2): Correct the package READMEs against the code: examples that no longer compiled, commands missing their required permit, and stale lists of options, exports and dependencies. New apps from `trails create` now name RPC as a surface that ships, and show the full `trails add trail` command instead of a script that only printed help.
- [`3b7e7fc`](https://github.com/outfitter-dev/trails/commit/3b7e7fc6b965a03ebeef3f1a637a09b27b4e3de8): New apps from `trails create` pin Oxlint 1.93.0. The other packages change only in formatting and in code that the newer lint rules asked to tidy, with no change in behavior.
- [`34b8862`](https://github.com/outfitter-dev/trails/commit/34b886265dc8263a0d6efb926d41383a27197a14): Format the code examples in the package READMEs the way the repository formats its source. The examples do the same thing as before.
- [`22266c7`](https://github.com/outfitter-dev/trails/commit/22266c79b00914459a40d327145ecf0ef96328f9): Package READMEs link to the surface guides for naming, flags, output and resource rules instead of repeating them. The permits README now holds the rules for credentials on network surfaces, and the CLI examples that build commands by hand pass `onResult`, so they print output and exit with the right code.

## 0.9.0

No changes in this release.

## 0.8.0

No changes in this release.

## 0.7.0

### Patch Changes

- [`eeee154`](https://github.com/outfitter-dev/trails/commit/eeee154362b2c46700704fcfd457b728a91ae7b9): Contribute a canonical `auth.login` trail from static app auth configuration, with an injectable local interaction port and safe receipt output. Carry explicit `allowedSurfaces` availability through shared derivation and stored facts so CLI-only trails stay unavailable through HTTP, MCP, RPC and library exports, including expanded app bindings. Preserve historical `surfaces` hints and make survey, parity and governance readers honor effective availability.

  Resolve CLI aliases against the same available trails in runtime and stored facts. Cloudflare Worker resource selection respects HTTP and MCP availability while retaining resources reached through composition.

## 0.6.0

### Minor Changes

- [`a9d8a7a`](https://github.com/outfitter-dev/trails/commit/a9d8a7aa2386891bc4c68f0ab3f2a7d2969ad20e): Move the Cloudflare overlay namespace to `deploy.cloudflare` and derive resource roles, queue consumers, required secret names, and shared MCP/assets host settings. Recompile existing apps to refresh their locks. Wayfinder accepts `cloudflare` as a deprecated alias for one minor release.

  Add a lock-reading helper for consumer-owned `cloudflare.config.ts` files, qualified through a native Node typecheck and mode-selected Cloudflare build. Preserve authored physical queue names and use the native KV provisioning shape.

## 0.5.0

### Minor Changes

- [`1be6ecf`](https://github.com/outfitter-dev/trails/commit/1be6ecf5dcb168e4d592d9e7fc6dfae048f8a96c): Add opt-in OAuth protected-resource metadata and Bearer challenges to HTTP surfaces, including Bun, Hono, and Cloudflare Workers.
- [`bda1e4c`](https://github.com/outfitter-dev/trails/commit/bda1e4cf928257e59c84b3534d4efaea192e6118): Pass request-local Worker bindings to HTTP permit resolvers so verification can use env configuration without creating a handler per request.

### Patch Changes

- [`3f477f8`](https://github.com/outfitter-dev/trails/commit/3f477f8b3e35d4689ddae7b89ab9634d6fbef527): Document remote JWT issuer discovery from Workers, required fetch compatibility flags, and a repeatable isolated smoke check.

## 0.4.1

No changes in this release.

## 0.4.0

### Minor Changes

- [`c3923df`](https://github.com/outfitter-dev/trails/commit/c3923df27542c2d08688cdf189cd297682ead8ee): Add a typed pure Workers host configuration and a structural MCP handler factory slot. Route one exact MCP pathname with env-resolved resources and shared context/config, reject inconsistent setup and HTTP collisions, and preserve existing HTTP and queue behavior. Real MCP transport integration and saved deploy path facts remain separate work.
- [`67e4003`](https://github.com/outfitter-dev/trails/commit/67e4003f89620e911bce091d909c7f88e44192b1): Add an optional HTTP dispatch-miss callback and Workers host.assets binding configuration. Unmatched HTTP method/path requests can delegate to the native assets binding without resolving trail resources. Matched trail responses, errors and the exact MCP endpoint remain terminal. Apps without assets configuration retain the standard HTTP 404. Saved deploy facts and generated front-router configuration remain separate work.

## 0.3.0

### Minor Changes

- [`9072e57`](https://github.com/outfitter-dev/trails/commit/9072e575ecac1519dd27af2c1fd0af157873e67f): Record cron triggers in the Cloudflare lock overlay. `cloudflareOverlay` now derives a `schedules` fact family next to `bindings`: one entry per core `schedule()` source with its normalized cron, source id, trail id, declared timezone when present, and the `utc-only` realization Cron Triggers impose. Apps that compile the overlay pick up the new facts on their next `trails compile`.
- [`ef1701b`](https://github.com/outfitter-dev/trails/commit/ef1701bf8ab186faad64f40b220d23e129740e3b): Add Cloudflare KV, R2 blob and Queue producer bindings for the portable role contracts through ordinary Worker resource overrides. Reuse the neutral public schemas, enforce client/prefix cursor scope, preserve native size/MIME, require an explicit bounded stream-write budget, and validate/snapshot complete JSON batches before native I/O. Preserve typed failures and map unknown native-operation failures to the existing retryable NetworkError boundary without automatic retries. Native resource APIs retain their behavior. Add runtime role peers and migration/deployment-binding guidance; durable target-locked/deploy facts remain separate work.

  The shared `createKvContractCases` suite gains a cursor-scope case: a valid list cursor used with another prefix or against another binding is refused, and the same binding and prefix continue from it.
- [`431462a`](https://github.com/outfitter-dev/trails/commit/431462a74eaa1604f60900bc0c572c81359ce5c1): Materialize core `schedule()` sources on Cloudflare Workers. `createWorkersHandler` now exports `scheduled(controller, env, ctx)` next to `fetch` and `queue`, matching `controller.cron` against the topo's normalized schedule crons and running each matching trail through the shared pipeline with activation provenance and the env bridge. `@ontrails/cloudflare/schedules` exports `createScheduledHandler` for custom Worker exports. Cron Triggers run in UTC only, so a schedule with any other timezone fails at materialization with a `ValidationError` carrying the `cloudflare_cron_utc_only` code instead of running on the wrong clock.
- [`9e1ad81`](https://github.com/outfitter-dev/trails/commit/9e1ad8159ee12920689c564158b44a284b906b62): Change D1 connections to require pre-applied schema by default: connectD1 and cloudflareD1 no longer create tables or seed data implicitly during request access. Add renderD1SchemaSql for deterministic create-only baseline SQL managed through Wrangler migrations. Existing apps must apply/adopt reviewed schema migrations before runtime use, or explicitly set autoCreate: true for development/test bootstrap. Runtime seed now requires that opt-in and otherwise throws ValidationError; in-memory fixtures/mockSeed retain their behavior. Preserve the resolved table prefix when adopting existing data. See the D1 migration guide for upgrade and baseline-adoption steps; IF NOT EXISTS is not schema validation or a data migration.
- [`26d5341`](https://github.com/outfitter-dev/trails/commit/26d5341f9e44e2c63b75c9c85865c48ee122fb34): HTTP network surfaces never inherit a `createContext` permit. `deriveHttpRoutes` gains `credentialPosture` (`host` by default for in-process callers; the Web Fetch kernel, `@ontrails/http/bun`, `@ontrails/hono` and `@ontrails/cloudflare/workers` always build on `network`). On the network posture identity enters only through `resolvePermit`: a seeded `createContext` permit is discarded at runtime with one diagnostic through the seed's logger, a presented credential (`Authorization`, `x-api-key`, `x-auth-token`) with no resolver answers an `AuthError` instead of absence, and a surface that exposes protected trails without a resolver is refused at build time with a `ValidationError` naming them.

  Migration: apps that seeded a permit through `createContext` on an HTTP host move that credential into a verifier passed as `resolvePermit` (for example a JWKS or opaque adapter from `@ontrails/permits`) and keep `createContext` for the logger, extensions and resources it seeds. `--dev-permit` is not a migration path for network surfaces.

### Patch Changes

- [`b226d8e`](https://github.com/outfitter-dev/trails/commit/b226d8eddf5ad98245a046a4e8ea9721418ee3a8): Reject Workers schedules whose day-of-week field is not a plain `*` with a `ValidationError` carrying `cloudflare_cron_weekday_unsupported`. Cloudflare uses 1=Sunday through 7=Saturday while core uses 0/7=Sunday and 1=Monday, so numeric weekdays, lists, ranges, and steps cannot safely share the same expression. Existing weekday-specific Workers schedules must be redesigned before materialization; named weekdays are not accepted by core.

## 0.2.5

No changes in this release.

## 0.2.4

No changes in this release.

## 0.2.3

No changes in this release.

## 0.2.2

No changes in this release.

## 0.2.1

No changes in this release.

## 0.2.0

### Patch Changes

- [`b3ddf91`](https://github.com/outfitter-dev/trails/commit/b3ddf918ada8211f44983512e2bbdfbc5b66d722): Prepare the first normal Trails release at `0.2.0` on `latest`, replacing the unpublished 1.0.0 source release. The target advances the original `0.1.0` source minor, which was never published under the current package names. Public packages remain in lockstep. Update consumer installation guidance and provide a temporary manifest bridge for old 1.0 beta sources. Published beta versions remain unchanged; minor 0.x releases may carry documented breaking changes.

  The `1.0.0` section retained below records an unpublished preparation, not an npm release. Its accumulated changes are included in `0.2.0`; the section remains as source history alongside the published beta entries.

## 1.0.0

### Minor Changes

- [`9874e0b`](https://github.com/outfitter-dev/trails/commit/9874e0bb034c0f98edeb19833d9d3519c2a07a4c): Add `@ontrails/cloudflare/d1`, an env-bound Cloudflare D1 store resource for `@ontrails/store` definitions. The new subpath exports `cloudflareD1` and `connectD1`, supports the backend-agnostic store accessor contract (`get`, `list`, `upsert`, `remove`), versioned-table optimistic concurrency, fixture/mock seeding, store-derived write signals, Miniflare-backed conformance tests, and Worker env-bridge integration.

  `@ontrails/core` and `@ontrails/store` no longer require the Bun global for signal fire ids or late-bound store signal tokens, so store definitions and store-derived signal emission work inside Worker modules. `@ontrails/warden` now treats `cloudflareD1` as a required Cloudflare public export with `@example` coverage.

- [`1e64ee7`](https://github.com/outfitter-dev/trails/commit/1e64ee7bc270901486c5bb51ac38bf045c924adc): Add first-class queue activation sources with `queue()` in `@ontrails/core`.
  Queue sources validate their runtime queue name and parse contract, project the
  queue name into durable topo facts, participate in activation input
  compatibility, and block established outputs when malformed.

  Add `@ontrails/cloudflare/queues` with `cloudflareQueue`, `createMemoryQueue`,
  and `createQueueHandler`. Cloudflare Workers now expose both `fetch` and
  `queue` entrypoints from `createWorkersHandler`, resolve env-bound resources for
  queue-activated trails, acknowledge successful/skipped/cancelled messages, and
  acknowledge traced non-retryable Trails errors so permanently invalid messages
  do not churn through the queue. Failures explicitly marked retryable enter
  Cloudflare's retry and DLQ flow, with rate-limit delays preserved.

  `@ontrails/warden` now treats queue activation sources as materialized and
  requires `cloudflareQueue` public export example coverage.

- [`4086b5b`](https://github.com/outfitter-dev/trails/commit/4086b5b2f01b24660924fd8b667523f38caaed29): Add `@ontrails/cloudflare/r2`, an env-bound Cloudflare R2 bucket resource with
  `cloudflareR2`, `createMemoryR2`, and `r2ObjectToBlobRef`. The resource
  materializes Worker `r2_buckets` bindings through the shared env bridge, records
  Cloudflare lock overlay facts, carries an in-memory object mock for
  configuration-free tests, and documents the supported object operations plus
  streaming/metadata boundaries.

  `@ontrails/warden` now treats `cloudflareR2` as a required Cloudflare public
  export with `@example` coverage.

- [`a105127`](https://github.com/outfitter-dev/trails/commit/a105127e5662ed9a6c245125f791fb0182da3f5e): Add the `@ontrails/cloudflare` adapter collection with its first two service subpaths. `@ontrails/cloudflare/workers` exports `createWorkersHandler`, a materializer producing the `{ fetch(request, env, ctx) }` Worker export on the shared HTTP fetch kernel, with an env bridge that re-resolves env-bound resources whenever a new Worker `env` arrives so no resource instance serves a request with a stale env. `@ontrails/cloudflare/kv` exports `cloudflareKv`, a resource definition wrapping a KV namespace binding (`get`/`put`/`delete`/`list` with TTL options) plus an in-memory `createMemoryKv` mock so `testAll` runs configuration-free.

  `@ontrails/core` now guards the default trail context fields: `requestId` falls back to `crypto.randomUUID()` when the `Bun` global is absent, and `cwd`/`env` fall back to `'/'`/`{}` when `process` is absent, so trail execution works on runtimes like Cloudflare Workers.

  `@ontrails/warden` registers the `@ontrails/cloudflare` public barrel in the repo-local `public-export-example-coverage` policy, requiring `@example` TSDoc coverage on `createWorkersHandler` and `cloudflareKv`.

- [`5adb995`](https://github.com/outfitter-dev/trails/commit/5adb99551c2dda6190d46cce7f60bb08d63c99aa): Complete the v1 hard cutover from the authored `blaze` field to
  `implementation` across trail contracts, surface projections, tests, examples,
  and public source-analysis helpers. Existing applications must rename authored
  trail behavior fields and direct trail-object access before upgrading.
- [`88a6a62`](https://github.com/outfitter-dev/trails/commit/88a6a62a9e9e230ca6d368fa78dc3ece6c816204): Complete the v1 classification-first cutover from projection/project vocabulary
  to derive/derived for contract-owned fact production and render/rendered for
  surface presentation. Public type, helper, rule, relation, and report names move
  without compatibility aliases; ordinary repository/project nouns remain
  explicit preserves or structured review inventory.
- [`cc169e2`](https://github.com/outfitter-dev/trails/commit/cc169e2a9b580036b0c6e4ce77d396db6a34f830): Add `cloudflareOverlay`, the first lock overlay overlay: it derives the app's env-bound resources into `overlays.cloudflare` (wrangler binding name per resource) when the app exports it via `trailsOverlays` and runs `trails compile`.

### Patch Changes

- [`6b75a46`](https://github.com/outfitter-dev/trails/commit/6b75a46ab6210237d306cceade833bf9ce6e7431): The core barrel is now execution-portable: no eager `bun:`/`node:` builtin imports remain on its module graph (TRL-1198). `trails-db`, workspace discovery, and path security load `bun:sqlite`, `node:fs`, `node:os`, and `node:path` lazily through `process.getBuiltinModule` at first use, and signal payload summaries plus per-project store keys use a pure SHA-256 (output-identical to `node:crypto`). A Worker bundle no longer needs a `bun:sqlite` stub plugin or the `nodejs_compat` flag to serve trails; the Cloudflare adapter's miniflare lane now bundles without externals and boots workerd without `nodejs_compat` as the structural regression gate, and its README stub instructions are replaced with the portable posture. Tooling helpers throw a clear `InternalError` naming the missing builtin when called on runtimes without it.
- [`b1fbe57`](https://github.com/outfitter-dev/trails/commit/b1fbe574e6f44d1fecb5e3a000270955c0a77b7b): Publish Bun-validated package tarballs through an npm trusted-publishing adapter
  binding, add exact repository metadata for each public workspace package, and
  correct the native Bun release descriptor to its pack-only runtime boundary.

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

### Minor Changes

- [`88a6a62`](https://github.com/outfitter-dev/trails/commit/88a6a62a9e9e230ca6d368fa78dc3ece6c816204): Complete the v1 classification-first cutover from projection/project vocabulary
  to derive/derived for contract-owned fact production and render/rendered for
  surface presentation. Public type, helper, rule, relation, and report names move
  without compatibility aliases; ordinary repository/project nouns remain
  explicit preserves or structured review inventory.

## 1.0.0-beta.42

## 1.0.0-beta.41

## 1.0.0-beta.40

### Minor Changes

- [`9874e0b`](https://github.com/outfitter-dev/trails/commit/9874e0bb034c0f98edeb19833d9d3519c2a07a4c): Add `@ontrails/cloudflare/d1`, an env-bound Cloudflare D1 store resource for `@ontrails/store` definitions. The new subpath exports `cloudflareD1` and `connectD1`, supports the backend-agnostic store accessor contract (`get`, `list`, `upsert`, `remove`), versioned-table optimistic concurrency, fixture/mock seeding, store-derived write signals, Miniflare-backed conformance tests, and Worker env-bridge integration.

  `@ontrails/core` and `@ontrails/store` no longer require the Bun global for signal fire ids or late-bound store signal tokens, so store definitions and store-derived signal emission work inside Worker modules. `@ontrails/warden` now treats `cloudflareD1` as a required Cloudflare public export with `@example` coverage.

- [`1e64ee7`](https://github.com/outfitter-dev/trails/commit/1e64ee7bc270901486c5bb51ac38bf045c924adc): Add first-class queue activation sources with `queue()` in `@ontrails/core`.
  Queue sources validate their runtime queue name and parse contract, project the
  queue name into durable topo facts, participate in activation input
  compatibility, and block established outputs when malformed.

  Add `@ontrails/cloudflare/queues` with `cloudflareQueue`, `createMemoryQueue`,
  and `createQueueHandler`. Cloudflare Workers now expose both `fetch` and
  `queue` entrypoints from `createWorkersHandler`, resolve env-bound resources for
  queue-activated trails, acknowledge successful/skipped/cancelled messages, and
  acknowledge traced non-retryable Trails errors so permanently invalid messages
  do not churn through the queue. Failures explicitly marked retryable enter
  Cloudflare's retry and DLQ flow, with rate-limit delays preserved.

  `@ontrails/warden` now treats queue activation sources as materialized and
  requires `cloudflareQueue` public export example coverage.

- [`4086b5b`](https://github.com/outfitter-dev/trails/commit/4086b5b2f01b24660924fd8b667523f38caaed29): Add `@ontrails/cloudflare/r2`, an env-bound Cloudflare R2 bucket resource with
  `cloudflareR2`, `createMemoryR2`, and `r2ObjectToBlobRef`. The resource
  materializes Worker `r2_buckets` bindings through the shared env bridge, records
  Cloudflare lock overlay facts, carries an in-memory object mock for
  configuration-free tests, and documents the supported object operations plus
  streaming/metadata boundaries.

  `@ontrails/warden` now treats `cloudflareR2` as a required Cloudflare public
  export with `@example` coverage.

- [`5adb995`](https://github.com/outfitter-dev/trails/commit/5adb99551c2dda6190d46cce7f60bb08d63c99aa): Complete the v1 hard cutover from the authored `blaze` field to
  `implementation` across trail contracts, surface projections, tests, examples,
  and public source-analysis helpers. Existing applications must rename authored
  trail behavior fields and direct trail-object access before upgrading.

## 1.0.0-beta.39

### Minor Changes

- [`cc169e2`](https://github.com/outfitter-dev/trails/commit/cc169e2a9b580036b0c6e4ce77d396db6a34f830): Add `cloudflareOverlay`, the first lock overlay overlay: it derives the app's env-bound resources into `overlays.cloudflare` (wrangler binding name per resource) when the app exports it via `trailsOverlays` and runs `trails compile`.

### Patch Changes

- [`6b75a46`](https://github.com/outfitter-dev/trails/commit/6b75a46ab6210237d306cceade833bf9ce6e7431): The core barrel is now execution-portable: no eager `bun:`/`node:` builtin imports remain on its module graph (TRL-1198). `trails-db`, workspace discovery, and path security load `bun:sqlite`, `node:fs`, `node:os`, and `node:path` lazily through `process.getBuiltinModule` at first use, and signal payload summaries plus per-project store keys use a pure SHA-256 (output-identical to `node:crypto`). A Worker bundle no longer needs a `bun:sqlite` stub plugin or the `nodejs_compat` flag to serve trails; the Cloudflare adapter's miniflare lane now bundles without externals and boots workerd without `nodejs_compat` as the structural regression gate, and its README stub instructions are replaced with the portable posture. Tooling helpers throw a clear `InternalError` naming the missing builtin when called on runtimes without it.

## 1.0.0-beta.38

### Minor Changes

- [`a105127`](https://github.com/outfitter-dev/trails/commit/a105127e5662ed9a6c245125f791fb0182da3f5e): Add the `@ontrails/cloudflare` adapter collection with its first two service subpaths. `@ontrails/cloudflare/workers` exports `createWorkersHandler`, a materializer producing the `{ fetch(request, env, ctx) }` Worker export on the shared HTTP fetch kernel, with an env bridge that re-resolves env-bound resources whenever a new Worker `env` arrives so no resource instance serves a request with a stale env. `@ontrails/cloudflare/kv` exports `cloudflareKv`, a resource definition wrapping a KV namespace binding (`get`/`put`/`delete`/`list` with TTL options) plus an in-memory `createMemoryKv` mock so `testAll` runs configuration-free.

  `@ontrails/core` now guards the default trail context fields: `requestId` falls back to `crypto.randomUUID()` when the `Bun` global is absent, and `cwd`/`env` fall back to `'/'`/`{}` when `process` is absent, so trail execution works on runtimes like Cloudflare Workers.

  `@ontrails/warden` registers the `@ontrails/cloudflare` public barrel in the repo-local `public-export-example-coverage` policy, requiring `@example` TSDoc coverage on `createWorkersHandler` and `cloudflareKv`.
