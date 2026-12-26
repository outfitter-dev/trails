<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/adapter-kit` exports

Internal adapter authoring kit for Trails metadata, scaffolding, and checks.

Every name the package exports, by import path. See the [API reference](../../api-reference.md) for the other packages, and the [package source](../../../packages/adapter-kit) for full types.

## `@ontrails/adapter-kit`

### `@ontrails/adapter-kit` functions

| Name | Call | Description |
| --- | --- | --- |
| [`adapterSourceExportKind`](../../../packages/adapter-kit/src/source.ts) | `adapterSourceExportKind(sourcePath, identifier): AdapterSourceExportKind \| undefined` | Inspect a local TypeScript source path for the kind of named export it provides, following relative imports, named re-exports, and star re-exports. |
| [`adapterSourceExportKindHasType`](../../../packages/adapter-kit/src/source.ts) | `adapterSourceExportKindHasType(kind): boolean` | Check whether an export kind can be used as a type. |
| [`adapterSourceExportKindHasValue`](../../../packages/adapter-kit/src/source.ts) | `adapterSourceExportKindHasValue(kind): boolean` | Check whether an export kind can be used as a runtime value. |
| [`adapterSourceExports`](../../../packages/adapter-kit/src/source.ts) | `adapterSourceExports(sourcePath, identifier, expected): boolean` | Check whether a local TypeScript source path exports a named binding in the expected type or runtime value position. |
| [`checkAdapters`](../../../packages/adapter-kit/src/check.ts) | `checkAdapters(rootDir): AdapterCheckReport` | Check every adapter in a workspace for valid metadata, exports and conformance. |
| [`deriveAdapterTargetCatalog`](../../../packages/adapter-kit/src/catalog.ts) | `deriveAdapterTargetCatalog(rootDir): AdapterTargetCatalog` | Derive the adapter targets declared by every package in a workspace. |
| [`isOverlay`](../../../packages/core/src/overlay.ts) | `isOverlay(value): value is Overlay` | Structurally recognize an `Overlay`. |
| [`parseAdapterTargetsFromManifest`](../../../packages/adapter-kit/src/catalog.ts) | `parseAdapterTargetsFromManifest(manifest, context): AdapterTargetCatalog` | Parse and validate the adapter targets declared in one package manifest. |
| [`resolveTrailsOverlays`](../../../packages/core/src/overlay.ts) | `resolveTrailsOverlays(moduleExports, sourceLabel): readonly Overlay[] \| undefined` | Read an app module's `trailsOverlays` export as validated overlays. |

### `@ontrails/adapter-kit` values

| Name | Kind | Description |
| --- | --- | --- |
| [`adapterTargetPlacements`](../../../packages/adapter-kit/src/catalog.ts) | constant | Supported adapter placements: `extracted` packages and owner `subpath` exports. |

### `@ontrails/adapter-kit` types

| Name | Description |
| --- | --- |
| [`AdapterCheckDiagnostic`](../../../packages/adapter-kit/src/check.ts) | Problem that keeps an adapter or adapter target from passing `checkAdapters`. |
| [`AdapterCheckDiagnosticCode`](../../../packages/adapter-kit/src/check.ts) | Codes that identify each kind of adapter readiness problem. |
| [`AdapterCheckDiagnosticSeverity`](../../../packages/adapter-kit/src/check.ts) | Severity levels for an adapter check diagnostic. |
| [`AdapterCheckReport`](../../../packages/adapter-kit/src/check.ts) | Results of `checkAdapters`: problems, facts, checked adapters and known targets. |
| [`AdapterCheckSubject`](../../../packages/adapter-kit/src/check.ts) | Adapter that was checked, with its target and any conformance tests found. |
| [`AdapterFact`](../../../packages/adapter-kit/src/check.ts) | Statement about an adapter target, with the evidence it came from. |
| [`AdapterFactKind`](../../../packages/adapter-kit/src/check.ts) | What a fact says about an adapter target, such as available or configured. |
| [`AdapterFactProvenance`](../../../packages/adapter-kit/src/check.ts) | Evidence behind an adapter fact, with the manifest or test paths involved. |
| [`AdapterFactProvenanceSource`](../../../packages/adapter-kit/src/check.ts) | Kinds of evidence an adapter fact can come from. |
| [`AdapterSourceExportExpectation`](../../../packages/adapter-kit/src/source.ts) | Whether a named export must be usable as a type or as a runtime value. |
| [`AdapterSourceExportKind`](../../../packages/adapter-kit/src/source.ts) | How a named export can be used: as a type, a value or both. |
| [`AdapterTargetCatalog`](../../../packages/adapter-kit/src/catalog.ts) | Adapter targets found in package manifests, plus any declaration problems. |
| [`AdapterTargetCatalogDiagnostic`](../../../packages/adapter-kit/src/catalog.ts) | Problem found in a package's `trails.adapterTargets` declaration. |
| [`AdapterTargetCatalogDiagnosticCode`](../../../packages/adapter-kit/src/catalog.ts) | Codes that identify each kind of invalid adapter target declaration. |
| [`AdapterTargetCatalogEntry`](../../../packages/adapter-kit/src/catalog.ts) | Validated adapter target with its owner package and resolved export files. |
| [`AdapterTargetConformanceManifest`](../../../packages/adapter-kit/src/catalog.ts) | Names of the testing exports that prove an adapter meets its target. |
| [`AdapterTargetManifestEntry`](../../../packages/adapter-kit/src/catalog.ts) | Adapter target as an owner package declares it in `package.json`. |
| [`AdapterTargetPackageManifest`](../../../packages/adapter-kit/src/catalog.ts) | Fields of a `package.json` that adapter target parsing reads. |
| [`AdapterTargetParseContext`](../../../packages/adapter-kit/src/catalog.ts) | Package identity and resolved exports needed to validate its adapter targets. |
| [`AdapterTargetPlacement`](../../../packages/adapter-kit/src/catalog.ts) | Where an adapter may live: its own package or an owner package subpath. |
| [`AdapterTargetPlacementValue`](../../../packages/adapter-kit/src/catalog.ts) | Union of the values in `adapterTargetPlacements`. |
| [`Overlay`](../../../packages/core/src/overlay.ts) | One adapter-owned or app-authored namespaced fact overlay for `trails.lock`. |
