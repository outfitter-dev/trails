# @ontrails/commander

## 0.10.0

### Minor Changes

- [`d3d6fc8`](https://github.com/outfitter-dev/trails/commit/d3d6fc8698e931d9a5ca469ff219ba5152d9115c): Breaking: the CLI no longer takes a permit from `createContext`. The permit is discarded with one warning, and the rest of the context still applies. A CLI host passes its permit or token in the new `launchCredentials` option instead, and `@ontrails/commander` also accepts `assertedKinds`. `auth status` reports that identity with the new source `launch`. A credential presented with no verifier is now an `AuthError` with code `no_permit_resolver` on every surface; the CLI and in-process HTTP routes returned a `ValidationError` before. `@ontrails/permits` exports `withoutSeededPermit`, which surfaces use to drop a seeded permit. See `docs/migration/permit-identity.md`.
- [`7dc8943`](https://github.com/outfitter-dev/trails/commit/7dc89439dbe4a7463b0dd5672f6f08f0d2d8e77c): Breaking: values passed to an array flag with fixed choices, such as `--mode a`, now replace the field's default instead of adding to it. Pass the default values too if you relied on both. A blank value for a number flag is now an error instead of `0`.

  A field such as `noCache` can be set with `--no-cache`, and `--ids 1 2 3` keeps every number. `createCliHarness` follows the same rules.
- [`5001f45`](https://github.com/outfitter-dev/trails/commit/5001f4538944da30a179a7255e55a36896b21721): Name the file, field or ID at fault in command errors that used to be vague, wrong or hidden behind `Internal error`.

  - `trails run peak.show '{"id":"rainier"}'` passes `id` to `peak.show`. When a payload field named `app`, `module`, `rootDir` or `input` could belong to either trail, the command stops and shows the `{"input":{…}}` form. Hosts can do the same for their own commands with the new `adaptStructuredInput` option of `deriveCliCommands()` and `createProgram()`.
  - `Topo validation failed with 2 issue(s)` and `Established topo validation failed with 1 draft issue(s)` now list the issues in the message. Code that compares the whole message must change; `getTopoDiagnostics()` is unaffected.
  - A missing `--input` file, a malformed `launchCredentials.permit` and a `trails.lock` with Git conflict markers are reported as a `ValidationError` that says what to do next. `launchCredentials.permit` may omit `actors`, as `--permit` can.
  - Unreadable or unsupported saved graphs fail `wayfind` queries and `trails diff` with `ValidationError` (exit code 1) instead of `DerivationError` or `InternalError` (exit code 8), so the message reaches the caller.
  - `trails draft promote` returns `NotFoundError` with the draft IDs that exist when `--from-id` matches none.
  - Validation details name the field and no longer repeat the error message, and `--quiet` help describes what the flag does on every command.
- [`db2258f`](https://github.com/outfitter-dev/trails/commit/db2258f3d1fd9819f895bebe8de0ad9ef702ba9b): Accept an older version's enum values as CLI flags. With `--trail-version 1`, a flag now takes the values that version 1 declares, one or a list, and refuses others by naming the ones it allows. Before, only the current version's values got past the parser. `CliFlag.olderChoices` holds the values only an older version takes and tells a custom adapter to leave the choice check to `execute()`.

### Patch Changes

- [`f2cc747`](https://github.com/outfitter-dev/trails/commit/f2cc747e1544337ed593ca72bc300858fdb62605): A subcommand is no longer read as its parent's argument when a flag already supplies that argument. `trails create adapter --name hono` now runs `create adapter` and reports the missing `--target`; it used to create an app named `hono`.
- [`7dc8943`](https://github.com/outfitter-dev/trails/commit/7dc89439dbe4a7463b0dd5672f6f08f0d2d8e77c): Finish quietly when the program reading a command's output stops early, as in `myapp list | head`. Before, the command printed an `EPIPE` stack trace.
- [`c3e1815`](https://github.com/outfitter-dev/trails/commit/c3e1815601c4869f61a8b4dad1e8fca82c3fad09): Refuse `--dry-run` on a subcommand whose trail does not support it when the parent command does. Before, `trails create versions --dry-run` ran a dry run of `create` for an app named `versions`.
- [`151eab0`](https://github.com/outfitter-dev/trails/commit/151eab0f88024ab5e6408fc9b66faffbedba8f1f): The commands you run first in a new project explain themselves.

  - `trails create`, `trails add surface` and `trails wayfind --overview` print readable text by default. Add `--json` to get the JSON they printed before.
  - `trails add surface` tells you to run `bun install` and how to start the new surface. Its JSON output gains `guidance`.
  - `--help` marks the flags a command requires. This applies to every CLI built with `@ontrails/commander`.
  - When an app module opens its CLI as soon as it is imported, `trails warden` reports it and `trails survey` and other commands that load the app say what to move. They used to fail with `unknown command 'warden'`. `@ontrails/warden` exports the check as `assertAppModuleOpensNoCli`.
- [`d4e07c0`](https://github.com/outfitter-dev/trails/commit/d4e07c032d3418cd643be65db48edaee56560b63): Say what each package is for in its npm description, and name the family it belongs to.
- [`28d1632`](https://github.com/outfitter-dev/trails/commit/28d16324d5bb89d0dd9af29ac888f47c8efdce3a): Test protected trails with `scenario()`, and suggest only permits the host accepts.

  - `scenario()` gives each step a fixture permit with the scopes its trail declares, as `testExamples` does. Pass `{ permit }` after the steps to run them as one caller, or set `permit` on a step. Composed trails run with the step's permit, or with what a layer changed it to.
  - A CLI refusal suggests `--permit` only when the command has the flag and the host's policy allows it, and `--token` when only a token works. `CliCommand.grantFlags` reports this to other CLI adapters.
  - A refused or malformed `launchCredentials` value on an MCP server is named by its option instead of by a CLI flag. `reconcilePermit` takes `tokenLabel`, so that a refusal suggests a token only where the host takes one.
  - `permit.orphanScopeDetection` reports a scope that looks like a misspelling, such as `peak:wirte`, and no longer reports every scope that one trail uses.
  - `permit.destroyWithoutPermit` says so when a trail declares `permit: 'public'`.
- [`34b8862`](https://github.com/outfitter-dev/trails/commit/34b886265dc8263a0d6efb926d41383a27197a14): Format the code examples in the package READMEs the way the repository formats its source. The examples do the same thing as before.
- [`22266c7`](https://github.com/outfitter-dev/trails/commit/22266c79b00914459a40d327145ecf0ef96328f9): Package READMEs link to the surface guides for naming, flags, output and resource rules instead of repeating them. The permits README now holds the rules for credentials on network surfaces, and the CLI examples that build commands by hand pass `onResult`, so they print output and exit with the right code.

## 0.9.0

### Minor Changes

- [`9e5da03`](https://github.com/outfitter-dev/trails/commit/9e5da03fc6ab9a966f28e1562651b1f05e82d9ef): Opt into interactive required-field prompts with `resolveInputWithClack` from `@ontrails/cli/clack` and the optional `@clack/prompts` peer. Mark string fields as write-only to mask terminal entry. The Trails CLI now uses the shared resolver.

  With a resolver configured, `--no-input` disables prompts independently of `--input`. Supply any schema field named `noInput` through structured input. Missing values in non-interactive or machine-output modes produce a validation error.
- [`fc4f0d9`](https://github.com/outfitter-dev/trails/commit/fc4f0d9b9d33352e973064d8f616ef67f8204b9b): Use the standard trace, token and watch presets with Commander. Trace capture is scoped to each invocation and preserves host sinks. A registered auth resource verifies bearer tokens by default. The watch callback controls when to execute the parsed command again.

  Progress goes to stderr in text mode. JSON traces now use the CLI's public error rendering and failure exit codes. In the Trails CLI, pass a trail ID to `run`, `run example` or `run examples` when using `--watch`.

  Trace records use runtime-safe IDs on Node and Bun, recovered runs remain in JSON traces, cancelled prompts stop watch startup, and traced Warden failures preserve their failing process status.
- [`662e963`](https://github.com/outfitter-dev/trails/commit/662e963c8b8959fc7135211ca8057b90d2f2b675): Enable `schema: true` and `completions: true` independently in Commander. Use `deriveCliCompletions` from `@ontrails/cli` to render Bash, Zsh and Fish scripts and suggest command paths, aliases, flags and choices in other adapters.

  The Trails CLI now uses the shared schema command and shell installer. An explicit `completions install --shell` takes precedence over the login shell.
- [`ad3b993`](https://github.com/outfitter-dev/trails/commit/ad3b99376524ec2b89e912face427c77cfb707ea): Add an opt-in declarative root default action with TTY-only gating for interactive CLI surfaces.

## 0.8.0

### Minor Changes

- [`a8d7020`](https://github.com/outfitter-dev/trails/commit/a8d7020f6d328718bf9a7ad0205046a0797feb91): Derive `<app> login` and `<app> logout` CLI shortcuts by default for remote-login apps while preserving `auth.login` and `auth.logout` trail identity, add `surfaceOverlay({ cliShortcuts: false })` and option-level opt-out shared across CLI derivation, Topography, Wayfinder, and Warden, and update `cli-command-route-coherence` guidance for shortcut clashes.
- [`00a3652`](https://github.com/outfitter-dev/trails/commit/00a3652bb5b75ccf12da42a0e5d898e3e725ddbd): Support custom non-trail Commander commands (`commands`, `configureProgram`, and `extendProgram` on `CreateProgramOptions` and `ToCommanderOptions`), preserve their arguments untouched in `TrailsCommanderProgram.#normalizeArgv()`, and add grouped root `--help` sections (`helpGroups` and per-command `.helpGroup()`) with explicit section ordering and alphabetical commands per section while preserving existing output for purely trail-derived CLIs.
- [`d487038`](https://github.com/outfitter-dev/trails/commit/d487038a265b2a5bae98b2e850de48b029eb5b2e): Support per-trail human-readable CLI `text` renderers keyed by canonical trail ID (`trail.id`) through `textRenderers` on `CreateProgramOptions` / `DeriveCliCommandsOptions`, `defaultOnResult(ctx, options)`, `createOnResult(options)`, and the typed `textRenderer(trail, fn)` helper, while bypassing custom text renderers under `--json`, `--jsonl`, `--all --jsonl` streaming, and `<TOPO>_JSON`/`<TOPO>_JSONL` and preserving existing default formatting for trails without a registered renderer.

## 0.7.0

### Minor Changes

- [`eeee154`](https://github.com/outfitter-dev/trails/commit/eeee154362b2c46700704fcfd457b728a91ae7b9): Render a declared app `auth.login` through the ordinary CLI entrypoint, including `--device`, browser and device verification instructions, OS credential storage and injectable host capabilities. Keep help derivation free of interactive work, cancel pending login on SIGINT, and reject sign-in during dry-run or unattended execution.

## 0.6.0

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.1

No changes in this release.

## 0.4.0

No changes in this release.

## 0.3.0

### Patch Changes

- [`dffba59`](https://github.com/outfitter-dev/trails/commit/dffba590dc569d1af8e93fe449ee8be8aa6d689e): Require explicitly authored actor evidence on execution permits, retain optional issuer and finite millisecond expiry, and derive collision-free issuer-qualified subject keys. This is a breaking 0.x shape migration: custom adapters, contexts and inline CLI permits must supply `actors`, including `[]` when no acting party is known.

  Retain validated JWT attester, expiry and current-first actor chains without inventing actor namespaces or trusting caller provenance. Preserve full permits at existing authentication boundaries and update test factories and generated permit commands.

  Carry identity evidence through traces, queries and OTel output. Upgrade version-2 developer trace stores without deleting records; preserve unknown historical actors separately from known empty chains. See the permit identity migration guide for compatibility details.

  The RPC conformance suite's shared writer permit now carries `actors: []`, so hosts running `createRpcConformanceCases` need no change.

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

### Minor Changes

- [`e991a5b`](https://github.com/outfitter-dev/trails/commit/e991a5b2e8b9057d8e33a067e29fb0aca641d5ad): Add generic enum value aliases for CLI flags and migrate Warden command aliases onto the shared alias model.
- [`25f3c5c`](https://github.com/outfitter-dev/trails/commit/25f3c5ca3e4e7d5ec105f06384111a2ec37c7b72): Add the dedicated `@ontrails/commander` adapter package and move the Commander runtime out of the `@ontrails/cli/commander` subpath. Extend the repo-local package-source guardrails to cover adapter package source as the Commander runtime moves under `adapters/`.

### Patch Changes

- [`e41c382`](https://github.com/outfitter-dev/trails/commit/e41c3829c2d692683b78c730e67fd5b17ac0ff4e): Document beta-channel install guidance in package and adapter README install snippets so consumers use explicit `@beta` (or pinned `1.0.0-beta.N`) tags instead of accidental `latest` resolution during the prerelease line. Adds the policy doc at `docs/releases/beta-channel-policy.md`, prints both `latest` and `beta` dist-tags in `bun run publish:registry-check`, and aligns plugin/skill install snippets.
- [`ed5926b`](https://github.com/outfitter-dev/trails/commit/ed5926bddebed7be19a902d69be58f2d5e8b4c51): Add missing TSDoc for public adapter and sink boundary types.
- [`f42ca6e`](https://github.com/outfitter-dev/trails/commit/f42ca6e40b29155acec446e5bf44e52e014466bd): Hard cutover: the CLI consumes `cli` bindings from the app-authored surfaces overlay. Scalar bindings behave identically to the removed cliAliases (parity-tested) — the binding name splits on `.` into a transparent synonym command path for exactly one trail. List bindings arrive as command groups: each expanded member trail gets a group-prefixed route that dispatches the member trail with its identity preserved, and a singleton list stays a group. Expansion is fail-fast boundary validation: a scalar binding resolving to zero or multiple trails, or a group with an empty member union, is a `ValidationError` naming the binding. `DeriveTopoGraphOptions.cliAliases`, the `cliAliases`/`trailsCliAliases` app-module export convention, and the per-kind compile lift are deleted; `deriveCliCommands`/`createProgram` take `overlays` instead of `aliases`, and both topo-graph derivation pipelines expand the same bindings through one shared helper so runtime CLI routes and lock routes come from one semantic. A leftover legacy export is now a Warden error (`no-legacy-cli-alias-export`) naming the `surfaceOverlay({ cli: { ... } })` rewrite.

  This is a breaking API removal shipped under the lockstep beta patch convention (pre-1.0 hard-cutover posture, zero external adoption); the removed options have no deprecation window by design.

- [`454e935`](https://github.com/outfitter-dev/trails/commit/454e935088782a181df89a205c0ff6f2eb936434): Define bounded multiselect argv normalization in the framework CLI model and apply it automatically in the Commander adapter, accepting both contiguous and repeated forms while preserving child routes after the first explicit value.
- [`60caabf`](https://github.com/outfitter-dev/trails/commit/60caabf5901c3366ce1585823a6f42675876b7ab): Render operator-actionable detail lines after CLI execution errors: validation failures list their topo issues (message plus trail id) and permission failures name the required permit scopes with a copyable `--permit` form. Non-internal Trails error context only, passed through the shared redactor; internal errors keep the redacted generic message.
- [`1eb5bdc`](https://github.com/outfitter-dev/trails/commit/1eb5bdc06142d8886f3870801b2ef71a0c5f3844): Rename first-class trail composition from the `cross` API family to the `compose` family across core contracts, testing helpers, topo projections, Warden rules, CLI scaffolds, and docs. `composes`, `ctx.compose`, `composeInput`, and `Compose*` type names are now the public authoring vocabulary; topo persistence migrates legacy composition rows and graph keys forward.
- [`20d7a5c`](https://github.com/outfitter-dev/trails/commit/20d7a5c8e675fd3ecd8c29441bbd8a99b5c64ed0): Enforce the shared safe error projection policy for public error bodies, diagnostics, serialized payloads, and CLI stderr.
- [`88a6a62`](https://github.com/outfitter-dev/trails/commit/88a6a62a9e9e230ca6d368fa78dc3ece6c816204): Complete the v1 classification-first cutover from projection/project vocabulary
  to derive/derived for contract-owned fact production and render/rendered for
  surface presentation. Public type, helper, rule, relation, and report names move
  without compatibility aliases; ordinary repository/project nouns remain
  explicit preserves or structured review inventory.
- [`dbf4ff4`](https://github.com/outfitter-dev/trails/commit/dbf4ff4a73255e65e55e734b6796b6fcf7f4a07a): Emit structured CLI error envelopes for JSON/JSONL command failures and map compile-time Trails DB lock contention to a retryable timeout instead of a generic internal error.
- [`f1e6efa`](https://github.com/outfitter-dev/trails/commit/f1e6efa4f383287f0b2196f48185699e7476b18c): Prevent executable parent command defaults from leaking into nested child commands.
- [`a8e4dc3`](https://github.com/outfitter-dev/trails/commit/a8e4dc35cbc88a419dafa9082b31c51ae735526b): Clean up the Wayfinder navigation grammar before RC, including explicit pattern/query/file selectors, target-bound dependency and impact flags, drift-first provenance fields, stricter fires declaration diagnostics, and updated operator dogfood coverage.
- [`945cb4b`](https://github.com/outfitter-dev/trails/commit/945cb4b0bef40ddb098c2a3816f9adad6f135410): Honor explicit structured input values over CLI flag defaults when commands merge
  `--input-json` or `--input` payloads.

  Commander now forwards user-supplied flag metadata so explicit flag values that
  match a default still keep normal CLI precedence over structured input.

- [`b1fbe57`](https://github.com/outfitter-dev/trails/commit/b1fbe574e6f44d1fecb5e3a000270955c0a77b7b): Publish Bun-validated package tarballs through an npm trusted-publishing adapter
  binding, add exact repository metadata for each public workspace package, and
  correct the native Bun release descriptor to its pack-only runtime boundary.
- [`f9533a4`](https://github.com/outfitter-dev/trails/commit/f9533a4ef7392201c71d7f751361b4f7177eeacb): Keep public error projection shared and redacted while using transport-neutral CLI vocabulary and preserving safe topo diagnostics in structured output.
- [`4030698`](https://github.com/outfitter-dev/trails/commit/40306984467625844564f0f84156530d7118a79c): Keep structured input on nested child commands from being reinterpreted as a
  bare child-name positional fallback, while preserving schema-authored
  `inputJson` flags as ordinary trail input, including through the public Trails
  CLI. Optional numeric flags now consume negative values with Commander's own
  parsing semantics, and variadic flags consume every following value, before
  nested command routing is resolved.
- [`1d3ae74`](https://github.com/outfitter-dev/trails/commit/1d3ae743c5f4ab64e6ae7bff4a98f64a6427ae84): Materialize resolved CLI command aliases through the Commander surface while
  preserving the same trail contract and execution path.
- [`df9a7d0`](https://github.com/outfitter-dev/trails/commit/df9a7d00fe4d9ebec948b6ebed6dc4525fc8e0dc): Add project-aware public export-map governance for @ontrails workspace docs,
  imports, root barrels, and bin-only package surfaces.
- [`61497c5`](https://github.com/outfitter-dev/trails/commit/61497c54deaaae2d067af88d0be6db0a5acb5faf): Add v1-minimum public API examples for shipped surface entrypoints.

## 1.0.0-beta.50

## 1.0.0-beta.49

## 1.0.0-beta.48

## 1.0.0-beta.47

## 1.0.0-beta.46

## 1.0.0-beta.45

### Patch Changes

- [`f9533a4`](https://github.com/outfitter-dev/trails/commit/f9533a4ef7392201c71d7f751361b4f7177eeacb): Keep public error projection shared and redacted while using transport-neutral CLI vocabulary and preserving safe topo diagnostics in structured output.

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

### Patch Changes

- [`454e935`](https://github.com/outfitter-dev/trails/commit/454e935088782a181df89a205c0ff6f2eb936434): Define bounded multiselect argv normalization in the framework CLI model and apply it automatically in the Commander adapter, accepting both contiguous and repeated forms while preserving child routes after the first explicit value.

## 1.0.0-beta.41

## 1.0.0-beta.40

### Patch Changes

- [`4030698`](https://github.com/outfitter-dev/trails/commit/40306984467625844564f0f84156530d7118a79c): Keep structured input on nested child commands from being reinterpreted as a
  bare child-name positional fallback, while preserving schema-authored
  `inputJson` flags as ordinary trail input, including through the public Trails
  CLI. Optional numeric flags now consume negative values with Commander's own
  parsing semantics, and variadic flags consume every following value, before
  nested command routing is resolved.

## 1.0.0-beta.39

### Patch Changes

- [`f42ca6e`](https://github.com/outfitter-dev/trails/commit/f42ca6e40b29155acec446e5bf44e52e014466bd): Hard cutover: the CLI consumes `cli` bindings from the app-authored surfaces overlay. Scalar bindings behave identically to the removed cliAliases (parity-tested) — the binding name splits on `.` into a transparent synonym command path for exactly one trail. List bindings arrive as command groups: each expanded member trail gets a group-prefixed route that dispatches the member trail with its identity preserved, and a singleton list stays a group. Expansion is fail-fast boundary validation: a scalar binding resolving to zero or multiple trails, or a group with an empty member union, is a `ValidationError` naming the binding. `DeriveTopoGraphOptions.cliAliases`, the `cliAliases`/`trailsCliAliases` app-module export convention, and the per-kind compile lift are deleted; `deriveCliCommands`/`createProgram` take `overlays` instead of `aliases`, and both topo-graph derivation pipelines expand the same bindings through one shared helper so runtime CLI routes and lock routes come from one semantic. A leftover legacy export is now a Warden error (`no-legacy-cli-alias-export`) naming the `surfaceOverlay({ cli: { ... } })` rewrite.

  This is a breaking API removal shipped under the lockstep beta patch convention (pre-1.0 hard-cutover posture, zero external adoption); the removed options have no deprecation window by design.

## 1.0.0-beta.38

## 1.0.0-beta.37

## 1.0.0-beta.36

## 1.0.0-beta.35

## 1.0.0-beta.34

## 1.0.0-beta.33

### Patch Changes

- [`945cb4b`](https://github.com/outfitter-dev/trails/commit/945cb4b0bef40ddb098c2a3816f9adad6f135410): Honor explicit structured input values over CLI flag defaults when commands merge
  `--input-json` or `--input` payloads.

  Commander now forwards user-supplied flag metadata so explicit flag values that
  match a default still keep normal CLI precedence over structured input.

## 1.0.0-beta.32

### Patch Changes

- Updated dependencies [3e5c0fc]
- Updated dependencies [f3c4fef]
- Updated dependencies [cb0a9d8]
- Updated dependencies [21c6dda]
- Updated dependencies [860ef32]
- Updated dependencies [fe72b84]
  - @ontrails/core@1.0.0-beta.32
  - @ontrails/cli@1.0.0-beta.32

## 1.0.0-beta.31

### Patch Changes

- Updated dependencies [4cd5d4e]
- Updated dependencies [38907cc]
  - @ontrails/core@1.0.0-beta.31
  - @ontrails/cli@1.0.0-beta.31

## 1.0.0-beta.30

### Patch Changes

- @ontrails/cli@1.0.0-beta.30
- @ontrails/core@1.0.0-beta.30

## 1.0.0-beta.29

### Patch Changes

- @ontrails/cli@1.0.0-beta.29
- @ontrails/core@1.0.0-beta.29

## 1.0.0-beta.28

### Patch Changes

- @ontrails/cli@1.0.0-beta.28
- @ontrails/core@1.0.0-beta.28

## 1.0.0-beta.27

### Patch Changes

- @ontrails/cli@1.0.0-beta.27
- @ontrails/core@1.0.0-beta.27

## 1.0.0-beta.26

### Patch Changes

- Updated dependencies [1307568]
- Updated dependencies [371d19e]
  - @ontrails/core@1.0.0-beta.26
  - @ontrails/cli@1.0.0-beta.26

## 1.0.0-beta.25

### Patch Changes

- 60caabf: Render operator-actionable detail lines after CLI execution errors: validation failures list their topo issues (message plus trail id) and permission failures name the required permit scopes with a copyable `--permit` form. Non-internal Trails error context only, passed through the shared redactor; internal errors keep the redacted generic message.
- dbf4ff4: Emit structured CLI error envelopes for JSON/JSONL command failures and map compile-time Trails DB lock contention to a retryable timeout instead of a generic internal error.
- f1e6efa: Prevent executable parent command defaults from leaking into nested child commands.
- a8e4dc3: Clean up the Wayfinder navigation grammar before RC, including explicit pattern/query/file selectors, target-bound dependency and impact flags, drift-first provenance fields, stricter fires declaration diagnostics, and updated operator dogfood coverage.
- 1d3ae74: Materialize resolved CLI command aliases through the Commander surface while
  preserving the same trail contract and execution path.
- Updated dependencies [c36aca9]
- Updated dependencies [3befcf1]
- Updated dependencies [f1e6efa]
- Updated dependencies [a4f9cf6]
- Updated dependencies [9bcf34e]
- Updated dependencies [f7d97fc]
  - @ontrails/core@1.0.0-beta.25
  - @ontrails/cli@1.0.0-beta.25

## 1.0.0-beta.24

### Patch Changes

- @ontrails/cli@1.0.0-beta.24
- @ontrails/core@1.0.0-beta.24

## 1.0.0-beta.23

### Patch Changes

- @ontrails/cli@1.0.0-beta.23
- @ontrails/core@1.0.0-beta.23

## 1.0.0-beta.22

### Patch Changes

- @ontrails/cli@1.0.0-beta.22
- @ontrails/core@1.0.0-beta.22

## 1.0.0-beta.21

### Patch Changes

- Updated dependencies [99523f2]
  - @ontrails/core@1.0.0-beta.21
  - @ontrails/cli@1.0.0-beta.21

## 1.0.0-beta.20

### Patch Changes

- Updated dependencies [851a2a3]
  - @ontrails/core@1.0.0-beta.20
  - @ontrails/cli@1.0.0-beta.20

## 1.0.0-beta.19

### Patch Changes

- e41c382: Document beta-channel install guidance in package and adapter README install snippets so consumers use explicit `@beta` (or pinned `1.0.0-beta.N`) tags instead of accidental `latest` resolution during the prerelease line. Adds the policy doc at `docs/releases/beta-channel-policy.md`, prints both `latest` and `beta` dist-tags in `bun run publish:registry-check`, and aligns plugin/skill install snippets.
- ed5926b: Add missing TSDoc for public adapter and sink boundary types.
- 1eb5bdc: Rename first-class trail composition from the `cross` API family to the `compose` family across core contracts, testing helpers, topo projections, Warden rules, CLI scaffolds, and docs. `composes`, `ctx.compose`, `composeInput`, and `Compose*` type names are now the public authoring vocabulary; topo persistence migrates legacy composition rows and graph keys forward.
- Updated dependencies [e41c382]
- Updated dependencies [a2f1825]
- Updated dependencies [a2f1825]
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
- Updated dependencies [92e709b]
- Updated dependencies [d76be13]
- Updated dependencies [84f56a5]
- Updated dependencies [431b04c]
- Updated dependencies [5d88104]
- Updated dependencies [f04a9ef]
  - @ontrails/core@1.0.0-beta.19
  - @ontrails/cli@1.0.0-beta.19

## 1.0.0-beta.18

### Patch Changes

- @ontrails/cli@1.0.0-beta.18
- @ontrails/core@1.0.0-beta.18

## 1.0.0-beta.17

### Patch Changes

- 61497c5: Add v1-minimum public API examples for shipped surface entrypoints.
- Updated dependencies [3dc8254]
- Updated dependencies [61497c5]
  - @ontrails/core@1.0.0-beta.17
  - @ontrails/cli@1.0.0-beta.17

## 1.0.0-beta.16

### Minor Changes

- e991a5b: Add generic enum value aliases for CLI flags and migrate Warden command aliases onto the shared alias model.
- 25f3c5c: Add the dedicated `@ontrails/commander` adapter package and move the Commander runtime out of the `@ontrails/cli/commander` subpath. Extend the repo-local package-source guardrails to cover adapter package source as the Commander runtime moves under `adapters/`.

### Patch Changes

- 20d7a5c: Enforce the shared safe error projection policy for public error bodies, diagnostics, serialized payloads, and CLI stderr.
- df9a7d0: Add project-aware public export-map governance for @ontrails workspace docs,
  imports, root barrels, and bin-only package surfaces.
- Updated dependencies [73622ae]
- Updated dependencies [e991a5b]
- Updated dependencies [25f3c5c]
- Updated dependencies [6300f70]
- Updated dependencies [d172013]
- Updated dependencies [c3fc5c3]
- Updated dependencies [20d7a5c]
- Updated dependencies [be5fb46]
- Updated dependencies [e898cc4]
- Updated dependencies [3395234]
- Updated dependencies [bcdc484]
- Updated dependencies [ed171d5]
- Updated dependencies [49c2e7d]
- Updated dependencies [331e3a9]
- Updated dependencies [4399fdb]
- Updated dependencies [4b8d13b]
- Updated dependencies [fbd42fc]
- Updated dependencies [63d1aef]
- Updated dependencies [112b9f2]
- Updated dependencies [893025e]
- Updated dependencies [ed888e2]
- Updated dependencies [2e05e27]
- Updated dependencies [c8caa5e]
- Updated dependencies [f4b90c9]
- Updated dependencies [eec5e9d]
- Updated dependencies [4e75129]
- Updated dependencies [47505fe]
- Updated dependencies [ebd4434]
- Updated dependencies [863d473]
- Updated dependencies [344f2f7]
- Updated dependencies [26f9ffd]
- Updated dependencies [66056ac]
- Updated dependencies [0bad534]
- Updated dependencies [10eae9a]
- Updated dependencies [22c6c06]
  - @ontrails/core@1.0.0-beta.16
  - @ontrails/cli@1.0.0-beta.16

## 1.0.0-beta.15

Initial package placeholder.
