# @ontrails/store

## 0.10.0

### Minor Changes

- [`bf37099`](https://github.com/outfitter-dev/trails/commit/bf37099c2579709bf10cc1d7cc92ad1906672b82): Fix the examples, output and flags of the trails that `crud()` and `deriveTrail()` derive.

  - **Breaking:** a derived `delete` now answers `{ deleted: boolean }` instead of nothing. `deleted` is false when no record had that ID, which is still not an error. A custom `delete` implementation must return the same shape, and a caller that expected an empty answer must accept an object. `trails compile` reports the changed output as breaking: add a version entry, or accept it with `--force`.
  - Derived examples pass `testAll(app)` when the store sets the ID, a timestamp or a version. They compare only the fields a caller can know. A versioned table keeps its create, read, update and list examples.
  - When callers choose the ID, the derived `create` example uses an ID that no fixture has.
  - A nullable field now has a CLI flag. A flag cannot spell `null`, so pass that with `--input-json` or the positional JSON argument. `Field` reports `nullable`.
- [`5cd5ff5`](https://github.com/outfitter-dev/trails/commit/5cd5ff5769697d64ebb5e84c3ec4397486e7220f): Breaking: the JSON file store returns `z.date()` fields as dates after a restart and for generated `createdAt` and `updatedAt`, where it returned ISO strings before, and matches a date filter by time. If you worked around the strings with `new Date(row.createdAt)`, that still works; code that calls string methods or compares with a string must use the date. Fields declared as `z.string()` stay strings. Dates inside objects and arrays are covered; a date inside a union or a record is still a string.

  Adapter authors can import the same step, `reviveStoredDates`, from `@ontrails/store/adapter-support`.
- [`5cd5ff5`](https://github.com/outfitter-dev/trails/commit/5cd5ff5769697d64ebb5e84c3ec4397486e7220f): Breaking: the JSON file store throws `ConflictError` when an `upsert` carries an expected `version` and no row with that identity exists, as the Drizzle and D1 stores do. Before, it created the row at version 1. `reconcile()`, which passes a version, can no longer create a missing row either. To create a row, leave `version` out of the `upsert`; this includes entities copied from another table and `version` values returned by a `sync()` `transform`.

  `sync()` without a `transform` no longer passes the source row's `version` to the target, so it creates and updates rows in a versioned table on every store. It also leaves fields that only the target has as they are, instead of resetting them to their defaults.

  `createStoreAccessorContractCases` checks the missing-row case for every versioned table, so a custom store adapter that creates the row fails its contract tests until it throws `ConflictError`.
- [`2a5e4a5`](https://github.com/outfitter-dev/trails/commit/2a5e4a5885d5e85ef07d673685f6adb5e9111608): Support dry run in the JSON file and Drizzle SQLite stores. CRUD trails, and any trail that writes only through these stores, offer `--dry-run` with no declaration. A dry run reads real rows, sees its own changes, and leaves the stored data alone. The Drizzle store works on an in-memory copy of the database, which also covers its `query()` handle. Read-only Drizzle resources are marked `access: 'readonly'`.

  Breaking: neither store creates its file when the resource is created. The JSON file store writes a table's file on its first change. `connectDrizzle` creates the database, its schema and its `seed` rows on the first query, so a schema or seed problem surfaces there. Creating the resource still fails when the path can't be used.
- [`88a6b32`](https://github.com/outfitter-dev/trails/commit/88a6b32ade27d498bd3e85f2bee1874c2d258b33): D1 and SQLite stores run a schema's transforms once, on the values a write supplies. Before, every read ran them again on the stored value, and so did a write that started from a stored row, so a transform that adds a prefix added it again each time. Reads still bring back dates, fill in the defaults of fields added later and check the row. An update leaves the fields it does not name as they were saved.

  A row saved before its field got a transform, such as `trim()` or `toLowerCase()`, is now read as it was saved. Write the field again to transform it.

  For adapter authors, `@ontrails/store/adapter-support` adds `readStoredEntity` and `mergeStoredEntity`, and `@ontrails/store/testing` adds `createSavedValueContractCases`.

### Patch Changes

- [`0e5c7df`](https://github.com/outfitter-dev/trails/commit/0e5c7df6e5346bd8b20a3ba5d28184a8d3d1a2fd): Stores on D1 now have `insert` and `update`, like SQLite stores from `@ontrails/drizzle`, so a trail that uses them runs on both without a change. `insert` rejects with an `AlreadyExistsError` when the row exists. `update` sets only the given fields, keeps a concurrent change to another field, and answers `null` for a missing row. Both send the store's change signals, and the in-memory mock behaves the same. The trails from `crud()` use them on D1 without a change in your app. A create with an identity that exists now fails with an `AlreadyExistsError`. Before, it replaced the row.
- [`c2180df`](https://github.com/outfitter-dev/trails/commit/c2180dfd9f094de19de3a926b94b3aed50ba8240): Add `@ontrails/deploy`, which records what an app needs from any deploy provider in `trails.lock`. Export `deployOverlay`, or `createDeployOverlay(host)` for an app that serves MCP or static assets, in `trailsOverlays`. `trails compile` then writes resources by role, triggers, host shape and secret names to `overlays.deploy`.

  Cloudflare native resources and the Drizzle and JSON file stores now carry a `role` field that this overlay reads. `createCloudflareOverlay(host, { secrets })` accepts the secret names of a resource whose config schema cannot be read, such as `authResource`; before, such an app could not compile the overlay.

  `overlays["deploy.cloudflare"]` now includes the resources a webhook source declares for `verify`, and what those and other declared resources depend on, which it left out before. An app that calls `registerEnvBinding` on its own resource can set the `role` field to have the binding rendered; the `cloudflare.service` metadata still works. The other facts do not change; run `trails compile` after upgrading.
- [`eaa88d8`](https://github.com/outfitter-dev/trails/commit/eaa88d8a515743527e1bc19070f3ea5338d55b56): A derived `update` trail no longer undoes a concurrent edit on a store without its own `update`, such as Cloudflare D1 or a JSON file. On a versioned table it writes only if the row is still the one it read, and otherwise starts over from the new row, up to five times. The retry is a detour on `ConflictError`, so it shows in `trails.lock`; run `trails compile` after you upgrade. A detour that you author for `ConflictError` comes first. A row that was deleted in between stays deleted, and the trail returns `NotFoundError`. An update that names no field now returns `ValidationError` there, as it does on Drizzle. An `update` implementation you pass to `crud()` is never retried with the derived one.
- [`124bd99`](https://github.com/outfitter-dev/trails/commit/124bd991fa97d3463106abe7f2e830fd82315e22): Add doc comments to exports that had none, including `topo`, `executeTrail`, `Layer`, `schedule` and `webhook`. Editors now show a description for them.
- [`3e39999`](https://github.com/outfitter-dev/trails/commit/3e39999d4ae07f5b8c315a1c6d3afdf77626ac68): Add doc comments to the exports of the remaining packages that had none, and to `AssertionError` in `@ontrails/core`, so editors and the API reference describe them.
- [`db8e5d6`](https://github.com/outfitter-dev/trails/commit/db8e5d6d9b7e2958442881c9300968520e614b40): Package READMEs and Warden rule guidance point at the current documentation pages, such as `docs/guides/testing.md` and `docs/concepts/architecture.md`.
- [`84ab2b2`](https://github.com/outfitter-dev/trails/commit/84ab2b2808addab2d312d792a12add7c40fedbd2): Correct the package READMEs against the code: examples that no longer compiled, commands missing their required permit, and stale lists of options, exports and dependencies. New apps from `trails create` now name RPC as a surface that ships, and show the full `trails add trail` command instead of a script that only printed help.
- [`d947dfb`](https://github.com/outfitter-dev/trails/commit/d947dfbe213177f7b4d01d7b7e27271b2f288618): `@ontrails/drizzle/postgres` keeps a store in Postgres, through Drizzle and `pg`. `connectPostgres()` and `connectReadOnlyPostgres()` take a connection string, or a function that returns a `pg` pool. `renderPostgresSchemaSql()` renders the tables and indexes as a first migration. `pg` is an optional peer, needed only for this subpath. The store README names the new binding.
- [`5cd5ff5`](https://github.com/outfitter-dev/trails/commit/5cd5ff5769697d64ebb5e84c3ec4397486e7220f): The JSON file store replaces a table file in one step, so a reader or an interrupted process never leaves or sees half a file. A table file that cannot be replaced that way, such as one in a read-only directory or mounted on its own, is still written in place. The replaced file belongs to the user that runs the process. Overlapping connections to one directory also load one at a time. Before, a connection that finished loading late could replace newer rows and lose a committed write.
- [`5cd5ff5`](https://github.com/outfitter-dev/trails/commit/5cd5ff5769697d64ebb5e84c3ec4397486e7220f): The JSON file store saves the schema defaults of fields left out when `upsert` or `insert` creates a row, as the Drizzle and D1 stores do. A row that `sync()` creates in a table with more fields than its source is therefore complete.
- [`63b0918`](https://github.com/outfitter-dev/trails/commit/63b09188585e83e2886703bb92c00c711520f6b8): Fix two JSON file store definitions that open the same table in one process. Each connection now fills defaults and reads stored dates by its own schema. Before, the second connection used the first definition's schema.
- [`d4e07c0`](https://github.com/outfitter-dev/trails/commit/d4e07c032d3418cd643be65db48edaee56560b63): Say what each package is for in its npm description, and name the family it belongs to.
- [`24ec72a`](https://github.com/outfitter-dev/trails/commit/24ec72a9c9adba67aa24194f3173cf6e13ea811e): Keep the reconcile factory's existing input and output types when Bun checks the store source with TypeScript 7.
- [`34b8862`](https://github.com/outfitter-dev/trails/commit/34b886265dc8263a0d6efb926d41383a27197a14): Format the code examples in the package READMEs the way the repository formats its source. The examples do the same thing as before.
- [`5cd5ff5`](https://github.com/outfitter-dev/trails/commit/5cd5ff5769697d64ebb5e84c3ec4397486e7220f): `createStoreAccessorContractCases` accepts `partialInput`, which adds a case that an `upsert` keeps the stored value of a field it leaves out.
- [`8a9cdb5`](https://github.com/outfitter-dev/trails/commit/8a9cdb541a33f3126767743f2b6e343142eb157b): Explain in the README what each binding does with stored data when a schema changes.
- [`c2faa05`](https://github.com/outfitter-dev/trails/commit/c2faa0541c2744366f375480dd812afb23d2c092): A date that a schema passes to a transform, such as `z.date().transform((date) => date)`, comes back from a D1 or SQLite store as a date again instead of as text. Reading a row now runs only the transform itself on the saved value, not the schemas in front of it, so this also works when those would no longer accept their own result. A write saves exactly what the schema returned: it no longer passes the new values through the code that reads saved rows.

  If a D1 table's identity field has a transform that changes its own result, such as one that adds a prefix, the released version applied it twice. Rows saved then keep the identity they have, and the same input now gives the identity with the transform applied once. Rename those rows before you upgrade if you look them up or insert them again by the original input.
- [`4de9a7e`](https://github.com/outfitter-dev/trails/commit/4de9a7ea9a03539f1634ec58c2d1886c1693fc81): Remove temporary directories that were left behind. The JSON file store's mock now deletes its directory when seeding fails, and updating the release pull request body deletes the directory it writes the body to.
- [`dc4d81a`](https://github.com/outfitter-dev/trails/commit/dc4d81a931c76bff24c4efbe577f9db336e94174): The package READMEs now cover what only each package owns, and link to the new Stores guide and the rewritten Warden guide for the steps. The store README says why `fixtures` on a table passed to `crud()` make the derived create example fail, and the Drizzle README says that an existing table is never altered.

## 0.9.0

No changes in this release.

## 0.8.0

No changes in this release.

## 0.7.0

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.1

No changes in this release.

## 0.4.0

No changes in this release.

## 0.3.0

No changes in this release.

## 0.2.5

### Patch Changes

- [`3aeec25`](https://github.com/outfitter-dev/trails/commit/3aeec2536b4cca43890e358dd4d3bff8705216de): Emit scoped store-derived created, updated, and removed signals for successful JSON-file mutations through `db.from(ctx)`. Classify changes under the existing table lock, await emission after persistence, and keep failed writes and raw connections silent. Emission and diagnostic failures do not mask persisted writes.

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

- [`3395234`](https://github.com/outfitter-dev/trails/commit/33952349f2d475b170376a63587c89e50be3247a): Move store adapter-binding helpers to `@ontrails/store/adapter-support` and topographer direct database/admin helpers to `@ontrails/topographer/backend-support`, keeping root exports focused on contract-level APIs.
- [`6300f70`](https://github.com/outfitter-dev/trails/commit/6300f709bb6dffc0e6cc82479fe8d0204c52bbba): BREAKING: rename the shared store backend option type from `StoreConnectorOptions` to `StoreAdapterOptions`.

### Minor Changes

- [`69057e9`](https://github.com/outfitter-dev/trails/commit/69057e9348006b2b70c9f6237572a5aa8de3ee1f): Add hierarchical CLI command trees and structured input, enforce established-only topo exports across surfaces, move developer topo and tracing state onto shared `trails.db` with pins and maintenance flows, and ship schema-derived stores through `@ontrails/store` and its Drizzle runtime.
- [`5adb995`](https://github.com/outfitter-dev/trails/commit/5adb99551c2dda6190d46cce7f60bb08d63c99aa): Complete the v1 hard cutover from the authored `blaze` field to
  `implementation` across trail contracts, surface projections, tests, examples,
  and public source-analysis helpers. Existing applications must rename authored
  trail behavior fields and direct trail-object access before upgrading.
- [`88a6a62`](https://github.com/outfitter-dev/trails/commit/88a6a62a9e9e230ca6d368fa78dc3ece6c816204): Complete the v1 classification-first cutover from projection/project vocabulary
  to derive/derived for contract-owned fact production and render/rendered for
  surface presentation. Public type, helper, rule, relation, and report names move
  without compatibility aliases; ordinary repository/project nouns remain
  explicit preserves or structured review inventory.
- [`6712075`](https://github.com/outfitter-dev/trails/commit/67120754df3f614c7f4dd98be1fa0ba9d69b7765): Complete the v1 hard cutover from the `contour` domain-object declaration
  vocabulary to `entity` across contracts, topo facts, store helpers, Warden,
  Wayfinder, operator surfaces, examples, and generated locks. Existing
  applications must rename contour APIs, run `trails dev reset --yes` to discard
  pre-cutover local Topographer snapshots, and then recompile committed
  `trails.lock` artifacts before upgrading. Those derived snapshots are
  intentionally not read through a compatibility layer.
  The entity-shaped wire contract advances `TopoGraph` and split lock manifests
  from schema version 3 to 4; old split artifacts fail with regeneration guidance,
  while the canonical root `trails.lock` remains schema version 5.
  Wayfinder reports those stale rows as topo-store drift while keeping current
  committed lock facts available for inspection.

### Patch Changes

- [`e41c382`](https://github.com/outfitter-dev/trails/commit/e41c3829c2d692683b78c730e67fd5b17ac0ff4e): Document beta-channel install guidance in package and adapter README install snippets so consumers use explicit `@beta` (or pinned `1.0.0-beta.N`) tags instead of accidental `latest` resolution during the prerelease line. Adds the policy doc at `docs/releases/beta-channel-policy.md`, prints both `latest` and `beta` dist-tags in `bun run publish:registry-check`, and aligns plugin/skill install snippets.
- [`9874e0b`](https://github.com/outfitter-dev/trails/commit/9874e0bb034c0f98edeb19833d9d3519c2a07a4c): Add `@ontrails/cloudflare/d1`, an env-bound Cloudflare D1 store resource for `@ontrails/store` definitions. The new subpath exports `cloudflareD1` and `connectD1`, supports the backend-agnostic store accessor contract (`get`, `list`, `upsert`, `remove`), versioned-table optimistic concurrency, fixture/mock seeding, store-derived write signals, Miniflare-backed conformance tests, and Worker env-bridge integration.

  `@ontrails/core` and `@ontrails/store` no longer require the Bun global for signal fire ids or late-bound store signal tokens, so store definitions and store-derived signal emission work inside Worker modules. `@ontrails/warden` now treats `cloudflareD1` as a required Cloudflare public export with `@example` coverage.

- [`e898cc4`](https://github.com/outfitter-dev/trails/commit/e898cc4042ffa66f977b425a98419ee77183f27d): Add repo-level Knip dead-code detection and remove stale internal exports and unused package dependencies surfaced by the new check.
- [`851a2a3`](https://github.com/outfitter-dev/trails/commit/851a2a3cb805993d16ef74d43d3c963f286cce15): Derive trail caller and blaze input types from the authored input schema while keeping one public input contract.
- [`f7ec225`](https://github.com/outfitter-dev/trails/commit/f7ec225c01482f8fb55afd174add3d961a63171b): `sync()` gains the factory-contract options `crud()` and `reconcile()` received in TRL-1195: a `permit` option declared on the produced trail, and per-endpoint `contour` options on `SyncEndpoint` so a `crud()` bundle's table contour can be shared instead of colliding as a duplicate registration at `topo()`.
- [`49c2e7d`](https://github.com/outfitter-dev/trails/commit/49c2e7d5c7c063b9aa6abee1d2932bf3003133cc): Refresh published package README taxonomy to use adapter language instead of retired connector vocabulary.
- [`5a38c73`](https://github.com/outfitter-dev/trails/commit/5a38c73092f81612769be4b44944d828c3436e07): Complete the store factory trail contracts (TRL-1195, absorbing TRL-1177 and TRL-1178). `crud()` gains `permit` (applied to every produced trail) and `permits` (per-operation overrides, so destroy trails satisfy permit governance) plus a `contour` option, and the returned tuple now exposes the table contour it registered as a `contour` property. `reconcile()` gains `permit` and accepts a shared `contour` instance, so crud + reconcile on one table register cleanly in a single `topo()` instead of colliding on a duplicate contour name. `TableContour` is exported from `@ontrails/store/trails`. Consuming apps no longer need to post-process factory trails to attach permits or strip contours.
- [`b1fbe57`](https://github.com/outfitter-dev/trails/commit/b1fbe574e6f44d1fecb5e3a000270955c0a77b7b): Publish Bun-validated package tarballs through an npm trusted-publishing adapter
  binding, add exact repository metadata for each public workspace package, and
  correct the native Bun release descriptor to its pack-only runtime boundary.
- [`ab1c77c`](https://github.com/outfitter-dev/trails/commit/ab1c77cddd90c30af28887f2bbd2cf2416900068): Advertise first-party adapter target metadata for catalog derivation.
- [`9bf592d`](https://github.com/outfitter-dev/trails/commit/9bf592ddba46aa12e3f4e6ffc0f772f7a41ed3df): Declare verified first-party adapter metadata for Drizzle, HTTP/Bun, and Store/Jsonfile so shared adapter checks can dogfood real owner targets.
- [`df9a7d0`](https://github.com/outfitter-dev/trails/commit/df9a7d00fe4d9ebec948b6ebed6dc4525fc8e0dc): Add project-aware public export-map governance for @ontrails workspace docs,
  imports, root barrels, and bin-only package surfaces.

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
- [`6712075`](https://github.com/outfitter-dev/trails/commit/67120754df3f614c7f4dd98be1fa0ba9d69b7765): Complete the v1 hard cutover from the `contour` domain-object declaration
  vocabulary to `entity` across contracts, topo facts, store helpers, Warden,
  Wayfinder, operator surfaces, examples, and generated locks. Existing
  applications must rename contour APIs, run `trails dev reset --yes` to discard
  pre-cutover local Topographer snapshots, and then recompile committed
  `trails.lock` artifacts before upgrading. Those derived snapshots are
  intentionally not read through a compatibility layer.
  The entity-shaped wire contract advances `TopoGraph` and split lock manifests
  from schema version 3 to 4; old split artifacts fail with regeneration guidance,
  while the canonical root `trails.lock` remains schema version 5.
  Wayfinder reports those stale rows as topo-store drift while keeping current
  committed lock facts available for inspection.

### Patch Changes

- [`9874e0b`](https://github.com/outfitter-dev/trails/commit/9874e0bb034c0f98edeb19833d9d3519c2a07a4c): Add `@ontrails/cloudflare/d1`, an env-bound Cloudflare D1 store resource for `@ontrails/store` definitions. The new subpath exports `cloudflareD1` and `connectD1`, supports the backend-agnostic store accessor contract (`get`, `list`, `upsert`, `remove`), versioned-table optimistic concurrency, fixture/mock seeding, store-derived write signals, Miniflare-backed conformance tests, and Worker env-bridge integration.

  `@ontrails/core` and `@ontrails/store` no longer require the Bun global for signal fire ids or late-bound store signal tokens, so store definitions and store-derived signal emission work inside Worker modules. `@ontrails/warden` now treats `cloudflareD1` as a required Cloudflare public export with `@example` coverage.

- [`9bf592d`](https://github.com/outfitter-dev/trails/commit/9bf592ddba46aa12e3f4e6ffc0f772f7a41ed3df): Declare verified first-party adapter metadata for Drizzle, HTTP/Bun, and Store/Jsonfile so shared adapter checks can dogfood real owner targets.

## 1.0.0-beta.39

### Patch Changes

- [`f7ec225`](https://github.com/outfitter-dev/trails/commit/f7ec225c01482f8fb55afd174add3d961a63171b): `sync()` gains the factory-contract options `crud()` and `reconcile()` received in TRL-1195: a `permit` option declared on the produced trail, and per-endpoint `contour` options on `SyncEndpoint` so a `crud()` bundle's table contour can be shared instead of colliding as a duplicate registration at `topo()`.
- [`5a38c73`](https://github.com/outfitter-dev/trails/commit/5a38c73092f81612769be4b44944d828c3436e07): Complete the store factory trail contracts (TRL-1195, absorbing TRL-1177 and TRL-1178). `crud()` gains `permit` (applied to every produced trail) and `permits` (per-operation overrides, so destroy trails satisfy permit governance) plus a `contour` option, and the returned tuple now exposes the table contour it registered as a `contour` property. `reconcile()` gains `permit` and accepts a shared `contour` instance, so crud + reconcile on one table register cleanly in a single `topo()` instead of colliding on a duplicate contour name. `TableContour` is exported from `@ontrails/store/trails`. Consuming apps no longer need to post-process factory trails to attach permits or strip contours.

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

### Patch Changes

- 851a2a3: Derive trail caller and blaze input types from the authored input schema while keeping one public input contract.
- Updated dependencies [851a2a3]
  - @ontrails/core@1.0.0-beta.20

## 1.0.0-beta.19

### Patch Changes

- e41c382: Document beta-channel install guidance in package and adapter README install snippets so consumers use explicit `@beta` (or pinned `1.0.0-beta.N`) tags instead of accidental `latest` resolution during the prerelease line. Adds the policy doc at `docs/releases/beta-channel-policy.md`, prints both `latest` and `beta` dist-tags in `bun run publish:registry-check`, and aligns plugin/skill install snippets.
- ab1c77c: Advertise first-party adapter target metadata for catalog derivation.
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

- 3395234: Move store adapter-binding helpers to `@ontrails/store/adapter-support` and topographer direct database/admin helpers to `@ontrails/topographer/backend-support`, keeping root exports focused on contract-level APIs.
- 6300f70: BREAKING: rename the shared store backend option type from `StoreConnectorOptions` to `StoreAdapterOptions`.

### Patch Changes

- e898cc4: Add repo-level Knip dead-code detection and remove stale internal exports and unused package dependencies surfaced by the new check.
- 49c2e7d: Refresh published package README taxonomy to use adapter language instead of retired connector vocabulary.
- df9a7d0: Add project-aware public export-map governance for @ontrails workspace docs,
  imports, root barrels, and bin-only package surfaces.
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
