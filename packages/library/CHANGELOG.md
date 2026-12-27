# @ontrails/library

## 0.10.0

### Minor Changes

- [`2e81d7d`](https://github.com/outfitter-dev/trails/commit/2e81d7dd9f387f7151161cf0b55bb36cba17e8e4): Ask for a dry run on every surface. HTTP takes a `dryRun=true` query parameter and answers with an `x-trails-dry-run: true` header. MCP takes a `dryRun` argument and answers with `_meta['ontrails/dryRun']`. The library takes `{ dryRun: true }` as a second argument, which generated packages accept too. The typed client takes `{ dryRun: true }` as a call option, and remote commands show `--dry-run`. OpenAPI and MCP tool schemas list the option only on trails that write or destroy and support dry run. Asked for anywhere else, it is refused instead of ignored.

  Regenerate typed clients and library packages to use the option. The client checks the generated contract before sending, and returns an error saying the write may have happened when the server does not confirm the dry run. `fetchTransport` supports it, and `webSocketTransport` refuses it for now. `@ontrails/http/protocol` exports the parameter and header names for callers that must not load the server. `@ontrails/core` exports `trailDeclaresInputField`, which tells a surface whether the selected trail version has an input field of a given name.

  Breaking: HTTP and MCP read `dryRun` themselves. An HTTP request whose `dryRun` query parameter is not exactly `true` or `false`, or an MCP call whose `dryRun` argument is not a boolean, now fails. A trail whose own input has a `dryRun` field, on the object or any union branch, keeps it over MCP, and over HTTP when it reads input from the query. A call that selects an older version follows that version's input, on the CLI too. An MCP trailhead takes `dryRun` inside `input` and refuses it beside it.
- [`7dc8943`](https://github.com/outfitter-dev/trails/commit/7dc89439dbe4a7463b0dd5672f6f08f0d2d8e77c): Breaking: `compile()` now refuses `layers`, which it used to accept and leave out of the package. Attach them to the topo or the trail instead.

  The `include` and `exclude` you pass to `compile()` are now kept in the generated package, so an export name calls the trail it was compiled for. Regenerate your packages; they gain a `src/selection.ts` file. Callers of `createClient` and `call(id, …)` can narrow the compiled trails with their own `include` and `exclude`, but cannot add to them, also in a package compiled without either option. The new `deriveLibrarySelection` export does the same for a client you build yourself.
- [`0d6c06d`](https://github.com/outfitter-dev/trails/commit/0d6c06d8969a941c7826d8dfa3f8afd4963d084f): Breaking: `runLibraryResult`, and the `call(id, …)` function of a compiled package, now reach the same trails as the rendered exports. A trail the library rendering leaves out (internal visibility, a draft, an activated trail, or one removed by `include` or `exclude`) returns `LibraryNotFoundError` instead of running. Reach such a trail through an exported trail that composes it. An internal trail named exactly in `include` is exported as before, so it stays callable; for a compiled package, that is the `include` it was compiled with. A trail that only lost its export name to another trail also stays callable by id, in a compiled package as long as the caller selects both.
- [`f0de2ca`](https://github.com/outfitter-dev/trails/commit/f0de2ca2b679567cb0f812a3e8bf7b26694ea663): Keep a generated package's named methods on the version their types describe. The `createX(options)` factories, in the root and in `/result`, now refuse a `version` option, in the types and when called. Before, a factory took it and its methods returned the older version's output under the current version's types.

  **Upgrading:** Run `compile` again to regenerate the package. Where a caller passed `version` to a factory, remove it, or call the older version by trail ID with `call('parcel.quote', input, { version: 1 })` from `/result`. `surface(app, { version })` and `runLibraryResult` are unchanged.

### Patch Changes

- [`3e39999`](https://github.com/outfitter-dev/trails/commit/3e39999d4ae07f5b8c315a1c6d3afdf77626ac68): Add doc comments to the exports of the remaining packages that had none, and to `AssertionError` in `@ontrails/core`, so editors and the API reference describe them.
- [`84ab2b2`](https://github.com/outfitter-dev/trails/commit/84ab2b2808addab2d312d792a12add7c40fedbd2): Correct the package READMEs against the code: examples that no longer compiled, commands missing their required permit, and stale lists of options, exports and dependencies. New apps from `trails create` now name RPC as a surface that ships, and show the full `trails add trail` command instead of a script that only printed help.
- [`7dc8943`](https://github.com/outfitter-dev/trails/commit/7dc89439dbe4a7463b0dd5672f6f08f0d2d8e77c): Parse library input once. A trail or layer whose input schema transforms values received them transformed twice through `surface()` and `runLibraryResult()`. A call that selects an earlier `version` is now checked against that version's input instead of the current one. Layer input is checked and passed on for such a call too, also when the version is part of the id, as in `note.list@1`. If that version declares a field with the same name as a layer field, the layer field takes a prefixed name, such as `auditReason`.
- [`d4e07c0`](https://github.com/outfitter-dev/trails/commit/d4e07c032d3418cd643be65db48edaee56560b63): Say what each package is for in its npm description, and name the family it belongs to.

## 0.9.0

No changes in this release.

## 0.8.0

### Patch Changes

- [`d217c37`](https://github.com/outfitter-dev/trails/commit/d217c372e01468293fec44ddc65bb326bc666139): Enforce `allowedSurfaces` exclusion in `runLibraryResult` so trails excluded from the library surface (such as CLI-only `auth.status`, `auth.logout`, and `auth.login`) reject with `LibraryNotFoundError` (`NotFoundError`) instead of falling through to execution.

## 0.7.0

### Patch Changes

- [`eeee154`](https://github.com/outfitter-dev/trails/commit/eeee154362b2c46700704fcfd457b728a91ae7b9): Contribute a canonical `auth.login` trail from static app auth configuration, with an injectable local interaction port and safe receipt output. Carry explicit `allowedSurfaces` availability through shared derivation and stored facts so CLI-only trails stay unavailable through HTTP, MCP, RPC and library exports, including expanded app bindings. Preserve historical `surfaces` hints and make survey, parity and governance readers honor effective availability.

  Resolve CLI aliases against the same available trails in runtime and stored facts. Cloudflare Worker resource selection respects HTTP and MCP availability while retaining resources reached through composition.

## 0.6.0

No changes in this release.

## 0.5.0

### Patch Changes

- [`d45be0c`](https://github.com/outfitter-dev/trails/commit/d45be0c4c3382077c96c16707fd7e42fd1a586ba): Check generated runtime method lookups so root and Result functions, including resource factories, compile with `noUncheckedIndexedAccess`. Enable the flag in generated packages and report missing rendered methods when the source topo has drifted.

## 0.4.1

No changes in this release.

## 0.4.0

No changes in this release.

## 0.3.0

No changes in this release.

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

- [`79d12ca`](https://github.com/outfitter-dev/trails/commit/79d12cae392436e21a1125f3517e08a6b38d12d0): Support the approved initial release on `latest` at `0.2.0`: recognize the unpublished `1.0.0` source reset and the old beta tag predecessor, while retaining downgrade guards for every other transition and requiring manual publication.

  Recognize the approved manual version PR in publication discovery with exact repository, branch, version, and label checks; preserve the normal bot-generated release path.

  Keep the generated Homebrew formula on version scheme 1 so ordinary upgrades move from the beta line to 0.2.0 and continue through subsequent releases.

  Derive generated library runtime ranges from the installed compiler package version so emitted libraries follow the 0.2.x release line and future version changes.
- [`b3ddf91`](https://github.com/outfitter-dev/trails/commit/b3ddf918ada8211f44983512e2bbdfbc5b66d722): Prepare the first normal Trails release at `0.2.0` on `latest`, replacing the unpublished 1.0.0 source release. The target advances the original `0.1.0` source minor, which was never published under the current package names. Public packages remain in lockstep. Update consumer installation guidance and provide a temporary manifest bridge for old 1.0 beta sources. Published beta versions remain unchanged; minor 0.x releases may carry documented breaking changes.

  The `1.0.0` section retained below records an unpublished preparation, not an npm release. Its accumulated changes are included in `0.2.0`; the section remains as source history alongside the published beta entries.

## 1.0.0

### Minor Changes

- [`5adb995`](https://github.com/outfitter-dev/trails/commit/5adb99551c2dda6190d46cce7f60bb08d63c99aa): Complete the v1 hard cutover from the authored `blaze` field to
  `implementation` across trail contracts, surface projections, tests, examples,
  and public source-analysis helpers. Existing applications must rename authored
  trail behavior fields and direct trail-object access before upgrading.
- [`88a6a62`](https://github.com/outfitter-dev/trails/commit/88a6a62a9e9e230ca6d368fa78dc3ece6c816204): Complete the v1 classification-first cutover from projection/project vocabulary
  to derive/derived for contract-owned fact production and render/rendered for
  surface presentation. Public type, helper, rule, relation, and report names move
  without compatibility aliases; ordinary repository/project nouns remain
  explicit preserves or structured review inventory.

### Patch Changes

- [`8097663`](https://github.com/outfitter-dev/trails/commit/80976636d0c40edb92ff458053818050043e7c9e): Project typed layer inputs through the library surface and generated packages. The runtime now validates the combined public input, routes layer-owned fields into per-layer input slots, and generated packages share one held client across root and result subpaths while avoiding Bun-only ambient type assumptions in their emitted tsconfig.
- [`b1fbe57`](https://github.com/outfitter-dev/trails/commit/b1fbe574e6f44d1fecb5e3a000270955c0a77b7b): Publish Bun-validated package tarballs through an npm trusted-publishing adapter
  binding, add exact repository metadata for each public workspace package, and
  correct the native Bun release descriptor to its pack-only runtime boundary.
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

- [`f9533a4`](https://github.com/outfitter-dev/trails/commit/f9533a4ef7392201c71d7f751361b4f7177eeacb): Keep public error projection shared and redacted while using transport-neutral CLI vocabulary and preserving safe topo diagnostics in structured output.
- [`d4c8600`](https://github.com/outfitter-dev/trails/commit/d4c86009af44348d16bb78cae72054487baf0538): Make the library surface package publishable so generated Trails libraries can depend on the shared runtime-backed surface outside the monorepo.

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

### Patch Changes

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

## 1.0.0-beta.39

## 1.0.0-beta.38

## 1.0.0-beta.37

## 1.0.0-beta.36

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

- 8097663: Project typed layer inputs through the library surface and generated packages. The runtime now validates the combined public input, routes layer-owned fields into per-layer input slots, and generated packages share one held client across root and result subpaths while avoiding Bun-only ambient type assumptions in their emitted tsconfig.
- d4c8600: Make the library surface package publishable so generated Trails libraries can depend on the shared runtime-backed surface outside the monorepo.
- Updated dependencies [c36aca9]
- Updated dependencies [3befcf1]
- Updated dependencies [a4f9cf6]
- Updated dependencies [9bcf34e]
  - @ontrails/core@1.0.0-beta.25

## 1.0.0-beta.24

Initial prerelease changelog for the library surface package.
