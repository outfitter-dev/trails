# @ontrails/drizzle

## 0.10.0

### Minor Changes

- [`5cd5ff5`](https://github.com/outfitter-dev/trails/commit/5cd5ff5769697d64ebb5e84c3ec4397486e7220f): Breaking: a SQLite connection waits up to 5 seconds for another connection to release a lock, then reports a retryable `TimeoutError`. Before, a concurrent writer made the call fail at once with a non-retryable `InternalError`. If you catch `InternalError` to handle a locked database, catch `TimeoutError` instead. The wait blocks the process, because SQLite calls are synchronous.
- [`5cd5ff5`](https://github.com/outfitter-dev/trails/commit/5cd5ff5769697d64ebb5e84c3ec4397486e7220f): Breaking: a Drizzle `upsert` that leaves out a field with a schema default keeps the stored value, as the JSON file and D1 stores already do for a field that is left out. Before, updating a row reset every omitted defaulted field. If you relied on that reset, pass the default value explicitly. Defaults still apply when `upsert` creates the row. An `upsert` of an existing versioned row that sets no field still raises its version.
- [`d947dfb`](https://github.com/outfitter-dev/trails/commit/d947dfbe213177f7b4d01d7b7e27271b2f288618): `@ontrails/drizzle/postgres` keeps a store in Postgres, through Drizzle and `pg`. `connectPostgres()` and `connectReadOnlyPostgres()` take a connection string, or a function that returns a `pg` pool. `renderPostgresSchemaSql()` renders the tables and indexes as a first migration. `pg` is an optional peer, needed only for this subpath. The store README names the new binding.
- [`2a5e4a5`](https://github.com/outfitter-dev/trails/commit/2a5e4a5885d5e85ef07d673685f6adb5e9111608): Support dry run in the JSON file and Drizzle SQLite stores. CRUD trails, and any trail that writes only through these stores, offer `--dry-run` with no declaration. A dry run reads real rows, sees its own changes, and leaves the stored data alone. The Drizzle store works on an in-memory copy of the database, which also covers its `query()` handle. Read-only Drizzle resources are marked `access: 'readonly'`.

  Breaking: neither store creates its file when the resource is created. The JSON file store writes a table's file on its first change. `connectDrizzle` creates the database, its schema and its `seed` rows on the first query, so a schema or seed problem surfaces there. Creating the resource still fails when the path can't be used.

### Patch Changes

- [`c2180df`](https://github.com/outfitter-dev/trails/commit/c2180dfd9f094de19de3a926b94b3aed50ba8240): Add `@ontrails/deploy`, which records what an app needs from any deploy provider in `trails.lock`. Export `deployOverlay`, or `createDeployOverlay(host)` for an app that serves MCP or static assets, in `trailsOverlays`. `trails compile` then writes resources by role, triggers, host shape and secret names to `overlays.deploy`.

  Cloudflare native resources and the Drizzle and JSON file stores now carry a `role` field that this overlay reads. `createCloudflareOverlay(host, { secrets })` accepts the secret names of a resource whose config schema cannot be read, such as `authResource`; before, such an app could not compile the overlay.

  `overlays["deploy.cloudflare"]` now includes the resources a webhook source declares for `verify`, and what those and other declared resources depend on, which it left out before. An app that calls `registerEnvBinding` on its own resource can set the `role` field to have the binding rendered; the `cloudflare.service` metadata still works. The other facts do not change; run `trails compile` after upgrading.
- [`124bd99`](https://github.com/outfitter-dev/trails/commit/124bd991fa97d3463106abe7f2e830fd82315e22): Add doc comments to exports that had none, including `topo`, `executeTrail`, `Layer`, `schedule` and `webhook`. Editors now show a description for them.
- [`3e39999`](https://github.com/outfitter-dev/trails/commit/3e39999d4ae07f5b8c315a1c6d3afdf77626ac68): Add doc comments to the exports of the remaining packages that had none, and to `AssertionError` in `@ontrails/core`, so editors and the API reference describe them.
- [`db8e5d6`](https://github.com/outfitter-dev/trails/commit/db8e5d6d9b7e2958442881c9300968520e614b40): Package READMEs and Warden rule guidance point at the current documentation pages, such as `docs/guides/testing.md` and `docs/concepts/architecture.md`.
- [`d947dfb`](https://github.com/outfitter-dev/trails/commit/d947dfbe213177f7b4d01d7b7e27271b2f288618): An enum of numbers is kept in a number column, so its rows can be read back. It used to be kept as text, which no read accepted. An enum that mixes text and numbers is refused. Seed rows that refer to other rows of the same table can now be listed in any order. A row whose optional field was left out can be read back.
- [`8a9cdb5`](https://github.com/outfitter-dev/trails/commit/8a9cdb541a33f3126767743f2b6e343142eb157b): A SQLite store from `connectDrizzle()` now says what is wrong with a table that no longer matches its schema. When an existing table lacks a column for a field, every accessor call fails with a `ValidationError` that names the column, and works again once you add it. Before, writes failed with an `InternalError`, and a read could return the column's own name as the value. An old column that must have a value, and a check constraint, also give a `ValidationError`.

  In SQLite and Postgres, a `NULL` in a field with a default now reads as the default. Before, reading that row failed.

  Removing a row from SQLite that another row refers to now fails with a `ConflictError`. It was a `ValidationError` that spoke of an insert.
- [`d4e07c0`](https://github.com/outfitter-dev/trails/commit/d4e07c032d3418cd643be65db48edaee56560b63): Say what each package is for in its npm description, and name the family it belongs to.
- [`88a6b32`](https://github.com/outfitter-dev/trails/commit/88a6b32ade27d498bd3e85f2bee1874c2d258b33): D1 and SQLite stores run a schema's transforms once, on the values a write supplies. Before, every read ran them again on the stored value, and so did a write that started from a stored row, so a transform that adds a prefix added it again each time. Reads still bring back dates, fill in the defaults of fields added later and check the row. An update leaves the fields it does not name as they were saved.

  A row saved before its field got a transform, such as `trim()` or `toLowerCase()`, is now read as it was saved. Write the field again to transform it.

  For adapter authors, `@ontrails/store/adapter-support` adds `readStoredEntity` and `mergeStoredEntity`, and `@ontrails/store/testing` adds `createSavedValueContractCases`.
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

- [`6b0232a`](https://github.com/outfitter-dev/trails/commit/6b0232a8a29156317c83daf05af205afc22a13cf): Refresh compatible Drizzle, Hono, LogTape, and Pino dependency ranges without changing adapter contracts.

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

### Patch Changes

- [`f5c6777`](https://github.com/outfitter-dev/trails/commit/f5c6777c39ea959d2123f17bb683151fe265386c): Move adapter package workspaces from `connectors/*` to `adapters/*` as part of
  the package-boundary taxonomy cutover. Package names and public APIs are
  unchanged.
- [`e41c382`](https://github.com/outfitter-dev/trails/commit/e41c3829c2d692683b78c730e67fd5b17ac0ff4e): Document beta-channel install guidance in package and adapter README install snippets so consumers use explicit `@beta` (or pinned `1.0.0-beta.N`) tags instead of accidental `latest` resolution during the prerelease line. Adds the policy doc at `docs/releases/beta-channel-policy.md`, prints both `latest` and `beta` dist-tags in `bun run publish:registry-check`, and aligns plugin/skill install snippets.
- [`3395234`](https://github.com/outfitter-dev/trails/commit/33952349f2d475b170376a63587c89e50be3247a): Move store adapter-binding helpers to `@ontrails/store/adapter-support` and topographer direct database/admin helpers to `@ontrails/topographer/backend-support`, keeping root exports focused on contract-level APIs.
- [`6300f70`](https://github.com/outfitter-dev/trails/commit/6300f709bb6dffc0e6cc82479fe8d0204c52bbba): BREAKING: rename the shared store backend option type from `StoreConnectorOptions` to `StoreAdapterOptions`.
- [`49c2e7d`](https://github.com/outfitter-dev/trails/commit/49c2e7d5c7c063b9aa6abee1d2932bf3003133cc): Refresh published package README taxonomy to use adapter language instead of retired connector vocabulary.
- [`b1fbe57`](https://github.com/outfitter-dev/trails/commit/b1fbe574e6f44d1fecb5e3a000270955c0a77b7b): Publish Bun-validated package tarballs through an npm trusted-publishing adapter
  binding, add exact repository metadata for each public workspace package, and
  correct the native Bun release descriptor to its pack-only runtime boundary.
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

## 1.0.0-beta.42

## 1.0.0-beta.41

## 1.0.0-beta.40

### Patch Changes

- [`9bf592d`](https://github.com/outfitter-dev/trails/commit/9bf592ddba46aa12e3f4e6ffc0f772f7a41ed3df): Declare verified first-party adapter metadata for Drizzle, HTTP/Bun, and Store/Jsonfile so shared adapter checks can dogfood real owner targets.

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
  - @ontrails/store@1.0.0-beta.32

## 1.0.0-beta.31

### Patch Changes

- Updated dependencies [4cd5d4e]
- Updated dependencies [38907cc]
  - @ontrails/core@1.0.0-beta.31
  - @ontrails/store@1.0.0-beta.31

## 1.0.0-beta.30

### Patch Changes

- @ontrails/core@1.0.0-beta.30
- @ontrails/store@1.0.0-beta.30

## 1.0.0-beta.29

### Patch Changes

- @ontrails/core@1.0.0-beta.29
- @ontrails/store@1.0.0-beta.29

## 1.0.0-beta.28

### Patch Changes

- @ontrails/core@1.0.0-beta.28
- @ontrails/store@1.0.0-beta.28

## 1.0.0-beta.27

### Patch Changes

- @ontrails/core@1.0.0-beta.27
- @ontrails/store@1.0.0-beta.27

## 1.0.0-beta.26

### Patch Changes

- Updated dependencies [1307568]
- Updated dependencies [371d19e]
  - @ontrails/core@1.0.0-beta.26
  - @ontrails/store@1.0.0-beta.26

## 1.0.0-beta.25

### Patch Changes

- Updated dependencies [c36aca9]
- Updated dependencies [3befcf1]
- Updated dependencies [a4f9cf6]
- Updated dependencies [9bcf34e]
  - @ontrails/core@1.0.0-beta.25
  - @ontrails/store@1.0.0-beta.25

## 1.0.0-beta.24

### Patch Changes

- @ontrails/core@1.0.0-beta.24
- @ontrails/store@1.0.0-beta.24

## 1.0.0-beta.23

### Patch Changes

- @ontrails/core@1.0.0-beta.23
- @ontrails/store@1.0.0-beta.23

## 1.0.0-beta.22

### Patch Changes

- @ontrails/core@1.0.0-beta.22
- @ontrails/store@1.0.0-beta.22

## 1.0.0-beta.21

### Patch Changes

- Updated dependencies [99523f2]
  - @ontrails/core@1.0.0-beta.21
  - @ontrails/store@1.0.0-beta.21

## 1.0.0-beta.20

### Patch Changes

- Updated dependencies [851a2a3]
  - @ontrails/core@1.0.0-beta.20
  - @ontrails/store@1.0.0-beta.20

## 1.0.0-beta.19

### Patch Changes

- e41c382: Document beta-channel install guidance in package and adapter README install snippets so consumers use explicit `@beta` (or pinned `1.0.0-beta.N`) tags instead of accidental `latest` resolution during the prerelease line. Adds the policy doc at `docs/releases/beta-channel-policy.md`, prints both `latest` and `beta` dist-tags in `bun run publish:registry-check`, and aligns plugin/skill install snippets.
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
- Updated dependencies [ab1c77c]
  - @ontrails/core@1.0.0-beta.19
  - @ontrails/store@1.0.0-beta.19

## 1.0.0-beta.18

### Patch Changes

- @ontrails/core@1.0.0-beta.18
- @ontrails/store@1.0.0-beta.18

## 1.0.0-beta.17

### Patch Changes

- Updated dependencies [3dc8254]
  - @ontrails/core@1.0.0-beta.17
  - @ontrails/store@1.0.0-beta.17

## 1.0.0-beta.16

### Patch Changes

- f5c6777: Move adapter package workspaces from `connectors/*` to `adapters/*` as part of
  the package-boundary taxonomy cutover. Package names and public APIs are
  unchanged.
- 3395234: Move store adapter-binding helpers to `@ontrails/store/adapter-support` and topographer direct database/admin helpers to `@ontrails/topographer/backend-support`, keeping root exports focused on contract-level APIs.
- 6300f70: BREAKING: rename the shared store backend option type from `StoreConnectorOptions` to `StoreAdapterOptions`.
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
- Updated dependencies [6300f70]
- Updated dependencies [49c2e7d]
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
- Updated dependencies [df9a7d0]
  - @ontrails/core@1.0.0-beta.16
  - @ontrails/store@1.0.0-beta.16

## 1.0.0-beta.15

### Patch Changes

- Updated dependencies [4ad6b25]
  - @ontrails/core@1.0.0-beta.15
  - @ontrails/store@1.0.0-beta.15
