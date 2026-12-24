<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/adapter-kit` exports

Internal adapter authoring kit for Trails metadata, scaffolding, and checks.

Every name the package exports, by import path. See the [API reference](../../api-reference.md) for the other packages, and the [package source](../../../packages/adapter-kit) for full types.

## `@ontrails/adapter-kit`

### `@ontrails/adapter-kit` functions

| Name | Call | Description |
| --- | --- | --- |
| [`adapterSourceExportKind`](../../../packages/adapter-kit/src/source.ts) | `adapterSourceExportKind(sourcePath, identifier): AdapterSourceExportKind \| undefined` | Inspect a local TypeScript source path for the kind of named export it provides, following relative imports, named re-exports, and star re-exports. |
| [`adapterSourceExportKindHasType`](../../../packages/adapter-kit/src/source.ts) | `adapterSourceExportKindHasType(kind): boolean` | |
| [`adapterSourceExportKindHasValue`](../../../packages/adapter-kit/src/source.ts) | `adapterSourceExportKindHasValue(kind): boolean` | |
| [`adapterSourceExports`](../../../packages/adapter-kit/src/source.ts) | `adapterSourceExports(sourcePath, identifier, expected): boolean` | Check whether a local TypeScript source path exports a named binding in the expected type or runtime value position. |
| [`checkAdapters`](../../../packages/adapter-kit/src/check.ts) | `checkAdapters(rootDir): AdapterCheckReport` | |
| [`deriveAdapterTargetCatalog`](../../../packages/adapter-kit/src/catalog.ts) | `deriveAdapterTargetCatalog(rootDir): AdapterTargetCatalog` | |
| [`isOverlay`](../../../packages/core/src/overlay.ts) | `isOverlay(value): value is Overlay` | Structurally recognize an `Overlay`. |
| [`parseAdapterTargetsFromManifest`](../../../packages/adapter-kit/src/catalog.ts) | `parseAdapterTargetsFromManifest(manifest, context): AdapterTargetCatalog` | |
| [`resolveTrailsOverlays`](../../../packages/core/src/overlay.ts) | `resolveTrailsOverlays(moduleExports, sourceLabel): readonly Overlay[] \| undefined` | Read an app module's `trailsOverlays` export as validated overlays. |

### `@ontrails/adapter-kit` values

| Name | Kind | Description |
| --- | --- | --- |
| [`adapterTargetPlacements`](../../../packages/adapter-kit/src/catalog.ts) | constant | |

### `@ontrails/adapter-kit` types

| Name | Description |
| --- | --- |
| [`AdapterCheckDiagnostic`](../../../packages/adapter-kit/src/check.ts) | |
| [`AdapterCheckDiagnosticCode`](../../../packages/adapter-kit/src/check.ts) | |
| [`AdapterCheckDiagnosticSeverity`](../../../packages/adapter-kit/src/check.ts) | |
| [`AdapterCheckReport`](../../../packages/adapter-kit/src/check.ts) | |
| [`AdapterCheckSubject`](../../../packages/adapter-kit/src/check.ts) | |
| [`AdapterFact`](../../../packages/adapter-kit/src/check.ts) | |
| [`AdapterFactKind`](../../../packages/adapter-kit/src/check.ts) | |
| [`AdapterFactProvenance`](../../../packages/adapter-kit/src/check.ts) | |
| [`AdapterFactProvenanceSource`](../../../packages/adapter-kit/src/check.ts) | |
| [`AdapterSourceExportExpectation`](../../../packages/adapter-kit/src/source.ts) | |
| [`AdapterSourceExportKind`](../../../packages/adapter-kit/src/source.ts) | |
| [`AdapterTargetCatalog`](../../../packages/adapter-kit/src/catalog.ts) | |
| [`AdapterTargetCatalogDiagnostic`](../../../packages/adapter-kit/src/catalog.ts) | |
| [`AdapterTargetCatalogDiagnosticCode`](../../../packages/adapter-kit/src/catalog.ts) | |
| [`AdapterTargetCatalogEntry`](../../../packages/adapter-kit/src/catalog.ts) | |
| [`AdapterTargetConformanceManifest`](../../../packages/adapter-kit/src/catalog.ts) | |
| [`AdapterTargetManifestEntry`](../../../packages/adapter-kit/src/catalog.ts) | |
| [`AdapterTargetPackageManifest`](../../../packages/adapter-kit/src/catalog.ts) | |
| [`AdapterTargetParseContext`](../../../packages/adapter-kit/src/catalog.ts) | |
| [`AdapterTargetPlacement`](../../../packages/adapter-kit/src/catalog.ts) | |
| [`AdapterTargetPlacementValue`](../../../packages/adapter-kit/src/catalog.ts) | |
| [`Overlay`](../../../packages/core/src/overlay.ts) | One adapter-owned or app-authored namespaced fact overlay for `trails.lock`. |
