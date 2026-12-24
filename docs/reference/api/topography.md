<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/topography` exports

Durable graph substrate for Trails: deterministic TopoGraphs, lockfile helpers, and semantic diffing.

Every name the package exports, by import path. See the [API reference](../../api-reference.md) for the other packages, and the [package source](../../../packages/topography) for full types.

## `@ontrails/topography`

### `@ontrails/topography` functions

| Name | Call | Description |
| --- | --- | --- |
| [`annotateTopoGraphForces`](../../../packages/topography/src/forces.ts) | `annotateTopoGraphForces(graph, breaking, options?): TopoGraph` | |
| [`carryForwardTopoGraphForces`](../../../packages/topography/src/forces.ts) | `carryForwardTopoGraphForces(previous, next): TopoGraph` | Merge the force history of the previous graph into the next one. |
| [`collectTopoGraphOverlays`](../../../packages/topography/src/overlays.ts) | `collectTopoGraphOverlays(topo, registrations): TopoGraphOverlays \| undefined` | Collect namespaced fact overlays from overlay registrations. |
| [`collectTopoGraphVersionMarkers`](../../../packages/topography/src/versioning.ts) | `collectTopoGraphVersionMarkers(entry): readonly TrailVersionMarkerBinding[]` | |
| [`createMockTopoStore`](../../../packages/topography/src/topo-store.ts) | `createMockTopoStore(seed?): ReadOnlyTopoStore` | |
| [`createTopoSnapshot`](../../../packages/topography/src/topo-store.ts) | `createTopoSnapshot(topo, options?): Result<TopoSnapshot, Error>` | |
| [`createTopoStore`](../../../packages/topography/src/topo-store.ts) | `createTopoStore(options?): ReadOnlyTopoStore` | |
| [`createWayfinderEntityPredicate`](../../../packages/topography/src/wayfind/filters.ts) | `createWayfinderEntityPredicate(context, filters?): ((ref: WayfinderEntityRef) => boolean)` | |
| [`createWayfinderFilterContext`](../../../packages/topography/src/wayfind/filters.ts) | `createWayfinderFilterContext(topoGraph): WayfinderFilterContext` | |
| [`createWayfinderGraphEntityPredicate`](../../../packages/topography/src/wayfind/filters.ts) | `createWayfinderGraphEntityPredicate(topoGraph, filters?): ((ref: WayfinderEntityRef) => boolean)` | |
| [`deriveActivationGraph`](../../../packages/topography/src/activation-report.ts) | `deriveActivationGraph(app): ActivationGraphReport` | |
| [`deriveDeclaredTrailActivation`](../../../packages/topography/src/activation-report.ts) | `deriveDeclaredTrailActivation(trail): TrailActivationReport` | |
| [`deriveSignalActivationRelations`](../../../packages/topography/src/activation-report.ts) | `deriveSignalActivationRelations(app, signalId): SignalActivationRelations` | |
| [`deriveSourceFingerprint`](../../../packages/topography/src/source-fingerprint.ts) | `deriveSourceFingerprint(rootDir): string` | Derive a SHA-256 fingerprint of the source files under `rootDir`. |
| [`deriveTopoGraph`](../../../packages/topography/src/derive.ts) | `deriveTopoGraph(topo, options?): TopoGraph` | Derive a deterministic topo graph from a Topo. |
| [`deriveTopoGraphDiff`](../../../packages/topography/src/diff.ts) | `deriveTopoGraphDiff(prev, curr): DiffResult` | |
| [`deriveTopoGraphEntryHash`](../../../packages/topography/src/hash.ts) | `deriveTopoGraphEntryHash(entry): string` | Derive a stable SHA-256 hash of one complete TopoGraph entry. |
| [`deriveTopoGraphForceEntries`](../../../packages/topography/src/forces.ts) | `deriveTopoGraphForceEntries(diff, options?): readonly TopoGraphForceEntry[]` | |
| [`deriveTopoGraphForceIdentity`](../../../packages/topography/src/forces.ts) | `deriveTopoGraphForceIdentity(force): string` | Derive the stable identity of one serialized v5 force event. |
| [`deriveTopoGraphHash`](../../../packages/topography/src/hash.ts) | `deriveTopoGraphHash(topoGraph): string` | Derive a stable graph hash without its generation timestamp. |
| [`deriveTopoGraphScopesSupported`](../../../packages/topography/src/permit.ts) | `deriveTopoGraphScopesSupported(graph, options?): readonly string[]` | Derive `scopes_supported` from each trail's own lock-entry permit fact without storing an aggregate scope list in `trails.lock`. |
| [`deriveTopoGraphVersionMarkerRecords`](../../../packages/topography/src/versioning.ts) | `deriveTopoGraphVersionMarkerRecords(entry): readonly TopoGraphVersionMarkerRecord[]` | |
| [`deriveTrailChallengeScopes`](../../../packages/topography/src/permit.ts) | `deriveTrailChallengeScopes(permit): readonly string[]` | Derive the sorted, deduplicated challenge scopes for one trail from its lock-entry permit fact. |
| [`deriveTrailErrorFacts`](../../../packages/topography/src/wayfind/error-facts.ts) | `deriveTrailErrorFacts(topoGraph, options?): readonly TrailErrorFacts[]` | |
| [`deriveWorkspaceView`](../../../packages/topography/src/workspace-view.ts) | `deriveWorkspaceView(options): Promise<WorkspaceView>` | Derive the workspace's canonical app-partitioned graph view from Config app identity and app-local locks. |
| [`filterWayfinderEntityRefs`](../../../packages/topography/src/wayfind/filters.ts) | `filterWayfinderEntityRefs(topoGraph, filters?): readonly WayfinderEntityRef[]` | |
| [`isTopoArtifactRegenerationError`](../../../packages/topography/src/io.ts) | `isTopoArtifactRegenerationError(error): error is Error` | |
| [`listTopoSnapshots`](../../../packages/topography/src/topo-store.ts) | `listTopoSnapshots(options?): readonly TopoSnapshot[]` | |
| [`listWayfinderEntityRefs`](../../../packages/topography/src/wayfind/filters.ts) | `listWayfinderEntityRefs(topoGraph): readonly WayfinderEntityRef[]` | |
| [`loadWayfinderArtifacts`](../../../packages/topography/src/wayfind/loader.ts) | `loadWayfinderArtifacts(options?): Promise<WayfinderArtifactLoad>` | Load saved Wayfinder artifacts without creating local state. |
| [`pinTopoSnapshot`](../../../packages/topography/src/topo-store.ts) | `pinTopoSnapshot(id, name, options?): TopoSnapshot \| undefined` | |
| [`readLockManifest`](../../../packages/topography/src/io.ts) | `readLockManifest(options?): Promise<LockManifest \| null>` | Read a lock v4 manifest from `<dir>/trails.lock`. |
| [`readTopoGraph`](../../../packages/topography/src/io.ts) | `readTopoGraph(options?): Promise<TopoGraph \| null>` | Read a topo graph from `<dir>/trails.lock` or legacy `<dir>/topo.lock`. |
| [`readTrailsLock`](../../../packages/topography/src/io.ts) | `readTrailsLock(options?): Promise<TrailsLock \| null>` | Read a v5 Trails lock envelope from `<dir>/trails.lock`. |
| [`readWorkspaceLock`](../../../packages/topography/src/io.ts) | `readWorkspaceLock(options?): Promise<WorkspaceTrailIndex \| null>` | Deprecated: Use `readWorkspaceTrailIndex`. |
| [`readWorkspaceTopoMetadata`](../../../packages/topography/src/io.ts) | `readWorkspaceTopoMetadata(options?): Promise<WorkspaceTopoMetadata \| null>` | Read workspace metadata from the current topo graph artifact. |
| [`readWorkspaceTrailIndex`](../../../packages/topography/src/io.ts) | `readWorkspaceTrailIndex(options?): Promise<WorkspaceTrailIndex \| null>` | Read the workspace trail-id index from the current topo graph artifact. |
| [`resolveTopoGraphVersionReference`](../../../packages/topography/src/versioning.ts) | `resolveTopoGraphVersionReference(entry, reference): TopoGraphVersionMarkerResolution` | |
| [`resolveWayfinderPopulation`](../../../packages/topography/src/wayfind/navigation.ts) | `resolveWayfinderPopulation(graph, input): readonly WayfinderEntityRef[]` | |
| [`resolveWayfinderRelations`](../../../packages/topography/src/wayfind/navigation.ts) | `resolveWayfinderRelations(graph, input): Result<WayfinderResolvedRelations \| undefined, AmbiguousError>` | |
| [`serializeTrailsLock`](../../../packages/topography/src/io.ts) | `serializeTrailsLock(value): string` | Validate and serialize a v5 app lock using the same bytes as compile and resolve. |
| [`stripTopoGraphForces`](../../../packages/topography/src/forces.ts) | `stripTopoGraphForces(graph): TopoGraph` | |
| [`unpinTopoSnapshot`](../../../packages/topography/src/topo-store.ts) | `unpinTopoSnapshot(nameOrId, options?): TopoSnapshot \| undefined` | |
| [`wayfinderDriftFromArtifactStatus`](../../../packages/topography/src/wayfind/provenance.ts) | `wayfinderDriftFromArtifactStatus(artifactStatus): WayfinderFactDrift` | |
| [`wayfinderDriftFromFreshness`](../../../packages/topography/src/wayfind/provenance.ts) | `wayfinderDriftFromFreshness(artifactStatus): WayfinderFactDrift` | |
| [`wayfinderFact`](../../../packages/topography/src/wayfind/provenance.ts) | `wayfinderFact(fact): WayfinderFact<TValue>` | |
| [`wayfinderTopoGraphSource`](../../../packages/topography/src/wayfind/loader.ts) | `wayfinderTopoGraphSource(options?)` | |
| [`wayfinderTopoStoreSource`](../../../packages/topography/src/wayfind/loader.ts) | `wayfinderTopoStoreSource(options?)` | |
| [`writeLockManifest`](../../../packages/topography/src/io.ts) | `writeLockManifest(lockManifest, options?): Promise<string>` | Write a lock v4 manifest to `<dir>/trails.lock`. |
| [`writeTopoGraph`](../../../packages/topography/src/io.ts) | `writeTopoGraph(topoGraph, options?): Promise<string>` | Write a topo graph to `<dir>/topo.lock`. |
| [`writeTrailsLock`](../../../packages/topography/src/io.ts) | `writeTrailsLock(trailsLock, options?): Promise<string>` | Write a v5 Trails lock envelope to `<dir>/trails.lock`. |

### `@ontrails/topography` values

| Name | Kind | Description |
| --- | --- | --- |
| [`LOCK_MANIFEST_SCHEMA_VERSION`](../../../packages/topography/src/types.ts) | `4` | |
| [`TOPO_GRAPH_SCHEMA_VERSION`](../../../packages/topography/src/types.ts) | `4` | |
| [`TOPO_STORE_SCHEMA_VERSION`](../../../packages/topography/src/topo-store.ts) | `14` | |
| [`TRAILS_LOCK_SCHEMA_VERSION`](../../../packages/topography/src/types.ts) | `5` | |
| [`WORKSPACE_VIEW_SCHEMA_VERSION`](../../../packages/topography/src/workspace-view-types.ts) | `1` | Version of the canonical workspace-view hash contract. |
| [`lockManifestArtifactSchema`](../../../packages/topography/src/types.ts) | Zod schema | Lock v4 manifest artifact pointer. |
| [`lockManifestSchema`](../../../packages/topography/src/types.ts) | Zod schema | |
| [`lockManifestSummarySchema`](../../../packages/topography/src/types.ts) | Zod schema | |
| [`topoGraphLibraryDerivedSchema`](../../../packages/topography/src/types.ts) | Zod schema | |
| [`topoGraphTrailheadEntrySchema`](../../../packages/topography/src/types.ts) | Zod schema | |
| [`topoStore`](../../../packages/topography/src/topo-store.ts) | resource | |
| [`trailsLockSchema`](../../../packages/topography/src/types.ts) | Zod schema | |
| [`wayfindAdaptersTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindContractTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindDescribeTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindDiffTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindEntitiesTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindErrorsTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindExamplesTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindImpactTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindNearbyTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindOverlayTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindOverviewTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindResourcesTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindSearchTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindSignalsTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindSurfacesTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindTrailheadsTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindTrailsTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfindVersionsTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | |
| [`wayfinderDriftStatusSchema`](../../../packages/topography/src/wayfind/navigation.ts) | Zod schema | |
| [`wayfinderEntityFilterSchema`](../../../packages/topography/src/wayfind/filters.ts) | Zod schema | |
| [`wayfinderEntityKindSchema`](../../../packages/topography/src/wayfind/filters.ts) | Zod schema | |
| [`wayfinderGraphSnapshotSchema`](../../../packages/topography/src/wayfind/queries.ts) | Zod schema | Captured graph and provenance shared by one composed Wayfinder read. |
| [`wayfinderIncludeSchema`](../../../packages/topography/src/wayfind/navigation.ts) | Zod schema | |
| [`wayfinderIntentSchema`](../../../packages/topography/src/wayfind/filters.ts) | Zod schema | |
| [`wayfinderNavigationPlanSchema`](../../../packages/topography/src/wayfind/navigation.ts) | Zod schema | |
| [`wayfinderRelationModeSchema`](../../../packages/topography/src/wayfind/navigation.ts) | Zod schema | |
| [`wayfinderResolverSchema`](../../../packages/topography/src/wayfind/navigation.ts) | Zod schema | |
| [`wayfinderSourceModeSchema`](../../../packages/topography/src/wayfind/navigation.ts) | Zod schema | |
| [`wayfinderTopo`](../../../packages/topography/src/wayfind/queries.ts) | constant | |
| [`wayfinderViewSchema`](../../../packages/topography/src/wayfind/navigation.ts) | Zod schema | |
| [`workspaceTopoMetadataSchema`](../../../packages/topography/src/types.ts) | Zod schema | Workspace metadata serialized into a workspace-scope TopoGraph. |
| [`workspaceTrailCollisionSchema`](../../../packages/topography/src/types.ts) | Zod schema | A trail id exported by more than one app in a workspace topo graph. |
| [`workspaceTrailEntrySchema`](../../../packages/topography/src/types.ts) | Zod schema | Workspace-owned trail entry serialized into a workspace topo graph. |
| [`workspaceTrailIndexSchema`](../../../packages/topography/src/types.ts) | Zod schema | Workspace-wide trail-id index serialized into a workspace topo graph. |

### `@ontrails/topography` types

| Name | Description |
| --- | --- |
| [`ActivationChainReport`](../../../packages/topography/src/activation-report.ts) | |
| [`ActivationEdgeReport`](../../../packages/topography/src/activation-report.ts) | |
| [`ActivationGraphReport`](../../../packages/topography/src/activation-report.ts) | |
| [`ActivationOverviewReport`](../../../packages/topography/src/activation-report.ts) | |
| [`ActivationSourceReport`](../../../packages/topography/src/activation-report.ts) | |
| [`CreateTopoSnapshotInput`](../../../packages/topography/src/internal/topo-snapshots.ts) | |
| [`DeriveTopoGraphOptions`](../../../packages/topography/src/types.ts) | |
| [`DeriveTopoGraphScopesSupportedOptions`](../../../packages/topography/src/permit.ts) | Options for deriving `scopes_supported` from per-trail lock facts. |
| [`DeriveWorkspaceViewOptions`](../../../packages/topography/src/workspace-view-types.ts) | |
| [`DiffEntry`](../../../packages/topography/src/types.ts) | |
| [`DiffResult`](../../../packages/topography/src/types.ts) | |
| [`JsonSchema`](../../../packages/topography/src/types.ts) | A JSON Schema object produced by zodToJsonSchema. |
| [`ListTopoSnapshotsOptions`](../../../packages/topography/src/internal/topo-snapshots.ts) | |
| [`LockManifest`](../../../packages/topography/src/types.ts) | |
| [`LockManifestArtifact`](../../../packages/topography/src/types.ts) | |
| [`LockManifestSummary`](../../../packages/topography/src/types.ts) | |
| [`MockTopoStoreSeed`](../../../packages/topography/src/topo-store.ts) | |
| [`ReadOnlyTopoStore`](../../../packages/topography/src/topo-store.ts) | |
| [`ReadOptions`](../../../packages/topography/src/types.ts) | |
| [`SignalActivationRelations`](../../../packages/topography/src/activation-report.ts) | |
| [`TopoGraph`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphActivationEdge`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphActivationEntry`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphActivationSource`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphEntityReference`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphEntry`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphFieldOverride`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphFieldOverrideKey`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphForceEntry`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphForceOptions`](../../../packages/topography/src/forces.ts) | |
| [`TopoGraphLayerReference`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphLibraryCollision`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphLibraryDerived`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphLibraryExclusion`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphLibraryExclusionReason`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphLibraryExport`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphLibraryExportSource`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphOverlayRegistration`](../../../packages/topography/src/types.ts) | A namespaced overlay contribution consumed by the topo graph derivers as data. |
| [`TopoGraphOverlays`](../../../packages/topography/src/types.ts) | Namespaced fact overlays embedded on a topo graph, keyed by contribution namespace. |
| [`TopoGraphTrailheadEntry`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphVersionDetour`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphVersionEntry`](../../../packages/topography/src/types.ts) | |
| [`TopoGraphVersionMarkerRecord`](../../../packages/topography/src/versioning.ts) | |
| [`TopoGraphVersionMarkerResolution`](../../../packages/topography/src/versioning.ts) | |
| [`TopoSnapshot`](../../../packages/topography/src/internal/topo-snapshots.ts) | |
| [`TopoStoreActivationContextRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | |
| [`TopoStoreEntityRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | |
| [`TopoStoreEntryKind`](../../../packages/topography/src/internal/topo-store-read.ts) | |
| [`TopoStoreExportRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | |
| [`TopoStoreRef`](../../../packages/topography/src/internal/topo-store-read.ts) | |
| [`TopoStoreResourceRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | |
| [`TopoStoreSignalDetailRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | |
| [`TopoStoreSignalRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | |
| [`TopoStoreSurfaceDerivedRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | |
| [`TopoStoreTopoGraphEntryRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | |
| [`TopoStoreTopoGraphRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | |
| [`TopoStoreTrailDetailRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | |
| [`TopoStoreTrailRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | |
| [`TrailActivationReport`](../../../packages/topography/src/activation-report.ts) | |
| [`TrailErrorEvidenceInput`](../../../packages/topography/src/wayfind/error-facts.ts) | |
| [`TrailErrorFact`](../../../packages/topography/src/wayfind/error-facts.ts) | |
| [`TrailErrorFactKind`](../../../packages/topography/src/wayfind/error-facts.ts) | |
| [`TrailErrorFactProvenance`](../../../packages/topography/src/wayfind/error-facts.ts) | |
| [`TrailErrorFacts`](../../../packages/topography/src/wayfind/error-facts.ts) | |
| [`TrailErrorFactsCompleteness`](../../../packages/topography/src/wayfind/error-facts.ts) | |
| [`TrailErrorFactsOptions`](../../../packages/topography/src/wayfind/error-facts.ts) | |
| [`TrailErrorTaxonomyFacts`](../../../packages/topography/src/wayfind/error-facts.ts) | |
| [`TrailsLock`](../../../packages/topography/src/types.ts) | |
| [`UnownedWorkspaceLockObservation`](../../../packages/topography/src/workspace-view-types.ts) | A lock found inside the collection but not owned by `workspace.apps`. |
| [`WayfinderArtifactKind`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderArtifactLoad`](../../../packages/topography/src/wayfind/loader.ts) | |
| [`WayfinderArtifactLoaderOptions`](../../../packages/topography/src/wayfind/loader.ts) | |
| [`WayfinderArtifactSource`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderArtifactStatus`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderArtifactStatusFresh`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderArtifactStatusMissing`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderArtifactStatusSchemaVersionDrift`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderArtifactStatusStale`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderContractRef`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderDriftStatus`](../../../packages/topography/src/wayfind/navigation.ts) | |
| [`WayfinderEntityFilterInput`](../../../packages/topography/src/wayfind/filters.ts) | |
| [`WayfinderEntityFilters`](../../../packages/topography/src/wayfind/filters.ts) | |
| [`WayfinderEntityKind`](../../../packages/topography/src/wayfind/filters.ts) | |
| [`WayfinderEntityRef`](../../../packages/topography/src/wayfind/filters.ts) | |
| [`WayfinderFact`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderFactCategory`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderFactDrift`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderFactDriftStatus`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderFactInput`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderFilterContext`](../../../packages/topography/src/wayfind/filters.ts) | |
| [`WayfinderFreshness`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderFreshnessFresh`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderFreshnessMissing`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderFreshnessSchemaVersionDrift`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderFreshnessStale`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderGraphSnapshot`](../../../packages/topography/src/wayfind/queries.ts) | Graph snapshot accepted only through composition, never surface input. |
| [`WayfinderInclude`](../../../packages/topography/src/wayfind/navigation.ts) | |
| [`WayfinderIntent`](../../../packages/topography/src/wayfind/filters.ts) | |
| [`WayfinderNavigationPlan`](../../../packages/topography/src/wayfind/navigation.ts) | |
| [`WayfinderPopulationInput`](../../../packages/topography/src/wayfind/navigation.ts) | |
| [`WayfinderRelationMode`](../../../packages/topography/src/wayfind/navigation.ts) | |
| [`WayfinderRelationResolver`](../../../packages/topography/src/wayfind/navigation.ts) | Deprecated: Use WayfinderRelationMode. |
| [`WayfinderResolvedRelationInput`](../../../packages/topography/src/wayfind/navigation.ts) | |
| [`WayfinderResolvedRelations`](../../../packages/topography/src/wayfind/navigation.ts) | |
| [`WayfinderResolver`](../../../packages/topography/src/wayfind/navigation.ts) | |
| [`WayfinderSourceMode`](../../../packages/topography/src/wayfind/navigation.ts) | |
| [`WayfinderStaleReason`](../../../packages/topography/src/wayfind/provenance.ts) | |
| [`WayfinderTopoStoreLoad`](../../../packages/topography/src/wayfind/loader.ts) | |
| [`WayfinderView`](../../../packages/topography/src/wayfind/navigation.ts) | |
| [`WorkspaceAppLockBinding`](../../../packages/topography/src/workspace-view-types.ts) | |
| [`WorkspaceAppLockFreshness`](../../../packages/topography/src/workspace-view-types.ts) | |
| [`WorkspaceAppLockObservation`](../../../packages/topography/src/workspace-view-types.ts) | Evidence for one configured app's expected app-local lock. |
| [`WorkspaceAppLockStatus`](../../../packages/topography/src/workspace-view-types.ts) | |
| [`WorkspaceTopoMetadata`](../../../packages/topography/src/types.ts) | |
| [`WorkspaceTrailCollision`](../../../packages/topography/src/types.ts) | |
| [`WorkspaceTrailEntry`](../../../packages/topography/src/types.ts) | |
| [`WorkspaceTrailIndex`](../../../packages/topography/src/types.ts) | |
| [`WorkspaceView`](../../../packages/topography/src/workspace-view-types.ts) | One canonical app-partitioned graph view plus current observation evidence. |
| [`WorkspaceViewApp`](../../../packages/topography/src/workspace-view-types.ts) | One Config-owned app and its complete saved graph. |
| [`WorkspaceViewCollectionSkip`](../../../packages/topography/src/workspace-view-types.ts) | A collection edge or policy skip observed while performing the lock census. |
| [`WorkspaceViewCollision`](../../../packages/topography/src/workspace-view-types.ts) | One graph identity owned by more than one configured app. |
| [`WorkspaceViewContent`](../../../packages/topography/src/workspace-view-types.ts) | Canonical graph content. |
| [`WorkspaceViewEvidence`](../../../packages/topography/src/workspace-view-types.ts) | Non-canonical evidence about the current workspace observation. |
| [`WriteOptions`](../../../packages/topography/src/types.ts) | |

## `@ontrails/topography/backend-support`

### `@ontrails/topography/backend-support` functions

| Name | Call | Description |
| --- | --- | --- |
| [`countPinnedSnapshots`](../../../packages/topography/src/internal/topo-snapshots.ts) | `countPinnedSnapshots(db): number` | |
| [`countPrunableSnapshots`](../../../packages/topography/src/internal/topo-snapshots.ts) | `countPrunableSnapshots(db, options): number` | |
| [`countTopoSnapshots`](../../../packages/topography/src/internal/topo-snapshots.ts) | `countTopoSnapshots(db): number` | |
| [`createStoredTopoSnapshot`](../../../packages/topography/src/internal/topo-store.ts) | `createStoredTopoSnapshot(db, topo, input?): Result<TopoSnapshot, Error>` | |
| [`getStoredTopoExport`](../../../packages/topography/src/internal/topo-store.ts) | `getStoredTopoExport(db, snapshotId): StoredTopoExport \| undefined` | |
| [`pinStoredTopoSnapshot`](../../../packages/topography/src/internal/topo-snapshots.ts) | `pinStoredTopoSnapshot(db, input): TopoSnapshot \| undefined` | |
| [`pruneUnpinnedSnapshots`](../../../packages/topography/src/internal/topo-snapshots.ts) | `pruneUnpinnedSnapshots(db, options): number` | |
| [`unpinStoredTopoSnapshot`](../../../packages/topography/src/internal/topo-snapshots.ts) | `unpinStoredTopoSnapshot(db, nameOrId): TopoSnapshot \| undefined` | |

### `@ontrails/topography/backend-support` types

| Name | Description |
| --- | --- |
| [`StoredTopoExport`](../../../packages/topography/src/internal/topo-store.ts) | |
