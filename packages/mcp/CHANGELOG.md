# @ontrails/mcp

## 0.10.0

### Minor Changes

- [`2e81d7d`](https://github.com/outfitter-dev/trails/commit/2e81d7dd9f387f7151161cf0b55bb36cba17e8e4): Ask for a dry run on every surface. HTTP takes a `dryRun=true` query parameter and answers with an `x-trails-dry-run: true` header. MCP takes a `dryRun` argument and answers with `_meta['ontrails/dryRun']`. The library takes `{ dryRun: true }` as a second argument, which generated packages accept too. The typed client takes `{ dryRun: true }` as a call option, and remote commands show `--dry-run`. OpenAPI and MCP tool schemas list the option only on trails that write or destroy and support dry run. Asked for anywhere else, it is refused instead of ignored.

  Regenerate typed clients and library packages to use the option. The client checks the generated contract before sending, and returns an error saying the write may have happened when the server does not confirm the dry run. `fetchTransport` supports it, and `webSocketTransport` refuses it for now. `@ontrails/http/protocol` exports the parameter and header names for callers that must not load the server. `@ontrails/core` exports `trailDeclaresInputField`, which tells a surface whether the selected trail version has an input field of a given name.

  Breaking: HTTP and MCP read `dryRun` themselves. An HTTP request whose `dryRun` query parameter is not exactly `true` or `false`, or an MCP call whose `dryRun` argument is not a boolean, now fails. A trail whose own input has a `dryRun` field, on the object or any union branch, keeps it over MCP, and over HTTP when it reads input from the query. A call that selects an older version follows that version's input, on the CLI too. An MCP trailhead takes `dryRun` inside `input` and refuses it beside it.
- [`6f4c058`](https://github.com/outfitter-dev/trails/commit/6f4c05872b36a983c1b526196451e805cb935dfb): An HTTP response returns the caller's `X-Request-ID`, so a client can match the two. This covers successes, failures and unknown routes on `createFetchHandler`, the Bun host and Cloudflare Workers, and every trail route on Hono.

  Two settings that never did anything are removed:

  - `surfaceOverlay()` rejects `http` and `ws` bindings. No surface rendered them. Remove those keys, then run `trails compile`.
  - An MCP trailhead no longer takes `descriptionStableThrough`, and Warden no longer asks for it. Nothing compared it with the trailhead's members. Remove the field.
- [`237a121`](https://github.com/outfitter-dev/trails/commit/237a1213b0b3a722e098502be0382ac72b545c4c): A `BlobRef` with an `audio/*` MIME type is now an MCP `audio` content item with `data` and `mimeType`. It was an embedded `resource` before. A client that read sound files from `content[].resource.blob` should read `content[].data` instead. A client on protocol version `2024-11-05`, which has no audio content, still gets the embedded `resource`. Images and other files are unchanged.

  The error for an unknown resource now carries the requested `uri` in its `data`, beside `category`, `name` and `retryable`.
- [`8959856`](https://github.com/outfitter-dev/trails/commit/89598563aeb6adaa98f76a93b1966b37d3617ecf): Resolve the `surfaces` overlay's `mcp` bindings before the surface's filters, so a filter no longer changes what a binding means.

  A server that uses `include`, `exclude` or `intent` now starts when those filters remove every trail behind a group or synonym. The entry is left out. Before, the build failed with `resolves to no trails`, although `trails compile` had accepted the same overlay.

  **Breaking:** overlay mistakes are reported even when a filter hides them. A server fails to build when two groups share a trail, when a binding takes the name of another tool, or when a string binding matches more than one trail, whether or not that server exposes the trails involved. Fix the binding in the overlay. A call-site `trailheads` map still replaces the overlay's groups, and synonyms are then checked against the tools that map produces.
- [`d3d6fc8`](https://github.com/outfitter-dev/trails/commit/d3d6fc8698e931d9a5ca469ff219ba5152d9115c): Breaking: an MCP surface no longer takes a permit from `createContext` on any posture. The permit is discarded with one warning, and the rest of the context still applies. A stdio host passes its permit or token in `launchCredentials` instead. `createMcpHarness` and the surface parity runner deliver fixture permits the same way, so those permits now carry `asserted` admission. See `docs/migration/permit-identity.md`.
- [`f4d5128`](https://github.com/outfitter-dev/trails/commit/f4d51282162a259f40bb5021e95f64cb9fe53de1): MCP servers can serve graph facts by address. `mcpResources.graph` now takes `{ kinds, trail, input }` and offers `trails://<kind>/<id>`, with `?view=contract` and `?include=…`, plus `trails://graph/overview`. Each read runs the trail you name, which must be one of the server's own read tools, so it has the same permit, layers and output as the tool. `resources/templates/list` advertises the kinds.

  The operator server uses this for every Wayfinder kind and reads the saved `trails.lock` of the project it runs in. `trails wayfind --kind <kind> <id>` now accepts an ID with a slash, such as `@acme/db`, instead of taking it for a file path.

  Breaking:

  - `mcpResources.examples` and `graph: true` are gone, and so are the `trails://examples/<trailId>` resources, which were on by default. A trail's examples are in its tool's `_meta["ontrails/examples"]`. A trailhead tool now carries the examples of its member trails there too. Remove `examples` from your options. To keep addressable trail facts, name a trail that reads them.
  - `trails://trail/<trailId>` on the operator server describes trails of your project instead of the operator's own trails.
  - `buildMcpResources(graph, tools, config)` is now `buildMcpResources(tools, config)`, and its result has `templates`.
  - `MCP_EXAMPLES_RESOURCE_PREFIX` and `MCP_TRAIL_RESOURCE_PREFIX` are gone. `MCP_GRAPH_OVERVIEW_RESOURCE_URI` is new.
- [`e7efac6`](https://github.com/outfitter-dev/trails/commit/e7efac66bee84c8f56640d1fa7ea229333304abc): Progress reports follow the protocol. The `message` of a `ctx.progress` event now reaches the MCP client, and an unknown `total` is left out where it was sent as `0`. `start` and `complete` events use their own `current` and `total`, and an event that would repeat or lower the value is not sent, because MCP requires it to rise. Without numbers, they count up from 0, so a call that reports several phases keeps moving.

  `McpExtra.sendProgress` now takes `(current, total?, message?)`. If you supply your own, accept a missing `total`.

  `createMcpHarness` passes the same reports to `extra.sendProgress`, including those without a `total`.
- [`2c12a02`](https://github.com/outfitter-dev/trails/commit/2c12a023ea7175b75e69d63eed512c1db884692a): Accept the CLI permit vocabulary on stdio MCP. `readMcpLaunchCredentials` reads `--permit`, `--dev-permit` and `--token` (plus a host-named token environment variable) from a launch, and the new `launchCredentials` and `assertedKinds` options reconcile them once through the shared `reconcilePermit` on the `in-process` posture. A token is verified through `resolvePermit`; `--permit` and `--dev-permit` are asserted kinds admitted only under the asserted-kinds policy. A request's own verified identity still wins. The `network` posture refuses launch credentials at build time.
- [`4f9653f`](https://github.com/outfitter-dev/trails/commit/4f9653fda7edf8909119f976774a85d728d95b3f): Show callers which trail versions exist and which are deprecated. The `trailVersion` field in MCP tool schemas, HTTP routes and OpenAPI now names the live versions, marks the current one, and says what replaces a deprecated one. OpenAPI also describes the `X-Trail-Version` header.

  A call that selects a deprecated version still runs, and now says so. HTTP answers with `x-trails-deprecated: version=1, successor=3`. MCP adds `_meta['ontrails/deprecation']` with the version and the guidance the trail records. `HTTP_DEPRECATED_HEADER` and `MCP_TOOL_DEPRECATION_META_KEY` hold the names.

### Patch Changes

- [`d3d6fc8`](https://github.com/outfitter-dev/trails/commit/d3d6fc8698e931d9a5ca469ff219ba5152d9115c): Breaking: the CLI no longer takes a permit from `createContext`. The permit is discarded with one warning, and the rest of the context still applies. A CLI host passes its permit or token in the new `launchCredentials` option instead, and `@ontrails/commander` also accepts `assertedKinds`. `auth status` reports that identity with the new source `launch`. A credential presented with no verifier is now an `AuthError` with code `no_permit_resolver` on every surface; the CLI and in-process HTTP routes returned a `ValidationError` before. `@ontrails/permits` exports `withoutSeededPermit`, which surfaces use to drop a seeded permit. See `docs/migration/permit-identity.md`.
- [`124bd99`](https://github.com/outfitter-dev/trails/commit/124bd991fa97d3463106abe7f2e830fd82315e22): Add doc comments to exports that had none, including `topo`, `executeTrail`, `Layer`, `schedule` and `webhook`. Editors now show a description for them.
- [`3e39999`](https://github.com/outfitter-dev/trails/commit/3e39999d4ae07f5b8c315a1c6d3afdf77626ac68): Add doc comments to the exports of the remaining packages that had none, and to `AssertionError` in `@ontrails/core`, so editors and the API reference describe them.
- [`db8e5d6`](https://github.com/outfitter-dev/trails/commit/db8e5d6d9b7e2958442881c9300968520e614b40): Package READMEs and Warden rule guidance point at the current documentation pages, such as `docs/guides/testing.md` and `docs/concepts/architecture.md`.
- [`84ab2b2`](https://github.com/outfitter-dev/trails/commit/84ab2b2808addab2d312d792a12add7c40fedbd2): Correct the package READMEs against the code: examples that no longer compiled, commands missing their required permit, and stale lists of options, exports and dependencies. New apps from `trails create` now name RPC as a surface that ships, and show the full `trails add trail` command instead of a script that only printed help.
- [`5001f45`](https://github.com/outfitter-dev/trails/commit/5001f4538944da30a179a7255e55a36896b21721): Name the file, field or ID at fault in command errors that used to be vague, wrong or hidden behind `Internal error`.

  - `trails run peak.show '{"id":"rainier"}'` passes `id` to `peak.show`. When a payload field named `app`, `module`, `rootDir` or `input` could belong to either trail, the command stops and shows the `{"input":{…}}` form. Hosts can do the same for their own commands with the new `adaptStructuredInput` option of `deriveCliCommands()` and `createProgram()`.
  - `Topo validation failed with 2 issue(s)` and `Established topo validation failed with 1 draft issue(s)` now list the issues in the message. Code that compares the whole message must change; `getTopoDiagnostics()` is unaffected.
  - A missing `--input` file, a malformed `launchCredentials.permit` and a `trails.lock` with Git conflict markers are reported as a `ValidationError` that says what to do next. `launchCredentials.permit` may omit `actors`, as `--permit` can.
  - Unreadable or unsupported saved graphs fail `wayfind` queries and `trails diff` with `ValidationError` (exit code 1) instead of `DerivationError` or `InternalError` (exit code 8), so the message reaches the caller.
  - `trails draft promote` returns `NotFoundError` with the draft IDs that exist when `--from-id` matches none.
  - Validation details name the field and no longer repeat the error message, and `--quiet` help describes what the flag does on every command.
- [`7327e0c`](https://github.com/outfitter-dev/trails/commit/7327e0cffc6c5164168356c8e27bbcc59ddb4e73): MCP tool and resource requests now resolve presented credentials through `reconcilePermit` from `@ontrails/permits`, the reconciliation the CLI and HTTP surfaces already call. A permit returned by `resolvePermit` now carries `admission: { kind: 'verified', by: 'resolvePermit' }`, so traces and ceilings see the same admission evidence on every surface. Other behavior is unchanged: a host-supplied permit is still trusted on the host posture, a bearer with no resolver is still refused with `no_permit_resolver` on the network posture and still ignored on the host posture, and `resolveMcpPermit` accepts an optional `graph`.
- [`39a14ec`](https://github.com/outfitter-dev/trails/commit/39a14ecc7600340c71b2cbf6c669eb461e498154): An MCP tool's `outputSchema` now accepts the output of every live version of its trail, so official clients no longer reject the result of an older `trailVersion`.
- [`d4e07c0`](https://github.com/outfitter-dev/trails/commit/d4e07c032d3418cd643be65db48edaee56560b63): Say what each package is for in its npm description, and name the family it belongs to.
- [`28d1632`](https://github.com/outfitter-dev/trails/commit/28d16324d5bb89d0dd9af29ac888f47c8efdce3a): Test protected trails with `scenario()`, and suggest only permits the host accepts.

  - `scenario()` gives each step a fixture permit with the scopes its trail declares, as `testExamples` does. Pass `{ permit }` after the steps to run them as one caller, or set `permit` on a step. Composed trails run with the step's permit, or with what a layer changed it to.
  - A CLI refusal suggests `--permit` only when the command has the flag and the host's policy allows it, and `--token` when only a token works. `CliCommand.grantFlags` reports this to other CLI adapters.
  - A refused or malformed `launchCredentials` value on an MCP server is named by its option instead of by a CLI flag. `reconcilePermit` takes `tokenLabel`, so that a refusal suggests a token only where the host takes one.
  - `permit.orphanScopeDetection` reports a scope that looks like a misspelling, such as `peak:wirte`, and no longer reports every scope that one trail uses.
  - `permit.destroyWithoutPermit` says so when a trail declares `permit: 'public'`.
- [`34b8862`](https://github.com/outfitter-dev/trails/commit/34b886265dc8263a0d6efb926d41383a27197a14): Format the code examples in the package READMEs the way the repository formats its source. The examples do the same thing as before.
- [`ef9e52a`](https://github.com/outfitter-dev/trails/commit/ef9e52ab042208a5316bbefbae1529be1cb2ef9e): Add `readLaunchCredentials`, `reconcileLaunchPermit`, `hasLaunchCredentials` and the `LaunchCredentials` type to `@ontrails/permits`, so that every stdio host reads its permit and token the same way. The MCP names `readMcpLaunchCredentials` and `McpLaunchCredentials` stay and now refer to them. The Warden rule `asserted-permit-beside-network-surface` also recognizes `readLaunchCredentials`.
- [`315cb40`](https://github.com/outfitter-dev/trails/commit/315cb40dffb948b82feecedab62d35cde11072d4): Correct the README introductions: MCP is a surface, and `@ontrails/hono` is the Hono adapter for the HTTP surface.
- [`22266c7`](https://github.com/outfitter-dev/trails/commit/22266c79b00914459a40d327145ecf0ef96328f9): Package READMEs link to the surface guides for naming, flags, output and resource rules instead of repeating them. The permits README now holds the rules for credentials on network surfaces, and the CLI examples that build commands by hand pass `onResult`, so they print output and exit with the right code.
- [`c478410`](https://github.com/outfitter-dev/trails/commit/c478410b1e6d0b61dc0fa82c2a1a2fa554b93c8a): Remove internal re-exports that nothing used. The public entry points export the same names as before.

## 0.9.0

### Minor Changes

- [`d0343ef`](https://github.com/outfitter-dev/trails/commit/d0343ef9be8dd03f088817616aedb2c5ba3b4840): Add custom MCP capability advertisement, lifecycle hooks, typed server notification handles, and an explicit stdio discovery opt-out.
- [`2498e38`](https://github.com/outfitter-dev/trails/commit/2498e38677ca54a891bf73a97b82b9c4e3a90254): Graduate surface parity into a four-surface contract gate. `testSurfaceParity()` now keeps authored examples as its behavioral suite and separately generates bounded requests from the schemas advertised by the public CLI, MCP, HTTP, and RPC entrypoints, catching advertised shapes that runtime validation rejects. CLI probes exercise positional arguments and ordinary flags before falling back to structured JSON. Independent write and destroy probes are visibly skipped unless disposable tests explicitly enable generated non-read inputs, and strict permit checks require both advertisement and a permission-category denial. Expose `resolveMcpPermit` for custom hosts and use it in the harness to enforce the same credential policy as real tools, including rejection of malformed credentials and unverified network bearers. The MCP harness now negotiates the modern repository protocol baseline and exposes protocol-backed `listTools()` and `close()` methods alongside `callTool()`. Add `assertResourcesDrained()` for bounded framework-cache lifecycle checks that report teardown failures and hangs, with an optional application-owned census for handles outside the resource cache.

## 0.8.0

### Minor Changes

- [`194f370`](https://github.com/outfitter-dev/trails/commit/194f370c7da13a6c54d31029f4da3ef6191319f7): Add `createStaticBearerAdapter` for timing-safe static Bearer token verification, non-OAuth HTTP Bearer gating (`bearerAuth`) in `@ontrails/mcp/fetch`, and `@ontrails/mcp/bun` (`createApp`, `surface`) with `/health` wiring and graceful `drainResources()` shutdown.

## 0.7.0

### Patch Changes

- [`eeee154`](https://github.com/outfitter-dev/trails/commit/eeee154362b2c46700704fcfd457b728a91ae7b9): Contribute a canonical `auth.login` trail from static app auth configuration, with an injectable local interaction port and safe receipt output. Carry explicit `allowedSurfaces` availability through shared derivation and stored facts so CLI-only trails stay unavailable through HTTP, MCP, RPC and library exports, including expanded app bindings. Preserve historical `surfaces` hints and make survey, parity and governance readers honor effective availability.

  Resolve CLI aliases against the same available trails in runtime and stored facts. Cloudflare Worker resource selection respects HTTP and MCP availability while retaining resources reached through composition.

## 0.6.0

### Minor Changes

- [`2468ad2`](https://github.com/outfitter-dev/trails/commit/2468ad20d590da4b14ca49ad49366f33401a2d92): Add opt-in OAuth protected-resource discovery and HTTP 401/403 Bearer challenges to the MCP fetch entry. Shared permit admission checks the called trail’s scopes before execution, preserves anonymous public tools, and reuses one verification per request across both protocol eras.

## 0.5.0

### Patch Changes

- [`428c9ff`](https://github.com/outfitter-dev/trails/commit/428c9ff2a49a249091ff4e2a2ea474953e0d4452): Preserve authored numeric bounds, integer checks, string lengths and patterns, and array lengths in MCP input discovery using an opt-in JSON Schema conversion. Other converter callers retain their existing rendering.

## 0.4.1

No changes in this release.

## 0.4.0

### Minor Changes

- [`b767357`](https://github.com/outfitter-dev/trails/commit/b767357eb73fa7cbf8744c23557f57f0e890204d): Preserve raw non-object output values and schemas on modern MCP connections while keeping legacy `{ data: ... }` rendering and the standalone `deriveMcpTools()` API compatible. Select tool and trailhead output schemas after protocol negotiation, and expose matching schemas through the surface-map resource.

## 0.3.0

### Minor Changes

- [`c2b11a4`](https://github.com/outfitter-dev/trails/commit/c2b11a4c5d61648471da1d9e919007b3d32960b3): Correct the default JSON-RPC `not_found` code from `-32601` (method not found) to `-32001`. Clients matching the previous numeric code must update or use the error category; HTTP status and CLI exit mappings are unchanged.

  Export the shared JSON-RPC error data shape and public rendering helper from core, with a method-specific override for MCP `resources/read`. Unknown MCP resources retain protocol code `-32602` and now include `data.category`, `data.name`, and `data.retryable`. Trail failures remain `isError` tool results with shared metadata and public redaction.
- [`01361a6`](https://github.com/outfitter-dev/trails/commit/01361a6e1fca0c6445633e4428b973598a87b815): Network MCP surfaces never inherit a `createContext` permit. `deriveMcpTools` and the server options gain `credentialPosture`; `@ontrails/mcp/fetch` always builds on the `network` posture, where identity enters only through `resolvePermit`: a seeded `createContext` permit is discarded at runtime (one diagnostic names the migration) for tools and resource reads, `extra.permit` is ignored, a presented bearer with no resolver is an `AuthError` instead of absence, and a handler that exposes protected trails without a resolver is refused at build time with a `ValidationError` naming them. The stdio `host` posture is unchanged.

  Migration: apps that seeded a permit through `createContext` on a network host move that credential into a verifier passed as `resolvePermit` (for example a JWKS or opaque adapter from `@ontrails/permits`) and keep `createContext` for the logger, extensions and resources it seeds. `--dev-permit` is not a migration path for network surfaces.
- [`76661d3`](https://github.com/outfitter-dev/trails/commit/76661d3b888295c3a515885f695677f0b7c2a3db): Pass raw Authorization and best-effort Bearer candidates to configured MCP permit policies without requiring a successful Bearer parse. Share request permit resolution internally while preserving trusted host permit precedence and unconfigured parser behavior. Configured policies must distinguish absent credentials from selected invalid credentials; metadata and tool arguments are not synthesized into headers.
- [`4b5d5bb`](https://github.com/outfitter-dev/trails/commit/4b5d5bb56639cbbec48c3072792f0ddc9deb2cb0): Add the portable `@ontrails/mcp/fetch` entry with a shared server factory for modern MCP and legacy stateless HTTP. Validate the authoritative request URL, optional Host authority and explicit HTTP(S) Origin allowlist before SDK dispatch. Forward actual request Authorization and per-request metadata to the existing permit resolver without synthesizing SDK auth information. Keep stdio imports outside the portable entry. HTTP challenge integration and real client interoperability retain separate acceptance gates.
- [`7c8d396`](https://github.com/outfitter-dev/trails/commit/7c8d396923495ab6758bc78f75332053c86e39ae): Resolve MCP tool permits from each request's bearer credential and application `_meta`, and remove `sessionId` from `ResolveMcpPermitInput` and `McpExtra`. Protocol sessions no longer supply permit inputs. Custom resolvers must remove session-derived state and trace identifiers; application state belongs in explicit handles in trail input/output schemas.

  A configured resolver now runs even when no bearer token is present, allowing it to inspect untrusted metadata candidates or reject missing credentials according to the app's policy. Resolvers must handle absent bearer and metadata values and verify credentials before returning a permit. Explicit host-provided permits remain available for local stdio policy outside OAuth.

  This establishes the MCP tool and stdio seam. The separately implemented fetch host must supply the same per-request context before fetch-path acceptance is complete.
- [`7868df9`](https://github.com/outfitter-dev/trails/commit/7868df908f310a4e3ad3e60e8bb1bc934d4e816a): Resolve permits for every MCP resource list and read request, and add `authorizeResourceRead` over the verified permit and canonical resource descriptor. Permission denials omit listed resources and reject direct reads; credential and operational failures remain terminal. Resolvers now receive resource requests, including requests without bearer credentials, and must return absence only when no accepted credential was selected. Resource policy preserves trusted local-host permits after absence and never after a verification error. This does not establish the separate fetch-shaped MCP host or private tool discovery.
- [`72274ce`](https://github.com/outfitter-dev/trails/commit/72274ce04d4f45eb69b70df2857f26f100fba195): Migrate MCP stdio serving to the official SDK v2 and its protocol-aware `serveStdio` entry. Replace the `@modelcontextprotocol/sdk` peer with `@modelcontextprotocol/server ^2.4.0`. `surface(graph)` remains the stdio one-liner and supports modern 2026-07-28 and legacy connections.

  This is a documented 0.x break. Custom stdio hosts must change `await connectStdio(server)` to `const connection = await connectStdio(() => createServer(graph))` and close the returned connection handle. The factory must return a fresh server for SDK discovery and connection selection. Remove copied `transport: 'stdio'` properties; that documented option never existed.

  Non-image blob results now emit valid embedded binary resources with nested `resource: { uri, mimeType, blob }` instead of invalid flat resource entries. Non-image streams are read and buffered into base64. Custom consumers must use the nested resource shape. Structured trail output descriptors are unchanged. MCP content types now follow the SDK's discriminated content shapes.

  Session-permit API removal, the fetch-shaped handler, modern scalar/array output contract changes, and the temporary adopter migration skill have separate implementation gates.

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

- [`93607de`](https://github.com/outfitter-dev/trails/commit/93607deae7f5a6badb4fed40f9f6b7fef43c8b64): API simplification: unified trail model, intent enum, blaze, metadata.

  **BREAKING CHANGES:**

  - `hike()` removed — use `trail()` with optional `crosses: [...]` field
  - `follows` renamed to `crosses` (matching `ctx.cross()`)
  - `topo.hikes` removed — single `topo.trails` map
  - `kind: 'hike'` removed — everything is `kind: 'trail'`
  - `readOnly`/`destructive` booleans replaced by `intent: 'read' | 'write' | 'destroy'`
  - `implementation` field renamed to `blaze`
  - `markers` field renamed to `metadata`
  - `testHike` renamed to `testCrosses`, `HikeScenario` to `CrossScenario`
  - `surface()` now returns the surface handle (`Command` for CLI, `Server` for MCP)

### Minor Changes

- [`69057e9`](https://github.com/outfitter-dev/trails/commit/69057e9348006b2b70c9f6237572a5aa8de3ee1f): Add hierarchical CLI command trees and structured input, enforce established-only topo exports across surfaces, move developer topo and tracing state onto shared `trails.db` with pins and maintenance flows, and ship schema-derived stores through `@ontrails/store` and its Drizzle runtime.
- [`ebbf0c5`](https://github.com/outfitter-dev/trails/commit/ebbf0c538550429f92944ac2d196b6bc9ca00c4b): Consolidated improvements across all surface packages.

  **core**: Add `TrailResult<T>` utility type, `topo.ids()` and `topo.count` accessors, `dispatch()` for headless trail execution, and extract shared `executeTrail` pipeline used by CLI/MCP/HTTP.

  **http**: Detect route path collisions and return `Result` from `buildHttpRoutes()`, wire request `AbortSignal` through to trail context, and make write → POST mapping explicit in intent-to-method lookup.

  **mcp**: Return `Result` from `buildMcpTools()` on collision instead of throwing.

  **cli**: Verify exception catching via centralized `executeTrail`.

  **testing**: Follow context awareness improvements.

  **warden**: Refactor rules as composable trails with examples.

  **schema**: Error code and empty body fixes.

- [`39ecab9`](https://github.com/outfitter-dev/trails/commit/39ecab9940ad8255215c25b9db55047180828457): Bug fixes across all surface packages found via parallel Codex review.

  **core**: Fix Result.toJson false circular detection on DAGs, deserializeError subclass round-trip, topo cross-kind ID collisions, validateTopo multi-node cycle detection, error example input validation bypass, and deriveFields array type collapse.

  **cli**: Switch the CLI surface to parseAsync for proper async error handling, add boolean flag negation (--no-flag), and strict number parsing that rejects partial input.

  **mcp**: Align BlobRef with core (including ReadableStream support) and detect tool-name collisions after normalization.

  **testing**: Include trails in testContracts validation, with cross-context awareness.

  **warden**: Collect trail detour targets, validate detour refs in trail specs, and stop implementation-returns-result from walking into nested function bodies.

- [`f2a7857`](https://github.com/outfitter-dev/trails/commit/f2a785777ba9cb2d540c0fd79c80b43d4cb934d3): Initial v1 beta release of the Trails framework.

  - **@ontrails/core** — Result type, error taxonomy, trail/signal/topo, validateTopo, validateInput/Output, deriveFields, patterns, redaction, branded types, resilience
  - **@ontrails/cli** — CLI command model, flag derivation, output formatting
  - **@ontrails/mcp** — MCP surface, tool generation, annotations, progress bridge
  - **@ontrails/testing** — testAll, testExamples, testTrail, testCrosses, testContracts, testDetours, surface harnesses
  - **@ontrails/warden** — AST-based code convention rules via oxc-parser, drift detection, CI formatters
  - **@ontrails/topographer** — Surface map generation, hashing, semantic diffing, lock helpers

- [`5adb995`](https://github.com/outfitter-dev/trails/commit/5adb99551c2dda6190d46cce7f60bb08d63c99aa): Complete the v1 hard cutover from the authored `blaze` field to
  `implementation` across trail contracts, surface projections, tests, examples,
  and public source-analysis helpers. Existing applications must rename authored
  trail behavior fields and direct trail-object access before upgrading.
- [`88a6a62`](https://github.com/outfitter-dev/trails/commit/88a6a62a9e9e230ca6d368fa78dc3ece6c816204): Complete the v1 classification-first cutover from projection/project vocabulary
  to derive/derived for contract-owned fact production and render/rendered for
  surface presentation. Public type, helper, rule, relation, and report names move
  without compatibility aliases; ordinary repository/project nouns remain
  explicit preserves or structured review inventory.
- [`26f9ffd`](https://github.com/outfitter-dev/trails/commit/26f9ffd7f168fc3c45a1a57d5315902f41963a2e): Project typed-layer `input` schemas onto MCP and HTTP surfaces. Closes Phase 7. Lifts `collectAttachedTypedLayers` and `projectLayerFieldName` (collision-rename rule) into `@ontrails/core/internal/layer-projection` so all three surfaces share one source of truth. The CLI surface refactors to consume the lifted helpers (no behavior change). MCP merges layer fields into each tool's `inputSchema` and partitions inbound args at invocation time. HTTP merges layer fields into the route's request schema (query for reads, body for writes) and exposes new optional `HttpRouteDefinition.inputSchema` + `layerInputProjections` for surface adapters / OpenAPI generators. Collision rule matches TRL-473's: deterministic rename to a layer-prefixed camelCase name with the original captured in the routing table. Side fix: MCP and HTTP handlers now forward `topoLayers: graph.layers` + `surfaceLayers: layers` so topo-scope layers actually compose at runtime (previously the handlers used the deprecated `layers` alias and never read `graph.layers`).
- [`accb9ec`](https://github.com/outfitter-dev/trails/commit/accb9ec5929cb8aefba7c350c2ece3414e28e777): Add MCP surface facets, MCP resource projection for cold context, and deferred-loading metadata hints.
- [`fde5516`](https://github.com/outfitter-dev/trails/commit/fde5516ad396faa718936b10ff658b3ade3383b9): Trail-native vocabulary cutover. Breaking API field renames across all packages:

  - Trail spec: `run:` → `blaze:`, `follow:` → `crosses:`, `services:` → `resources:`, `metadata:` → `meta:`, `emits:` → `fires:`
  - Runtime: `ctx.follow()` → `ctx.cross()`, `ctx.emit()` → `ctx.fire()`, `ctx.signal` (abort) → `ctx.abortSignal`
  - Entry points: `trailhead(app)` → `surface(app)`
  - Package rename: `@ontrails/crumbs` / `@ontrails/tracker` → `@ontrails/tracing`
  - Wrapper types: retired gate/middleware vocabulary in favor of `Layer` and `layers`
  - Package taxonomy: retired connector vocabulary in favor of adapters

### Patch Changes

- [`e41c382`](https://github.com/outfitter-dev/trails/commit/e41c3829c2d692683b78c730e67fd5b17ac0ff4e): Document beta-channel install guidance in package and adapter README install snippets so consumers use explicit `@beta` (or pinned `1.0.0-beta.N`) tags instead of accidental `latest` resolution during the prerelease line. Adds the policy doc at `docs/releases/beta-channel-policy.md`, prints both `latest` and `beta` dist-tags in `bun run publish:registry-check`, and aligns plugin/skill install snippets.
- [`da6e2ca`](https://github.com/outfitter-dev/trails/commit/da6e2caeb06f150042148f10f03a6a9dae5648d1): Cleanup and hardening pass across all packages.

  **core**: Deduplicate `DispatchOptions` as type alias of `ExecuteTrailOptions`. Replace `TrailContext` index signature with typed `extensions` field for type safety. Deep-merge `extensions` in `executeTrail` context resolution. Remove unused surface-map type plus legacy `connectors.ts`, `health.ts`, and `job.ts` proof-of-concept files from the published package.

  **cli**: Remove vestigial `kind` checks from build. Run `validateTopo()` automatically in `surface()` with opt-out via `validate: false`.

  **http**: Remove vestigial `kind` checks from build. Run `validateTopo()` automatically in `surface()` with opt-out.

  **mcp**: Remove vestigial `kind` checks from build. Run `validateTopo()` automatically in `surface()` with opt-out.

  **warden**: Project-aware rule context preserved in trail wrappers.

- [`6944147`](https://github.com/outfitter-dev/trails/commit/694414712949a1107235684a2492ac982ed39a20): Complete trifecta for config, permits, and tracker (formerly tracks)

  - **config**: Add `configResource`, `config.trail`, and `config.workspace` trails with full `defineConfig`, `resolve`, `describe`, `explain`, `doctor`, and code generation support
  - **permits**: Add `authResource` and `auth.verify` trail for runtime authorization checks
  - **tracing**: Rename tracks to tracing; add `tracingResource` and `tracing.status` trail for structured signal tracking
  - **cli**: Fix build flag handling and improve bootstrap scaffolding
  - **testing**: Expand test context helpers and example-based testing utilities
  - **core/mcp/http**: Internal alignment for resource and composition updates

- [`1eb5bdc`](https://github.com/outfitter-dev/trails/commit/1eb5bdc06142d8886f3870801b2ef71a0c5f3844): Rename first-class trail composition from the `cross` API family to the `compose` family across core contracts, testing helpers, topo projections, Warden rules, CLI scaffolds, and docs. `composes`, `ctx.compose`, `composeInput`, and `Compose*` type names are now the public authoring vocabulary; topo persistence migrates legacy composition rows and graph keys forward.
- [`6300f70`](https://github.com/outfitter-dev/trails/commit/6300f709bb6dffc0e6cc82479fe8d0204c52bbba): Refresh source comments and test labels for retired connector terminology as adapter guardrails become strict.
- [`20d7a5c`](https://github.com/outfitter-dev/trails/commit/20d7a5c8e675fd3ecd8c29441bbd8a99b5c64ed0): Enforce the shared safe error projection policy for public error bodies, diagnostics, serialized payloads, and CLI stderr.
- [`7065b55`](https://github.com/outfitter-dev/trails/commit/7065b55568dced6df9f8687288842cdbbfd7f6e4): Fix two blocking bugs from real-world migration:

  - Published packages now resolve correctly (workspace:^ instead of workspace:\*)
  - Error forwarding works across different success types (Err no longer carries phantom T)

- [`42a87c1`](https://github.com/outfitter-dev/trails/commit/42a87c1b8691c2fad94ba45175b6eec0219f4594): Fix workspace dependency resolution in published packages. Now using bun publish
  which correctly replaces workspace:^ with actual version numbers.
- [`8638dae`](https://github.com/outfitter-dev/trails/commit/8638dae66b4003d311f3399b8b830e5b9434c774): Add a public API example for MCP `deriveAnnotations` annotation derivation.
- [`8638dae`](https://github.com/outfitter-dev/trails/commit/8638dae66b4003d311f3399b8b830e5b9434c774): Add public API examples for the MCP tool metadata keys.
- [`81373bc`](https://github.com/outfitter-dev/trails/commit/81373bc5e980bb06d56fb06af4f0986f72e318c7): Wave-2 MCP cutover to the app-authored `surfaces` overlay. The overlay's `mcp` bindings are now the authored, lockable default for the MCP surface: a list binding derives one grouped trailhead tool (member selection in `{ trail, input }`, member identity preserved in `{ trail, output }`, deterministic derived description), and a scalar binding derives an additional tool synonym whose MCP-safe name is published verbatim and must expand to exactly one trail. `deriveMcpTools`/`createServer` accept the new `overlays` option; `@ontrails/core` gains `expandMcpSurfaceBindings` and `deriveMcpTrailheadDescription`.

  The call-site `CreateServerOptions.trailheads` map survives as permanent override-in-context design, not a compatibility bridge: when both channels are present, the call-site map wins at runtime. Warden's new `trailhead-override-divergence` rule (warn) names both sides when a call-site map's binding names or member selectors diverge from the authored overlay default.

  Topographer now derives `graph.trailheads` from the overlay's `mcp` list bindings in both `deriveTopoGraph` and the store-side graph build, so trailhead facts flow from compiled locks into Wayfinder reads for the first time. The never-wired `DeriveTopoGraphOptions.trailheads` option and the `TopoGraphTrailheadDeclaration`/`TopoGraphTrailheadTrailSelector` types are removed — a beta-window hard cutover of an option no caller could reach; author the equivalent `mcp` list binding in `surfaceOverlay({ mcp })` instead.

- [`8638dae`](https://github.com/outfitter-dev/trails/commit/8638dae66b4003d311f3399b8b830e5b9434c774): Add a public API example for the MCP progress callback bridge.
- [`ee9f3ae`](https://github.com/outfitter-dev/trails/commit/ee9f3ae0c1f42e371bae6568c00bbdfccb4da677): Let Warden fix capabilities declare downstream scan targets and have Regrade
  honor those targets for Warden-backed term-rewrite classes.

  Dogfood the first safe facet-to-trailhead prose rewrite through project-local
  Warden rules and Regrade.

- [`00f7093`](https://github.com/outfitter-dev/trails/commit/00f7093132a50c49b7bc2dcf9eef98f9424fd2e0): Add resources as a first-class primitive.

  Resources make infrastructure dependencies declarative, injectable, and governable. Define a resource with `resource()`, declare it on a trail with `resources: [db]`, and access it with `db.from(ctx)` or `ctx.resource()`.

  **Core:** `resource()` factory, `ResourceSpec<T>`, `ResourceContext`, singleton resolution in `executeTrail`, in-flight creation dedup, `isResource` guard, `findDuplicateResourceId`, topo resource discovery and validation, `resources` field on trail specs.

  **Testing:** Auto-resolution of `mock` factories in `testAll`, `testExamples`, `testContracts`, and `testCrosses`. Explicit `resources` overrides with correct precedence (`explicit > ctx.extensions > auto-mock`). Resource mock propagation through cross graphs.

  **Warden:** `resource-declarations` rule validates `db.from(ctx)` and `ctx.resource()` usage matches declared `resources: [...]`. `resource-exists` rule validates declared resource IDs resolve in project context. Scope-aware AST walking skips nested function boundaries.

  **Surfaces:** Resource overrides thread through the CLI, MCP, and HTTP surfaces.

  **Introspection:** Survey and surface map outputs include resource graph. Topo exposes `.resources`, `.getResource()`, `.hasResource()`, `.listResources()`, `.resourceIds()`, `.resourceCount`.

  **Docs:** ADR-009 accepted. Unified resource guide, updated vocabulary, getting-started, architecture, and package READMEs.

- [`a9fdbc7`](https://github.com/outfitter-dev/trails/commit/a9fdbc7769be77e1ee63d89a4a25d17b9f29d8ed): Clarify surface accommodation doctrine in MCP surface facet metadata and Warden trail-fork coaching guidance.
- [`820b4ad`](https://github.com/outfitter-dev/trails/commit/820b4ad9c40ea383b3c489a05fe7e4b2328e324f): Add `surfaceOverlay` — the shared surface-naming schema (scalar binding = synonym, list binding = grouped entry, singleton list stays a group) with app-authored/adapter-derived overlay provenance enforced at collection and consumption, and the `surface-overlay-coherence` Warden rule. MCP tool-name derivation moves to `@ontrails/core` (`deriveMcpToolName`) so the surface and governance read one projection; `@ontrails/mcp`'s `deriveToolName` now delegates to it. The coherence rule activates on standard warden runs once fresh derivations collect app-module overlays through the shared compile channel (TRL-1209, next in this stack).
- [`49c2e7d`](https://github.com/outfitter-dev/trails/commit/49c2e7d5c7c063b9aa6abee1d2932bf3003133cc): Refresh published package README taxonomy to use adapter language instead of retired connector vocabulary.
- [`2c08afe`](https://github.com/outfitter-dev/trails/commit/2c08afeec7f3c573e3cbc308c75a7ae53281c3c2): Expose MCP trail graph fact resources and enable them for the Trails operator MCP surface.
- [`f1e6efa`](https://github.com/outfitter-dev/trails/commit/f1e6efa4f383287f0b2196f48185699e7476b18c): Document the Wayfinder MCP resource surface and polish Wayfinder filter dogfood coverage for unified navigation.
- [`6e63e48`](https://github.com/outfitter-dev/trails/commit/6e63e483617b84cb6868d0c4d58d5b5a8d3b9ed2): Complete the v1 grouped surface-entry vocabulary cutover from facet to trailhead, including Regrade dogfood support for governed string literal renames and composed AST rewrite application.
- [`84f56a5`](https://github.com/outfitter-dev/trails/commit/84f56a5b97e9fed3d673e87da8eebdd916390449): Project live trail-version metadata on CLI, HTTP, and MCP surfaces and thread explicit surface version selection into shared trail execution.
- [`b1fbe57`](https://github.com/outfitter-dev/trails/commit/b1fbe574e6f44d1fecb5e3a000270955c0a77b7b): Publish Bun-validated package tarballs through an npm trusted-publishing adapter
  binding, add exact repository metadata for each public workspace package, and
  correct the native Bun release descriptor to its pack-only runtime boundary.
- [`5d88104`](https://github.com/outfitter-dev/trails/commit/5d88104c6c269e2ef1e92ba3b9e09a410df10c7b): Polish Trails blaze terminology across package docs and Warden guidance.
- [`9bec01c`](https://github.com/outfitter-dev/trails/commit/9bec01c620a36202586edad2fb887a9869aab875): Document MCP resource projection and deferred-loading options for cold surface context.
- [`61497c5`](https://github.com/outfitter-dev/trails/commit/61497c54deaaae2d067af88d0be6db0a5acb5faf): Add v1-minimum public API examples for shipped surface entrypoints.
- [`df13faf`](https://github.com/outfitter-dev/trails/commit/df13faf0c2cb55804bdfeb65abcea1570efb4c61): Tighten Wayfinder navigation review findings: carry adapter filters into included adapter facts, keep live-source outline off the operator MCP surface until host-root binding exists, make unknown MCP resources protocol errors, route secondary Wayfinder graph populations through unified flags, and keep undeclared string `ctx.compose()` calls as Warden errors.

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

- [`5adb995`](https://github.com/outfitter-dev/trails/commit/5adb99551c2dda6190d46cce7f60bb08d63c99aa): Complete the v1 hard cutover from the authored `blaze` field to
  `implementation` across trail contracts, surface projections, tests, examples,
  and public source-analysis helpers. Existing applications must rename authored
  trail behavior fields and direct trail-object access before upgrading.

## 1.0.0-beta.39

### Patch Changes

- [`81373bc`](https://github.com/outfitter-dev/trails/commit/81373bc5e980bb06d56fb06af4f0986f72e318c7): Wave-2 MCP cutover to the app-authored `surfaces` overlay. The overlay's `mcp` bindings are now the authored, lockable default for the MCP surface: a list binding derives one grouped trailhead tool (member selection in `{ trail, input }`, member identity preserved in `{ trail, output }`, deterministic derived description), and a scalar binding derives an additional tool synonym whose MCP-safe name is published verbatim and must expand to exactly one trail. `deriveMcpTools`/`createServer` accept the new `overlays` option; `@ontrails/core` gains `expandMcpSurfaceBindings` and `deriveMcpTrailheadDescription`.

  The call-site `CreateServerOptions.trailheads` map survives as permanent override-in-context design, not a compatibility bridge: when both channels are present, the call-site map wins at runtime. Warden's new `trailhead-override-divergence` rule (warn) names both sides when a call-site map's binding names or member selectors diverge from the authored overlay default.

  Topographer now derives `graph.trailheads` from the overlay's `mcp` list bindings in both `deriveTopoGraph` and the store-side graph build, so trailhead facts flow from compiled locks into Wayfinder reads for the first time. The never-wired `DeriveTopoGraphOptions.trailheads` option and the `TopoGraphTrailheadDeclaration`/`TopoGraphTrailheadTrailSelector` types are removed — a beta-window hard cutover of an option no caller could reach; author the equivalent `mcp` list binding in `surfaceOverlay({ mcp })` instead.

- [`820b4ad`](https://github.com/outfitter-dev/trails/commit/820b4ad9c40ea383b3c489a05fe7e4b2328e324f): Add `surfaceOverlay` — the shared surface-naming schema (scalar binding = synonym, list binding = grouped entry, singleton list stays a group) with app-authored/adapter-derived overlay provenance enforced at collection and consumption, and the `surface-overlay-coherence` Warden rule. MCP tool-name derivation moves to `@ontrails/core` (`deriveMcpToolName`) so the surface and governance read one projection; `@ontrails/mcp`'s `deriveToolName` now delegates to it. The coherence rule activates on standard warden runs once fresh derivations collect app-module overlays through the shared compile channel (TRL-1209, next in this stack).

## 1.0.0-beta.38

## 1.0.0-beta.37

## 1.0.0-beta.36

### Patch Changes

- [`6e63e48`](https://github.com/outfitter-dev/trails/commit/6e63e483617b84cb6868d0c4d58d5b5a8d3b9ed2): Complete the v1 grouped surface-entry vocabulary cutover from facet to trailhead, including Regrade dogfood support for governed string literal renames and composed AST rewrite application.

## 1.0.0-beta.35

## 1.0.0-beta.34

## 1.0.0-beta.33

## 1.0.0-beta.32

### Patch Changes

- Updated dependencies [3e5c0fc]
- Updated dependencies [f3c4fef]
- Updated dependencies [cb0a9d8]
- Updated dependencies [21c6dda]
- Updated dependencies [fe72b84]
  - @ontrails/core@1.0.0-beta.32

## 1.0.0-beta.31

### Patch Changes

- ee9f3ae: Let Warden fix capabilities declare downstream scan targets and have Regrade
  honor those targets for Warden-backed term-rewrite classes.

  Dogfood the first safe facet-to-trailhead prose rewrite through project-local
  Warden rules and Regrade.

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

- a9fdbc7: Clarify surface accommodation doctrine in MCP surface facet metadata and Warden trail-fork coaching guidance.
- 2c08afe: Expose MCP trail graph fact resources and enable them for the Trails operator MCP surface.
- f1e6efa: Document the Wayfinder MCP resource surface and polish Wayfinder filter dogfood coverage for unified navigation.
- df13faf: Tighten Wayfinder navigation review findings: carry adapter filters into included adapter facts, keep live-source outline off the operator MCP surface until host-root binding exists, make unknown MCP resources protocol errors, route secondary Wayfinder graph populations through unified flags, and keep undeclared string `ctx.compose()` calls as Warden errors.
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

- Updated dependencies [99523f2]
  - @ontrails/core@1.0.0-beta.21

## 1.0.0-beta.20

### Minor Changes

- accb9ec: Add MCP surface facets, MCP resource projection for cold context, and deferred-loading metadata hints.

### Patch Changes

- 9bec01c: Document MCP resource projection and deferred-loading options for cold surface context.
- Updated dependencies [851a2a3]
  - @ontrails/core@1.0.0-beta.20

## 1.0.0-beta.19

### Patch Changes

- e41c382: Document beta-channel install guidance in package and adapter README install snippets so consumers use explicit `@beta` (or pinned `1.0.0-beta.N`) tags instead of accidental `latest` resolution during the prerelease line. Adds the policy doc at `docs/releases/beta-channel-policy.md`, prints both `latest` and `beta` dist-tags in `bun run publish:registry-check`, and aligns plugin/skill install snippets.
- 1eb5bdc: Rename first-class trail composition from the `cross` API family to the `compose` family across core contracts, testing helpers, topo projections, Warden rules, CLI scaffolds, and docs. `composes`, `ctx.compose`, `composeInput`, and `Compose*` type names are now the public authoring vocabulary; topo persistence migrates legacy composition rows and graph keys forward.
- 8638dae: Add a public API example for MCP `deriveAnnotations` annotation derivation.
- 8638dae: Add public API examples for the MCP tool metadata keys.
- 8638dae: Add a public API example for the MCP progress callback bridge.
- 84f56a5: Project live trail-version metadata on CLI, HTTP, and MCP surfaces and thread explicit surface version selection into shared trail execution.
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

- 61497c5: Add v1-minimum public API examples for shipped surface entrypoints.
- Updated dependencies [3dc8254]
  - @ontrails/core@1.0.0-beta.17

## 1.0.0-beta.16

### Minor Changes

- 26f9ffd: Project typed-layer `input` schemas onto MCP and HTTP surfaces. Closes Phase 7. Lifts `collectAttachedTypedLayers` and `projectLayerFieldName` (collision-rename rule) into `@ontrails/core/internal/layer-projection` so all three surfaces share one source of truth. The CLI surface refactors to consume the lifted helpers (no behavior change). MCP merges layer fields into each tool's `inputSchema` and partitions inbound args at invocation time. HTTP merges layer fields into the route's request schema (query for reads, body for writes) and exposes new optional `HttpRouteDefinition.inputSchema` + `layerInputProjections` for surface adapters / OpenAPI generators. Collision rule matches TRL-473's: deterministic rename to a layer-prefixed camelCase name with the original captured in the routing table. Side fix: MCP and HTTP handlers now forward `topoLayers: graph.layers` + `surfaceLayers: layers` so topo-scope layers actually compose at runtime (previously the handlers used the deprecated `layers` alias and never read `graph.layers`).

### Patch Changes

- 6300f70: Refresh source comments and test labels for retired connector terminology as adapter guardrails become strict.
- 20d7a5c: Enforce the shared safe error projection policy for public error bodies, diagnostics, serialized payloads, and CLI stderr.
- 49c2e7d: Refresh published package README taxonomy to use adapter language instead of retired connector vocabulary.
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

- Trail-native vocabulary cutover. Breaking API field renames across all packages:

  - Trail spec: `run:` → `blaze:`, `follow:` → `crosses:`, `services:` → `provisions:`, `metadata:` → `meta:`, `emits:` → `signals:`
  - Runtime: `ctx.follow()` → `ctx.cross()`, `ctx.emit()` → `ctx.signal()`, `ctx.signal` (abort) → `ctx.abortSignal`
  - Entry points: `blaze(app)` → `trailhead(app)`
  - Package rename: `@ontrails/crumbs` → `@ontrails/tracker`
  - Wrapper types: `Layer` → `Gate`, `layers`/`middleware` → `gates`
  - Transport: `surface` → `trailhead`, `adapter` → `connector`

### Patch Changes

- 6944147: Complete trifecta for config, permits, and tracker (formerly tracks)

  - **config**: Add `configProvision`, `configGate`, `config.trail`, and `config.workspace` trails with full `defineConfig`, `resolve`, `describe`, `explain`, `doctor`, and code generation support
  - **permits**: Add `authService` and `auth.verify` trail for runtime authorization checks
  - **tracker**: Rename tracks to tracker; add `trackerProvision` and `tracker.status` trail for structured signal tracking
  - **cli**: Fix build flag handling and improve bootstrap scaffolding
  - **testing**: Expand test context helpers and example-based testing utilities
  - **core/mcp/http**: Internal alignment for provision and composition updates

- Updated dependencies [6944147]
- Updated dependencies
  - @ontrails/core@1.0.0-beta.13

## 1.0.0-beta.12

### Patch Changes

- Complete trifecta for config, permits, and tracker (formerly tracks)

  - **config**: Add `configProvision`, `config.gate`, `config.trail`, and `config.workspace` trails with full `defineConfig`, `resolve`, `describe`, `explain`, `doctor`, and code generation support
  - **permits**: Add `authProvision` and `auth.verify` trail for runtime authorization checks
  - **tracker**: Rename tracks to tracker; add `trackerProvision` and `tracker.status` trail for structured event tracking
  - **cli**: Fix build flag handling and improve bootstrap scaffolding
  - **testing**: Expand test context helpers and example-based testing utilities
  - **core/mcp/http**: Internal alignment for provision and composition updates

- Updated dependencies
  - @ontrails/core@1.0.0-beta.12

## 1.0.0-beta.11

### Patch Changes

- Add provisions as a first-class primitive.

  Provisions make infrastructure dependencies declarative, injectable, and governable. Define a provision with `provision()`, declare it on a trail with `provisions: [db]`, and access it with `db.from(ctx)` or `ctx.provision()`.

  **Core:** `provision()` factory, `ProvisionSpec<T>`, `ProvisionContext`, singleton resolution in `executeTrail`, in-flight creation dedup, `isProvision` guard, `findDuplicateProvisionId`, topo provision discovery and validation, `provisions` field on trail specs.

  **Testing:** Auto-resolution of `mock` factories in `testAll`, `testExamples`, `testContracts`, and `testCrosses`. Explicit `provisions` overrides with correct precedence (`explicit > ctx.extensions > auto-mock`). Provision mock propagation through crossing graphs.

  **Warden:** `provision-declarations` rule validates `db.from(ctx)` and `ctx.provision()` usage matches declared `provisions: [...]`. `provision-exists` rule validates declared provision IDs resolve in project context. Scope-aware AST walking skips nested function boundaries.

  **Trailheads:** Provision overrides thread through `run` and `trailhead` on CLI, MCP, and HTTP.

  **Introspection:** Survey and trailhead map outputs include provision graph. Topo exposes `.provisions`, `.getProvision()`, `.hasProvision()`, `.listProvisions()`, `.provisionIds()`, `.provisionCount`.

  **Docs:** ADR-009 accepted. Unified provisions guide, updated vocabulary, getting-started, architecture, and package READMEs.

- Updated dependencies
  - @ontrails/core@1.0.0-beta.11

## 1.0.0-beta.10

### Patch Changes

- Cleanup and hardening pass across all packages.

  **core**: Deduplicate `DispatchOptions` as type alias of `ExecuteTrailOptions`. Replace `TrailContext` index signature with typed `extensions` field for type safety. Deep-merge `extensions` in `executeTrail` context resolution. Remove unused `Trailhead` type, `connectors.ts`, `health.ts`, and `job.ts` proof-of-concept from published package.

  **cli**: Remove vestigial `kind` checks from build. Run `validateTopo()` automatically in `trailhead()` with opt-out via `validate: false`.

  **http**: Remove vestigial `kind` checks from build. Run `validateTopo()` automatically in `trailhead()` with opt-out.

  **mcp**: Remove vestigial `kind` checks from build. Run `validateTopo()` automatically in `trailhead()` with opt-out.

  **warden**: Project-aware rule context preserved in trail wrappers.

- Updated dependencies
  - @ontrails/core@1.0.0-beta.10

## 1.0.0-beta.9

### Minor Changes

- Consolidated improvements across all trailhead packages.

  **core**: Add `TrailResult<T>` utility type, `topo.ids()` and `topo.count` accessors, `run()` for headless trail execution, and extract shared `executeTrail` pipeline used by CLI/MCP/HTTP.

  **http**: Detect route path collisions and return `Result` from `buildHttpRoutes()`, wire request `AbortSignal` through to trail context, and make write → POST mapping explicit in intent-to-method lookup.

  **mcp**: Return `Result` from `buildMcpTools()` on collision instead of throwing.

  **cli**: Verify exception catching via centralized `executeTrail`.

  **testing**: Cross-context awareness improvements.

  **warden**: Refactor rules as composable trails with examples.

  **schema**: Error code and empty body fixes.

### Patch Changes

- Updated dependencies
  - @ontrails/core@1.0.0-beta.9

## 1.0.0-beta.8

### Patch Changes

- @ontrails/core@1.0.0-beta.8

## 1.0.0-beta.7

### Patch Changes

- @ontrails/core@1.0.0-beta.7

## 1.0.0-beta.6

### Patch Changes

- Updated dependencies
  - @ontrails/core@1.0.0-beta.6

## 1.0.0-beta.5

### Patch Changes

- Updated dependencies
  - @ontrails/core@1.0.0-beta.5

## 1.0.0-beta.4

### Major Changes

- API simplification: unified trail model, intent enum, run, metadata.

  **BREAKING CHANGES:**

  - `hike()` removed — use `trail()` with optional `crosses: [...]` field
  - `follows` renamed to `crosses` (matching `ctx.cross()`)
  - `topo.hikes` removed — single `topo.trails` map
  - `kind: 'hike'` removed — everything is `kind: 'trail'`
  - `readOnly`/`destructive` booleans replaced by `intent: 'read' | 'write' | 'destroy'`
  - `implementation` field renamed to `run`
  - `markers` field renamed to `metadata`
  - `testHike` renamed to `testCrosses`, `HikeScenario` to `CrossScenario`
  - `trailhead()` now returns the trailhead handle (`Command` for CLI, `Server` for MCP)

### Patch Changes

- Updated dependencies
  - @ontrails/core@1.0.0-beta.4

## 1.0.0-beta.3

### Minor Changes

- Bug fixes across all trailhead packages found via parallel Codex review.

  **core**: Fix Result.toJson false circular detection on DAGs, deserializeError subclass round-trip, topo cross-kind ID collisions, validateTopo multi-node cycle detection, error example input validation bypass, and deriveFields array type collapse.

  **cli**: Switch trailhead to parseAsync for proper async error handling, add boolean flag negation (--no-flag), and strict number parsing that rejects partial input.

  **mcp**: Align BlobRef with core (including ReadableStream support) and detect tool-name collisions after normalization.

  **testing**: Include hikes in testContracts validation, with cross-context awareness.

  **warden**: Collect hike detour targets, validate detour refs in hike specs, and stop implementation-returns-result from walking into nested function bodies.

### Patch Changes

- Updated dependencies
  - @ontrails/core@1.0.0-beta.3

## 1.0.0-beta.2

### Patch Changes

- Fix workspace dependency resolution in published packages. Now using bun publish
  which correctly replaces workspace:^ with actual version numbers.
- Updated dependencies
  - @ontrails/core@1.0.0-beta.2

## 1.0.0-beta.1

### Patch Changes

- Fix two blocking bugs from real-world migration:
  - Published packages now resolve correctly (workspace:^ instead of workspace:\*)
  - Error forwarding works across different success types (Err no longer carries phantom T)
- Updated dependencies
  - @ontrails/core@1.0.0-beta.1

## 1.0.0-beta.0

### Minor Changes

- Initial v1 beta release of the Trails framework.

  - **@ontrails/core** — Result type, error taxonomy, trail/hike/event/topo, validateTopo, validateInput/Output, deriveFields, patterns, redaction, branded types, resilience
  - **@ontrails/cli** — CLI trailhead connector, Commander integration, flag derivation, gates
  - **@ontrails/mcp** — MCP trailhead connector, tool generation, annotations, progress bridge
  - **@ontrails/logging** — Structured logging, sinks, formatters, LogTape connector
  - **@ontrails/testing** — testAll, testExamples, testTrail, testHike, testContracts, testDetours, trailhead harnesses
  - **@ontrails/warden** — AST-based code convention rules via oxc-parser, drift detection, CI formatters
  - **@ontrails/schema** — Trailhead map generation, hashing, semantic diffing

### Patch Changes

- Updated dependencies
  - @ontrails/core@1.0.0-beta.0
