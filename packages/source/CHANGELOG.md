# @ontrails/source

## 0.10.0

### Minor Changes

- [`3de8829`](https://github.com/outfitter-dev/trails/commit/3de88294888420621c0639b013264ba4c3e70522): `trails draft promote` updates relative imports of a renamed file in `.ts` and `.tsx` files, whichever of these extensions they use: `.js`, `.ts`, `.jsx`, `.tsx`, or none. It leaves `node_modules`, `dist`, and `.git` directories alone at any depth, and accepts only an established ID for `--to-id`: segments of letters, digits, `_`, or `-`, joined by `.`, `/`, or `:`. Promotion, `trails revise`, and `trails deprecate` stop before writing when a file they must edit is not valid UTF-8, and keep a byte order mark.

  `@ontrails/source` exports `decodeSourceText`, which returns null for bytes that are not valid UTF-8.
- [`bde5d56`](https://github.com/outfitter-dev/trails/commit/bde5d56ee24416404f8eb92b2e9ec605e19e41be): Warden now checks the implementation that a fork entry under `versions` keeps. These rules read each live fork against its own declarations and name it in findings, such as `invite.create@1`: `composes-declarations`, `resource-declarations`, `resource-exists`, `fires-declarations`, `intent-propagation`, `no-throw-in-implementation`, `implementation-returns-result`, `no-throw-in-detour-recover` and `unreachable-detour-shadowing`. An app with versioned trails can see new findings. A trail that only a fork composes no longer counts as unused.

  `@ontrails/source` exports `findTrailForks` and `findTrailDefinitionsWithForks` for custom rules.

### Patch Changes

- [`124bd99`](https://github.com/outfitter-dev/trails/commit/124bd991fa97d3463106abe7f2e830fd82315e22): Add doc comments to exports that had none, including `topo`, `executeTrail`, `Layer`, `schedule` and `webhook`. Editors now show a description for them.
- [`ae1dede`](https://github.com/outfitter-dev/trails/commit/ae1dededfd4e1ef2448df69b3cb74b31d5afb617): Add doc comments to the last exports that had none.
- [`7a088dd`](https://github.com/outfitter-dev/trails/commit/7a088dd2ba7d96f06271b032a61e326b23dff62c): Add doc comments to the exports of `@ontrails/trails` and `@ontrails/source` that had none, so editors and the API reference describe them.
- [`84ab2b2`](https://github.com/outfitter-dev/trails/commit/84ab2b2808addab2d312d792a12add7c40fedbd2): Correct the package READMEs against the code: examples that no longer compiled, commands missing their required permit, and stale lists of options, exports and dependencies. New apps from `trails create` now name RPC as a surface that ships, and show the full `trails add trail` command instead of a script that only printed help.
- [`d4e07c0`](https://github.com/outfitter-dev/trails/commit/d4e07c032d3418cd643be65db48edaee56560b63): Say what each package is for in its npm description, and name the family it belongs to.
- [`34b8862`](https://github.com/outfitter-dev/trails/commit/34b886265dc8263a0d6efb926d41383a27197a14): Format the code examples in the package READMEs the way the repository formats its source. The examples do the same thing as before.
- [`0d6c06d`](https://github.com/outfitter-dev/trails/commit/0d6c06d8969a941c7826d8dfa3f8afd4963d084f): `applySourceEdits` returns the right text when edits share an offset. An insertion and a replacement that start at the same offset are both applied, in either listing order, with the insertion first. Insertions at one offset keep the order they were given in; they came out reversed before. `validateSourceEdits` orders edits by start and then by end.
- [`7f6c814`](https://github.com/outfitter-dev/trails/commit/7f6c814c35e71cd352ecb00774f121173fd06719): Regrade identifier renames now send a constructor parameter property, such as `constructor(public name: string)`, to review instead of rewriting it, because the rename would also change a public class property.

  `walkWithScopeContext` now finds interfaces, type aliases, type parameters, enums and constructor parameter properties as declarations. `@ontrails/source` uses `oxc-walker` 1.1, which installs six fewer packages.
- [`14f3262`](https://github.com/outfitter-dev/trails/commit/14f326258b1f6a3abd73e5e8436bf9306b606976): Breaking: Warden now reads implementations passed by name. `implementation: run` and shorthand `implementation` get the same checks as an inline function when the function is in the same file, so a trail that was skipped before can report new errors. Fix each one as you would for an inline function. If `implementation-returns-result` reports a return whose type Warden cannot trace, such as the result of an unannotated helper, annotate the implementation, the helper, or the local value with `Result<...>`. When the function is imported, its declarations are no longer called unused. `findImplementationBodies` takes the file's AST as an optional second argument to resolve a trail config.
- [`14f3262`](https://github.com/outfitter-dev/trails/commit/14f326258b1f6a3abd73e5e8436bf9306b606976): Breaking: Warden now fails on a TypeScript file it cannot parse and on any file it scans but cannot read, with one `source-parse` error for the file, instead of reporting it as clean. Fix the syntax or the file permissions, or leave the file out with `--scope-exclude`. Files left out with `--scope-exclude` or `--drafts` are not reported.
- [`c740e59`](https://github.com/outfitter-dev/trails/commit/c740e5955b379b44a7cf49c9431ad4b49be51de2): Warden has a new `shape-clone` rule. It warns when modules of different published packages export the same object type or Zod object schema, under any name. Field names, optional fields and types must all match. The rule runs only in the Trails repository, like `duplicate-exported-symbol`.

  `WardenFixEdit`, `TopoGraphOverlayRegistration`, `CollectedSource` and `SkippedSource` are now aliases of the `SourceEdit`, `Overlay`, `CollectedSourceFile` and `SkippedSourceEntry` types they copied. Their fields are unchanged.
- [`315cb40`](https://github.com/outfitter-dev/trails/commit/315cb40dffb948b82feecedab62d35cde11072d4): Use one name in the READMEs: Wayfinder is the feature, and `wayfind` is its command and trail-ID prefix.

## 0.9.0

No changes in this release.

## 0.8.0

### Minor Changes

- [`e8ea788`](https://github.com/outfitter-dev/trails/commit/e8ea788ebebd90506288b00e5c671ea84e2e14e9): Allow `resource()` definitions to declare typed upstream `resources` dependencies with topological `createResources()` resolution, shared singleton reuse, cycle detection, reverse-order `drainResources()`, source AST extraction, and `trails.lock` topography recording.

## 0.7.0

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.1

### Patch Changes

- [`208c966`](https://github.com/outfitter-dev/trails/commit/208c9664c6061faef143f059d6ae8ca7736a905b): Expose generic AST type arguments, reference names, parameter names, intersection and union members, inline import qualifiers, and static/optional member flags through curated accessors for source analysis. Collect identifier targets in binding and assignment patterns.

## 0.4.0

No changes in this release.

## 0.3.0

No changes in this release.

## 0.2.5

No changes in this release.

## 0.2.4

### Patch Changes

- [`b155fde`](https://github.com/outfitter-dev/trails/commit/b155fde9aa271ead2e76d675f2d281e28c9289f4): Report a directory that disappears between listing and reading as `vanished-directory` instead of `unreadable-directory` in `collectSourceTree`. Permission and other read failures still report `unreadable-directory`. Static project identity discovery now rescans, up to three attempts, when a directory vanishes mid-walk. A removed directory, such as a parallel test's temp dir, drops out of the next listing, and a renamed one, including one holding a `trails.config.*` marker, is found under its new path. Churn that outlasts the retries still fails closed. Regrade also fails closed on both reasons, because a vanished directory may have been renamed and its sources would otherwise escape a prepared run or apply.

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

- [`90d394c`](https://github.com/outfitter-dev/trails/commit/90d394c005fdf6b898ba7052d0b56755af0f4954): Derive nested worktree, repository, and submodule collection boundaries in the
  shared Source walker. Regrade and Warden now observe one directly targeted
  working tree per run, and Regrade audit summaries expose boundary skip counts.
- [`54d259b`](https://github.com/outfitter-dev/trails/commit/54d259be81fb6c41d85be48a6cb2100c746a7126): Expose parser-native comment spans from `parseWithDiagnostics` so source-aware
  tooling can distinguish exact JavaScript and TypeScript comment trivia without
  reimplementing a lexer.

  Use the shared spans in Warden's public-example rule while keeping leading
  comment ownership fail-closed across JavaScript line terminators.

- [`88a6a62`](https://github.com/outfitter-dev/trails/commit/88a6a62a9e9e230ca6d368fa78dc3ece6c816204): Complete the v1 classification-first cutover from projection/project vocabulary
  to derive/derived for contract-owned fact production and render/rendered for
  surface presentation. Public type, helper, rule, relation, and report names move
  without compatibility aliases; ordinary repository/project nouns remain
  explicit preserves or structured review inventory.
- [`35cbe28`](https://github.com/outfitter-dev/trails/commit/35cbe289db46539b3689dbf6cf8ab0e5d9a1b09c): Found `@ontrails/source` as the shared source-code AST kernel for parsing,
  walking, locations, edits, literals, and generic Trails syntax recognition.
  Warden, Regrade, Wayfinder, and the Trails operator now import those shared
  mechanics from `@ontrails/source`; the legacy Warden AST route is removed by the
  stacked hard cutover.

### Patch Changes

- [`1679687`](https://github.com/outfitter-dev/trails/commit/1679687219431c38cdc7f46de8de60ccac49fd3c): Add Config-owned static `workspace.apps` identity with bounded, non-executing TypeScript extraction, shared data-format validation, convention-derived app entries, and normalized project paths. Type-only wrappers remain transparent, unrelated deployment expressions stay outside identity proof, duplicate identity keys fail before parser collapse, separator aliases cannot create competing app-root owners, and Source preserves declared submodule boundaries when their checkouts are absent. YAML workspace identity must stay literal, JSON-compatible data: alias references and merge keys inside the workspace subtree now fail closed before identity resolution instead of collapsing silently at parse time, while an anchor definition that nothing references stays inert and cannot alter the resolved identity. Invalid discovery start directories also fail closed: a start path that is missing or is not a directory now raises a typed `ValidationError` naming it instead of silently walking up to an ancestor project's identity.
- [`f556559`](https://github.com/outfitter-dev/trails/commit/f556559b9e8645cf0d2b1763e199ce6efec8ea29): Carries the curated typed AST node guards into `@ontrails/source` so source
  consumers can narrow common OXC node shapes without assertion casts.
- [`b1fbe57`](https://github.com/outfitter-dev/trails/commit/b1fbe574e6f44d1fecb5e3a000270955c0a77b7b): Publish Bun-validated package tarballs through an npm trusted-publishing adapter
  binding, add exact repository metadata for each public workspace package, and
  correct the native Bun release descriptor to its pack-only runtime boundary.
- [`3531b58`](https://github.com/outfitter-dev/trails/commit/3531b58ba5320753d6d2594257ef71bc950d28a1): Add the advisory captured-kernel Warden rule for ownership review when a public
  subpath re-exports package internals and multiple production workspaces consume
  that subpath, including import-then-export barrels that preserve the internal
  binding through a local alias or default export.

  Expose typed import-kind inspection from `@ontrails/source` so project rules
  can keep erased type bindings separate from runtime exports.

- [`10f2492`](https://github.com/outfitter-dev/trails/commit/10f24928d3bc9d995abf7aa261ecf515c295855d): Own the `wayfind.outline` implementation in the Trails operator app while preserving the existing `trails wayfind file <file> --outline` CLI and MCP composition behavior, and document `@ontrails/source` as the operator's live-source analysis kernel.
- [`35e5fed`](https://github.com/outfitter-dev/trails/commit/35e5fedd228e498783f479f0dd502e2f3ec772b8): Fold the Wayfinder graph-read catalog into `@ontrails/topography`. Wayfind
  remains the product, trail-id, CLI, and MCP brand, but there is no longer an
  `@ontrails/wayfinder` package to install or import. Programmatic consumers
  should move imports such as `wayfinderTopo`, `wayfindOverviewTrail`,
  `loadWayfinderArtifacts`, and the Wayfinder filter/provenance types to
  `@ontrails/topography`.

  Expose that package move as a governed Regrade transition so exact
  `@ontrails/wayfinder` imports can move safely while product vocabulary and near
  routes remain unchanged for review. Regrade routes package manifests through
  structured review instead of rewriting dependency keys as plain text.

  The Trails operator now reads all `wayfind.*` query trails and artifact helpers
  from `@ontrails/topography` while preserving the existing CLI/MCP schemas,
  route IDs, output shapes, and internal trail visibility.

- [`3a65ae3`](https://github.com/outfitter-dev/trails/commit/3a65ae363e05b7589f4a9876da4346886353b48c): Rename the durable graph substrate package from `@ontrails/topographer` to
  `@ontrails/topography` after folding Wayfind graph queries into that owner.

  Update imports to `@ontrails/topography` or
  `@ontrails/topography/backend-support`. The pre-1.0 cutover does not ship a
  compatibility package. TopoGraph, lock, topo-store, semantic diff, and Wayfind
  APIs keep their existing contracts, and the `trails wayfind` CLI and MCP names
  remain unchanged.

  The governed package-route transition moves legacy `@ontrails/wayfinder`
  imports directly to `@ontrails/topography`; it does not emit the retired
  intermediate `@ontrails/topographer` route.

## 1.0.0-beta.50

## 1.0.0-beta.49

## 1.0.0-beta.48

## 1.0.0-beta.47

### Minor Changes

- [`90d394c`](https://github.com/outfitter-dev/trails/commit/90d394c005fdf6b898ba7052d0b56755af0f4954): Derive nested worktree, repository, and submodule collection boundaries in the
  shared Source walker. Regrade and Warden now observe one directly targeted
  working tree per run, and Regrade audit summaries expose boundary skip counts.

## 1.0.0-beta.46

### Minor Changes

- [`54d259b`](https://github.com/outfitter-dev/trails/commit/54d259be81fb6c41d85be48a6cb2100c746a7126): Expose parser-native comment spans from `parseWithDiagnostics` so source-aware
  tooling can distinguish exact JavaScript and TypeScript comment trivia without
  reimplementing a lexer.

  Use the shared spans in Warden's public-example rule while keeping leading
  comment ownership fail-closed across JavaScript line terminators.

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

- [`35cbe28`](https://github.com/outfitter-dev/trails/commit/35cbe289db46539b3689dbf6cf8ab0e5d9a1b09c): Found `@ontrails/source` as the shared source-code AST kernel for parsing,
  walking, locations, edits, literals, and generic Trails syntax recognition.
  Warden, Regrade, Wayfinder, and the Trails operator now import those shared
  mechanics from `@ontrails/source`; the legacy Warden AST route is removed by the
  stacked hard cutover.

### Patch Changes

- [`3531b58`](https://github.com/outfitter-dev/trails/commit/3531b58ba5320753d6d2594257ef71bc950d28a1): Add the advisory captured-kernel Warden rule for ownership review when a public
  subpath re-exports package internals and multiple production workspaces consume
  that subpath, including import-then-export barrels that preserve the internal
  binding through a local alias or default export.

  Expose typed import-kind inspection from `@ontrails/source` so project rules
  can keep erased type bindings separate from runtime exports.

- [`10f2492`](https://github.com/outfitter-dev/trails/commit/10f24928d3bc9d995abf7aa261ecf515c295855d): Own the `wayfind.outline` implementation in the Trails operator app while preserving the existing `trails wayfind file <file> --outline` CLI and MCP composition behavior, and document `@ontrails/source` as the operator's live-source analysis kernel.
- [`35e5fed`](https://github.com/outfitter-dev/trails/commit/35e5fedd228e498783f479f0dd502e2f3ec772b8): Fold the Wayfinder graph-read catalog into `@ontrails/topography`. Wayfind
  remains the product, trail-id, CLI, and MCP brand, but there is no longer an
  `@ontrails/wayfinder` package to install or import. Programmatic consumers
  should move imports such as `wayfinderTopo`, `wayfindOverviewTrail`,
  `loadWayfinderArtifacts`, and the Wayfinder filter/provenance types to
  `@ontrails/topography`.

  Expose that package move as a governed Regrade transition so exact
  `@ontrails/wayfinder` imports can move safely while product vocabulary and near
  routes remain unchanged for review. Regrade routes package manifests through
  structured review instead of rewriting dependency keys as plain text.

  The Trails operator now reads all `wayfind.*` query trails and artifact helpers
  from `@ontrails/topography` while preserving the existing CLI/MCP schemas,
  route IDs, output shapes, and internal trail visibility.

- [`3a65ae3`](https://github.com/outfitter-dev/trails/commit/3a65ae363e05b7589f4a9876da4346886353b48c): Rename the durable graph substrate package from `@ontrails/topographer` to
  `@ontrails/topography` after folding Wayfind graph queries into that owner.

  Update imports to `@ontrails/topography` or
  `@ontrails/topography/backend-support`. The pre-1.0 cutover does not ship a
  compatibility package. TopoGraph, lock, topo-store, semantic diff, and Wayfind
  APIs keep their existing contracts, and the `trails wayfind` CLI and MCP names
  remain unchanged.

  The governed package-route transition moves legacy `@ontrails/wayfinder`
  imports directly to `@ontrails/topography`; it does not emit the retired
  intermediate `@ontrails/topographer` route.
