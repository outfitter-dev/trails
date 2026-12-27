<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/topography` exports

The saved graph of a Trails app: lockfiles, semantic diffs, and the Wayfinder queries that read them.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/topography) for full types.

## `@ontrails/topography`

### `@ontrails/topography` functions

| Name | Call | Description |
| --- | --- | --- |
| [`annotateTopoGraphForces`](../../../packages/topography/src/forces.ts) | `annotateTopoGraphForces(graph, breaking, options?): TopoGraph` | Return a topo graph with the given breaking changes recorded as accepted. |
| [`carryForwardTopoGraphForces`](../../../packages/topography/src/forces.ts) | `carryForwardTopoGraphForces(previous, next): TopoGraph` | Merge the force history of the previous graph into the next one. |
| [`collectTopoGraphOverlays`](../../../packages/topography/src/overlays.ts) | `collectTopoGraphOverlays(topo, registrations): TopoGraphOverlays \| undefined` | Collect namespaced fact overlays from overlay registrations. |
| [`collectTopoGraphVersionMarkers`](../../../packages/topography/src/versioning.ts) | `collectTopoGraphVersionMarkers(entry): readonly TrailVersionMarkerBinding[]` | List the version markers stored on a topo graph entry, ordered by version number. |
| [`createMockTopoStore`](../../../packages/topography/src/topo-store.ts) | `createMockTopoStore(seed?): ReadOnlyTopoStore` | Create an in-memory topo store from seed records, for use in tests. |
| [`createTopoSnapshot`](../../../packages/topography/src/topo-store.ts) | `createTopoSnapshot(topo, options?): Result<TopoSnapshot, Error>` | Save a topo as a new snapshot in `trails.db`, creating the database if needed. |
| [`createTopoStore`](../../../packages/topography/src/topo-store.ts) | `createTopoStore(options?): ReadOnlyTopoStore` | Open read access to the topo snapshots saved in `trails.db`. |
| [`createWayfinderEntityPredicate`](../../../packages/topography/src/wayfind/filters.ts) | `createWayfinderEntityPredicate(context, filters?): ((ref: WayfinderEntityRef) => boolean)` | Build a function that checks one graph item against filters, using a prepared context. |
| [`createWayfinderFilterContext`](../../../packages/topography/src/wayfind/filters.ts) | `createWayfinderFilterContext(topoGraph): WayfinderFilterContext` | Build the trailhead lookups that Wayfinder filters need from a topo graph. |
| [`createWayfinderGraphEntityPredicate`](../../../packages/topography/src/wayfind/filters.ts) | `createWayfinderGraphEntityPredicate(topoGraph, filters?): ((ref: WayfinderEntityRef) => boolean)` | Build a function that checks one item of a topo graph against filters. |
| [`deriveActivationGraph`](../../../packages/topography/src/activation-report.ts) | `deriveActivationGraph(app): ActivationGraphReport` | Derive which trails, signals, and sources activate each other across a topo. |
| [`deriveDeclaredTrailActivation`](../../../packages/topography/src/activation-report.ts) | `deriveDeclaredTrailActivation(trail): TrailActivationReport` | Derive the activation facts one trail declares, without reading the rest of the topo. |
| [`deriveSchemaDiffDetailSeverity`](../../../packages/topography/src/schema-diff.ts) | `deriveSchemaDiffDetailSeverity(detail): Severity \| undefined` | Recover the severity of one schema detail produced by `deriveTopoGraphDiff`. |
| [`deriveSignalActivationRelations`](../../../packages/topography/src/activation-report.ts) | `deriveSignalActivationRelations(app, signalId): SignalActivationRelations` | Find the trails that fire a signal and the trails that activate on it. |
| [`deriveSourceFingerprint`](../../../packages/topography/src/source-fingerprint.ts) | `deriveSourceFingerprint(rootDir): string` | Derive a SHA-256 fingerprint of the source files under `rootDir`. |
| [`deriveTopoGraph`](../../../packages/topography/src/derive.ts) | `deriveTopoGraph(topo, options?): TopoGraph` | Derive a deterministic topo graph from a Topo. |
| [`deriveTopoGraphBreakingChanges`](../../../packages/topography/src/diff.ts) | `deriveTopoGraphBreakingChanges(prev, curr): readonly TopoGraphBreakingChange[]` | List the differences between two topo graphs that are breaking on their own. |
| [`deriveTopoGraphDiff`](../../../packages/topography/src/diff.ts) | `deriveTopoGraphDiff(prev, curr): DiffResult` | Compare two topo graphs and rate each change as info, warning, or breaking. |
| [`deriveTopoGraphEntryHash`](../../../packages/topography/src/hash.ts) | `deriveTopoGraphEntryHash(entry): string` | Derive a stable SHA-256 hash of one complete TopoGraph entry. |
| [`deriveTopoGraphForceEntries`](../../../packages/topography/src/forces.ts) | `deriveTopoGraphForceEntries(diff, options?): readonly TopoGraphForceEntry[]` | Build the force events for one breaking change, one event for each detail. |
| [`deriveTopoGraphForceIdentity`](../../../packages/topography/src/forces.ts) | `deriveTopoGraphForceIdentity(force): string` | Derive the stable identity of one serialized v5 force event. |
| [`deriveTopoGraphHash`](../../../packages/topography/src/hash.ts) | `deriveTopoGraphHash(topoGraph): string` | Derive a stable graph hash without its generation timestamp. |
| [`deriveTopoGraphScopesSupported`](../../../packages/topography/src/permit.ts) | `deriveTopoGraphScopesSupported(graph, options?): readonly string[]` | Derive `scopes_supported` from each trail's own lock-entry permit fact without storing an aggregate scope list in `trails.lock`. |
| [`deriveTopoGraphVersionMarkerRecords`](../../../packages/topography/src/versioning.ts) | `deriveTopoGraphVersionMarkerRecords(entry): readonly TopoGraphVersionMarkerRecord[]` | List a trail's versions with their markers, short display markers, and which one is current. |
| [`deriveTrailChallengeScopes`](../../../packages/topography/src/permit.ts) | `deriveTrailChallengeScopes(permit): readonly string[]` | Derive the sorted, deduplicated challenge scopes for one trail from its lock-entry permit fact. |
| [`deriveTrailErrorFacts`](../../../packages/topography/src/wayfind/error-facts.ts) | `deriveTrailErrorFacts(topoGraph, options?): readonly TrailErrorFacts[]` | List the errors each trail in a topo graph documents or handles, plus any evidence you supply. |
| [`deriveWorkspaceView`](../../../packages/topography/src/workspace-view.ts) | `deriveWorkspaceView(options): Promise<WorkspaceView>` | Derive the workspace's canonical app-partitioned graph view from Config app identity and app-local locks. |
| [`filterWayfinderEntityRefs`](../../../packages/topography/src/wayfind/filters.ts) | `filterWayfinderEntityRefs(topoGraph, filters?): readonly WayfinderEntityRef[]` | List the items in a topo graph that match every given filter. |
| [`isTopoArtifactRegenerationError`](../../../packages/topography/src/io.ts) | `isTopoArtifactRegenerationError(error): error is Error` | Check whether an error means a `trails.lock` or `topo.lock` file has invalid or unsupported content. |
| [`listTopoSnapshots`](../../../packages/topography/src/topo-store.ts) | `listTopoSnapshots(options?): readonly TopoSnapshot[]` | List saved topo snapshots from `trails.db`, newest first. |
| [`listWayfinderEntityRefs`](../../../packages/topography/src/wayfind/filters.ts) | `listWayfinderEntityRefs(topoGraph): readonly WayfinderEntityRef[]` | List every item Wayfinder can look up in a topo graph, including trailheads, surfaces, and trail versions. |
| [`loadWayfinderArtifacts`](../../../packages/topography/src/wayfind/loader.ts) | `loadWayfinderArtifacts(options?): Promise<WayfinderArtifactLoad>` | Load saved Wayfinder artifacts without creating local state. |
| [`pinTopoSnapshot`](../../../packages/topography/src/topo-store.ts) | `pinTopoSnapshot(id, name, options?): TopoSnapshot \| undefined` | Pin a saved topo snapshot under a name so that pruning keeps it. |
| [`readLockManifest`](../../../packages/topography/src/io.ts) | `readLockManifest(options?): Promise<LockManifest \| null>` | Read a lock v4 manifest from `<dir>/trails.lock`. |
| [`readTopoGraph`](../../../packages/topography/src/io.ts) | `readTopoGraph(options?): Promise<TopoGraph \| null>` | Read a topo graph from `<dir>/trails.lock` or legacy `<dir>/topo.lock`. |
| [`readTrailsLock`](../../../packages/topography/src/io.ts) | `readTrailsLock(options?): Promise<TrailsLock \| null>` | Read a v5 Trails lock envelope from `<dir>/trails.lock`. |
| [`readWorkspaceLock`](../../../packages/topography/src/io.ts) | `readWorkspaceLock(options?): Promise<WorkspaceTrailIndex \| null>` | Deprecated: Use `readWorkspaceTrailIndex`. |
| [`readWorkspaceTopoMetadata`](../../../packages/topography/src/io.ts) | `readWorkspaceTopoMetadata(options?): Promise<WorkspaceTopoMetadata \| null>` | Read workspace metadata from the current topo graph artifact. |
| [`readWorkspaceTrailIndex`](../../../packages/topography/src/io.ts) | `readWorkspaceTrailIndex(options?): Promise<WorkspaceTrailIndex \| null>` | Read the workspace trail-id index from the current topo graph artifact. |
| [`resolveTopoGraphVersionReference`](../../../packages/topography/src/versioning.ts) | `resolveTopoGraphVersionReference(entry, reference): TopoGraphVersionMarkerResolution` | Find the trail version that a version number or marker prefix refers to. |
| [`resolveWayfinderPopulation`](../../../packages/topography/src/wayfind/navigation.ts) | `resolveWayfinderPopulation(graph, input): readonly WayfinderEntityRef[]` | List the items in a topo graph that match the filters, up to the limit. |
| [`resolveWayfinderRelations`](../../../packages/topography/src/wayfind/navigation.ts) | `resolveWayfinderRelations(graph, input): Result<WayfinderResolvedRelations \| undefined, AmbiguousError>` | Find what an item in a topo graph depends on, what it affects, or both. |
| [`serializeTrailsLock`](../../../packages/topography/src/io.ts) | `serializeTrailsLock(value): string` | Validate and serialize a v5 app lock using the same bytes as compile and resolve. |
| [`stripTopoGraphForces`](../../../packages/topography/src/forces.ts) | `stripTopoGraphForces(graph): TopoGraph` | Return a copy of a topo graph without its force history. |
| [`unpinTopoSnapshot`](../../../packages/topography/src/topo-store.ts) | `unpinTopoSnapshot(nameOrId, options?): TopoSnapshot \| undefined` | Remove the pin from a saved topo snapshot, found by pin name or snapshot ID. |
| [`wayfinderDriftFromArtifactStatus`](../../../packages/topography/src/wayfind/provenance.ts) | `wayfinderDriftFromArtifactStatus(artifactStatus): WayfinderFactDrift` | Convert the status of saved artifacts into the drift recorded on a fact. |
| [`wayfinderDriftFromFreshness`](../../../packages/topography/src/wayfind/provenance.ts) | `wayfinderDriftFromFreshness(artifactStatus): WayfinderFactDrift` | Convert the status of saved artifacts into fact drift, exactly as `wayfinderDriftFromArtifactStatus` does. |
| [`wayfinderFact`](../../../packages/topography/src/wayfind/provenance.ts) | `wayfinderFact(fact): WayfinderFact<TValue>` | Build a Wayfinder fact, working out its drift from the artifact status when you omit it. |
| [`wayfinderTopoGraphSource`](../../../packages/topography/src/wayfind/loader.ts) | `wayfinderTopoGraphSource(options?)` | Describe the `trails.lock` file that the given options point to, for use as a fact's source. |
| [`wayfinderTopoStoreSource`](../../../packages/topography/src/wayfind/loader.ts) | `wayfinderTopoStoreSource(options?)` | Describe the `trails.db` file that the given options point to, for use as a fact's source. |
| [`writeLockManifest`](../../../packages/topography/src/io.ts) | `writeLockManifest(lockManifest, options?): Promise<string>` | Write a lock v4 manifest to `<dir>/trails.lock`. |
| [`writeTopoGraph`](../../../packages/topography/src/io.ts) | `writeTopoGraph(topoGraph, options?): Promise<string>` | Write a topo graph to `<dir>/topo.lock`. |
| [`writeTrailsLock`](../../../packages/topography/src/io.ts) | `writeTrailsLock(trailsLock, options?): Promise<string>` | Write a v5 Trails lock envelope to `<dir>/trails.lock`. |

### `@ontrails/topography` values

| Name | Kind | Description |
| --- | --- | --- |
| [`LOCK_MANIFEST_SCHEMA_VERSION`](../../../packages/topography/src/types.ts) | `4` | Schema version that a lock manifest must have to be read or written. |
| [`TOPO_GRAPH_SCHEMA_VERSION`](../../../packages/topography/src/types.ts) | `4` | Schema version that a topo graph must have to be read from a lock. |
| [`TOPO_STORE_SCHEMA_VERSION`](../../../packages/topography/src/topo-store.ts) | `14` | Current schema version of the topo tables in `trails.db`. |
| [`TRAILS_LOCK_SCHEMA_VERSION`](../../../packages/topography/src/types.ts) | `5` | Schema version of the current `trails.lock` format. |
| [`WORKSPACE_VIEW_SCHEMA_VERSION`](../../../packages/topography/src/workspace-view-types.ts) | `1` | Version of the canonical workspace-view hash contract. |
| [`lockManifestArtifactSchema`](../../../packages/topography/src/types.ts) | Zod schema | Lock v4 manifest artifact pointer. |
| [`lockManifestSchema`](../../../packages/topography/src/types.ts) | Zod schema | Zod schema for a lock manifest: its scope, entry counts, and topo graph file and hash. |
| [`lockManifestSummarySchema`](../../../packages/topography/src/types.ts) | Zod schema | Zod schema for the entry counts in a lock. |
| [`topoGraphLibraryDerivedSchema`](../../../packages/topography/src/types.ts) | Zod schema | Zod schema for the library section of a topo graph: exports, exclusions, and collisions. |
| [`topoGraphSchema`](../../../packages/topography/src/types.ts) | Zod schema | Zod schema for a saved topo graph, as `trails.lock` embeds it. |
| [`topoGraphTrailheadEntrySchema`](../../../packages/topography/src/types.ts) | Zod schema | Zod schema for a trailhead in a topo graph. |
| [`topoStore`](../../../packages/topography/src/topo-store.ts) | resource | Resource that gives trails read access to the topo snapshots saved in `trails.db`. |
| [`trailsLockSchema`](../../../packages/topography/src/types.ts) | Zod schema | Zod schema for the contents of a `trails.lock` file. |
| [`wayfindAdaptersTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that lists the adapters found in a workspace, with package and conformance evidence. |
| [`wayfindContractTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that returns the contract of one saved item, such as its input, output, and resources. |
| [`wayfindDescribeTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that returns the full saved details of one item in the topo graph. |
| [`wayfindDiffTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that compares the saved topo graph with a baseline graph from another directory. |
| [`wayfindEntitiesTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that lists saved entities with their identity field and references. |
| [`wayfindErrorsTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that lists the errors each saved trail documents or handles. |
| [`wayfindExamplesTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that lists the saved examples of trails, trail versions, and signals without running them. |
| [`wayfindImpactTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that follows relations step by step from one item in the saved topo graph. |
| [`wayfindNearbyTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that lists the items directly related to one item, grouped by relation. |
| [`wayfindOverlayTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that reads the facts stored under one overlay namespace in the saved topo graph. |
| [`wayfindOverviewTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that counts the trails, entities, trailheads, and other items in the saved topo graph. |
| [`wayfindResourcesTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that lists saved resources and the trails that use each one. |
| [`wayfindSearchTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that finds items of any kind in the saved topo graph and returns their IDs and kinds. |
| [`wayfindSignalsTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that lists saved signals with the trails that produce and consume them. |
| [`wayfindSurfacesTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that lists the surfaces in the saved topo graph with their trails, trailheads, and scopes. |
| [`wayfindTrailheadsTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that lists saved trailheads with their member trails and surfaces. |
| [`wayfindTrailsTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that lists saved trails with their intent, permit, surfaces, resources, and signals. |
| [`wayfindVersionsTrail`](../../../packages/topography/src/wayfind/queries.ts) | trail | Trail that lists the current and earlier versions of saved trails. |
| [`wayfinderDriftStatusSchema`](../../../packages/topography/src/wayfind/navigation.ts) | Zod schema | Zod schema for whether saved artifacts are missing, consistent, or out of date. |
| [`wayfinderEntityFilterSchema`](../../../packages/topography/src/wayfind/filters.ts) | Zod schema | Zod schema for Wayfinder filters. |
| [`wayfinderEntityKindSchema`](../../../packages/topography/src/wayfind/filters.ts) | Zod schema | Zod schema for the kinds of item Wayfinder can look up in a topo graph. |
| [`wayfinderGraphSnapshotSchema`](../../../packages/topography/src/wayfind/queries.ts) | Zod schema | Captured graph and provenance shared by one composed Wayfinder read. |
| [`wayfinderIncludeSchema`](../../../packages/topography/src/wayfind/navigation.ts) | Zod schema | Zod schema for the extra kinds of fact a Wayfinder result can include. |
| [`wayfinderIntentSchema`](../../../packages/topography/src/wayfind/filters.ts) | Zod schema | Zod schema for the trail intents Wayfinder can filter by. |
| [`wayfinderNavigationPlanSchema`](../../../packages/topography/src/wayfind/navigation.ts) | Zod schema | Zod schema for a Wayfinder request. |
| [`wayfinderRelationModeSchema`](../../../packages/topography/src/wayfind/navigation.ts) | Zod schema | Zod schema for which relations to follow from an item: `related`, `deps`, or `impact`. |
| [`wayfinderResolverSchema`](../../../packages/topography/src/wayfind/navigation.ts) | Zod schema | Zod schema for how a Wayfinder target is looked up. |
| [`wayfinderSourceModeSchema`](../../../packages/topography/src/wayfind/navigation.ts) | Zod schema | Zod schema for whether Wayfinder reads saved lock files or the app's current source. |
| [`wayfinderTopo`](../../../packages/topography/src/wayfind/queries.ts) | constant | Topo that holds the `wayfind.*` trails for reading saved topo graphs. |
| [`wayfinderViewSchema`](../../../packages/topography/src/wayfind/navigation.ts) | Zod schema | Zod schema for the forms in which Wayfinder can return a result. |
| [`workspaceTopoMetadataSchema`](../../../packages/topography/src/types.ts) | Zod schema | Workspace metadata serialized into a workspace-scope TopoGraph. |
| [`workspaceTrailCollisionSchema`](../../../packages/topography/src/types.ts) | Zod schema | A trail id exported by more than one app in a workspace topo graph. |
| [`workspaceTrailEntrySchema`](../../../packages/topography/src/types.ts) | Zod schema | Workspace-owned trail entry serialized into a workspace topo graph. |
| [`workspaceTrailIndexSchema`](../../../packages/topography/src/types.ts) | Zod schema | Workspace-wide trail-id index serialized into a workspace topo graph. |

### `@ontrails/topography` types

| Name | Description |
| --- | --- |
| [`ActivationChainReport`](../../../packages/topography/src/activation-report.ts) | One signal link in a topo: the producing trail, the signal, and the consuming trail. |
| [`ActivationEdgeReport`](../../../packages/topography/src/activation-report.ts) | One link from an activation source to a trail it activates. |
| [`ActivationGraphReport`](../../../packages/topography/src/activation-report.ts) | Activation facts for a whole topo, with lookups by signal ID, source key, and trail ID. |
| [`ActivationOverviewReport`](../../../packages/topography/src/activation-report.ts) | Activation chains, edges, signals, and sources in a topo, and the trails that take part. |
| [`ActivationSourceReport`](../../../packages/topography/src/activation-report.ts) | Facts about one activation source, such as its kind, schedule, route, and payload schema. |
| [`CreateTopoSnapshotInput`](../../../packages/topography/src/internal/topo-snapshots.ts) | Details to record with a new topo snapshot, such as the app name and Git state. |
| [`DeriveTopoGraphOptions`](../../../packages/topography/src/types.ts) | Options for `deriveTopoGraph`: the overlays to include and whether to derive CLI auth shortcuts. |
| [`DeriveTopoGraphScopesSupportedOptions`](../../../packages/topography/src/permit.ts) | Options for deriving `scopes_supported` from per-trail lock facts. |
| [`DeriveWorkspaceViewOptions`](../../../packages/topography/src/workspace-view-types.ts) | Options for `deriveWorkspaceView`: the workspace, the apps to select, and how to check their locks. |
| [`DiffEntry`](../../../packages/topography/src/types.ts) | One change between two topo graphs, with its severity and a description of each difference. |
| [`DiffResult`](../../../packages/topography/src/types.ts) | All changes between two topo graphs, listed together and grouped by severity. |
| [`JsonSchema`](../../../packages/topography/src/types.ts) | A JSON Schema object produced by zodToJsonSchema. |
| [`ListTopoSnapshotsOptions`](../../../packages/topography/src/internal/topo-snapshots.ts) | Filters for listing topo snapshots by pin state, position, and count. |
| [`LockManifest`](../../../packages/topography/src/types.ts) | Summary of a lock: its scope, its entry counts, and the hash of its topo graph. |
| [`LockManifestArtifact`](../../../packages/topography/src/types.ts) | Path and SHA-256 hash of the topo graph file that a lock manifest describes. |
| [`LockManifestSummary`](../../../packages/topography/src/types.ts) | Number of trails, entities, signals, and resources in a locked topo graph. |
| [`MockTopoStoreSeed`](../../../packages/topography/src/topo-store.ts) | Records to preload into `createMockTopoStore`. |
| [`ReadOnlyTopoStore`](../../../packages/topography/src/topo-store.ts) | Read access to saved topo snapshots and the trails, entities, signals, and resources in them. |
| [`ReadOptions`](../../../packages/topography/src/types.ts) | Where to read lock files from. |
| [`SignalActivationRelations`](../../../packages/topography/src/activation-report.ts) | IDs of the trails that fire a signal and the trails that activate on it. |
| [`TopoGraph`](../../../packages/topography/src/types.ts) | A serializable description of an app: its trails, entities, signals, and resources, and how they connect. |
| [`TopoGraphActivationEdge`](../../../packages/topography/src/types.ts) | One link in a topo graph from an activation source to a trail it activates. |
| [`TopoGraphActivationEntry`](../../../packages/topography/src/types.ts) | An activation source declared by a trail, as listed on that trail's topo graph entry. |
| [`TopoGraphActivationSource`](../../../packages/topography/src/types.ts) | Facts about one activation source in a topo graph, such as its kind, schedule, and route. |
| [`TopoGraphBreakingChange`](../../../packages/topography/src/diff.ts) | One breaking difference between two topo graphs. |
| [`TopoGraphEntityReference`](../../../packages/topography/src/types.ts) | A field on one entity that holds the ID of another entity. |
| [`TopoGraphEntry`](../../../packages/topography/src/types.ts) | One trail, entity, signal, or resource in a topo graph, with its contract. |
| [`TopoGraphFieldOverride`](../../../packages/topography/src/types.ts) | An input field whose presentation a trail overrides, and which parts it overrides. |
| [`TopoGraphFieldOverrideKey`](../../../packages/topography/src/types.ts) | Part of an input field's presentation that a trail can override. |
| [`TopoGraphForceEntry`](../../../packages/topography/src/types.ts) | Record of a breaking change that was accepted with `trails compile --force`. |
| [`TopoGraphForceOptions`](../../../packages/topography/src/forces.ts) | Time and reason to record with accepted breaking changes. |
| [`TopoGraphLayerReference`](../../../packages/topography/src/types.ts) | A layer attached to a trail or to the whole topo, with its input schema if it has one. |
| [`TopoGraphLibraryCollision`](../../../packages/topography/src/types.ts) | A library export name that more than one trail resolves to. |
| [`TopoGraphLibraryDerived`](../../../packages/topography/src/types.ts) | How a topo appears as a library: its exports, the trails left out, and any name collisions. |
| [`TopoGraphLibraryExclusion`](../../../packages/topography/src/types.ts) | A trail left out of the library exports, and why. |
| [`TopoGraphLibraryExclusionReason`](../../../packages/topography/src/types.ts) | Why a trail is not exported from the library: a draft ID, activation sources, or internal visibility. |
| [`TopoGraphLibraryExport`](../../../packages/topography/src/types.ts) | One function that a topo exposes as a library, with the trail it runs and its schemas. |
| [`TopoGraphLibraryExportSource`](../../../packages/topography/src/types.ts) | Where the name of a library export came from. |
| [`TopoGraphOverlayRegistration`](../../../packages/topography/src/types.ts) | A namespaced overlay contribution consumed by the topo graph derivers as data. |
| [`TopoGraphOverlays`](../../../packages/topography/src/types.ts) | Namespaced fact overlays embedded on a topo graph, keyed by contribution namespace. |
| [`TopoGraphTrailheadEntry`](../../../packages/topography/src/types.ts) | A trailhead in a topo graph: one surface entry that groups several trails. |
| [`TopoGraphVersionDetour`](../../../packages/topography/src/types.ts) | A detour on an earlier trail version: the error it recovers from and its attempt limit. |
| [`TopoGraphVersionEntry`](../../../packages/topography/src/types.ts) | An earlier version of a trail that a topo graph still describes. |
| [`TopoGraphVersionMarkerRecord`](../../../packages/topography/src/versioning.ts) | A trail version with its content marker and the shortest marker prefix that identifies it. |
| [`TopoGraphVersionMarkerResolution`](../../../packages/topography/src/versioning.ts) | The trail version that a reference resolved to, with the reference as text. |
| [`TopoSnapshot`](../../../packages/topography/src/internal/topo-snapshots.ts) | A saved record of a topo at one point in time, with its counts, Git state, and pin name. |
| [`TopoStoreActivationContextRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | Counts and keys of the activation sources that can start one stored trail. |
| [`TopoStoreEntityRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | A stored entity entry from the topo graph, with the ID of its snapshot. |
| [`TopoStoreEntryKind`](../../../packages/topography/src/internal/topo-store-read.ts) | Kind of a stored topo graph entry: trail, entity, signal, or resource. |
| [`TopoStoreExportRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | The topo graph and lock manifest saved with a snapshot, both parsed and as raw JSON. |
| [`TopoStoreRef`](../../../packages/topography/src/internal/topo-store-read.ts) | Which snapshot to read, by pin name or by snapshot ID. |
| [`TopoStoreResourceRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | A stored resource, with its mock and health check support and the trails that use it. |
| [`TopoStoreSignalDetailRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | A stored signal with its payload schema and example payloads. |
| [`TopoStoreSignalRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | Summary of a stored signal, with the trails that produce and consume it. |
| [`TopoStoreSurfaceDerivedRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | The name that a stored trail was given on one surface. |
| [`TopoStoreTopoGraphEntryRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | A stored topo graph entry of any kind, with the ID of its snapshot. |
| [`TopoStoreTopoGraphRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | A stored topo graph together with the snapshot it was saved in. |
| [`TopoStoreTrailDetailRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | A stored trail with its full contract, including schemas, examples, composed trails, and activation. |
| [`TopoStoreTrailRecord`](../../../packages/topography/src/internal/topo-store-read.ts) | Summary of a stored trail, as returned when listing trails. |
| [`TrailActivationReport`](../../../packages/topography/src/activation-report.ts) | What activates one trail, and what that trail activates in turn through the signals it fires. |
| [`TrailErrorEvidenceInput`](../../../packages/topography/src/wayfind/error-facts.ts) | An error that analysis or a running trail showed, to add to a trail's error facts. |
| [`TrailErrorFact`](../../../packages/topography/src/wayfind/error-facts.ts) | One error linked to a trail, with where the link came from and how complete that source is. |
| [`TrailErrorFactKind`](../../../packages/topography/src/wayfind/error-facts.ts) | How an error is linked to a trail: documented by an example, handled by a detour, inferred, or observed. |
| [`TrailErrorFactProvenance`](../../../packages/topography/src/wayfind/error-facts.ts) | Where an error fact came from, such as a trail example, a detour, or a runtime observation. |
| [`TrailErrorFacts`](../../../packages/topography/src/wayfind/error-facts.ts) | The errors known for one trail, with how complete each kind of fact is. |
| [`TrailErrorFactsCompleteness`](../../../packages/topography/src/wayfind/error-facts.ts) | Whether a set of error facts is complete, partial, or unknown, and why. |
| [`TrailErrorFactsOptions`](../../../packages/topography/src/wayfind/error-facts.ts) | Options for `deriveTrailErrorFacts`: extra evidence to include and the surfaces to map errors for. |
| [`TrailErrorTaxonomyFacts`](../../../packages/topography/src/wayfind/error-facts.ts) | Category, retryability, and surface codes of an error class. |
| [`TrailsLock`](../../../packages/topography/src/types.ts) | Contents of a `trails.lock` file: the topo graph, its hash, its scope, and entry counts. |
| [`UnownedWorkspaceLockObservation`](../../../packages/topography/src/workspace-view-types.ts) | A lock found inside the collection but not owned by `workspace.apps`. |
| [`WayfinderArtifactKind`](../../../packages/topography/src/wayfind/provenance.ts) | Kind of saved artifact that Wayfinder reads: the lock manifest, topo graph, or topo store. |
| [`WayfinderArtifactLoad`](../../../packages/topography/src/wayfind/loader.ts) | The saved topo graph, lock manifest, and topo store data, with whether they agree. |
| [`WayfinderArtifactLoaderOptions`](../../../packages/topography/src/wayfind/loader.ts) | Where to find the lock files and `trails.db` to load. |
| [`WayfinderArtifactSource`](../../../packages/topography/src/wayfind/provenance.ts) | The saved artifact a fact was read from, with its path and schema version when known. |
| [`WayfinderArtifactStatus`](../../../packages/topography/src/wayfind/provenance.ts) | Whether saved artifacts are fresh, missing, stale, or in an unsupported format, with details. |
| [`WayfinderArtifactStatusFresh`](../../../packages/topography/src/wayfind/provenance.ts) | Status when all saved artifacts are present and agree with each other. |
| [`WayfinderArtifactStatusMissing`](../../../packages/topography/src/wayfind/provenance.ts) | Status when one or more saved artifacts do not exist, with the missing ones listed. |
| [`WayfinderArtifactStatusSchemaVersionDrift`](../../../packages/topography/src/wayfind/provenance.ts) | Status when a saved artifact has a format this version cannot read, with a recovery message. |
| [`WayfinderArtifactStatusStale`](../../../packages/topography/src/wayfind/provenance.ts) | Status when saved artifacts disagree with each other or with the source, with the reasons. |
| [`WayfinderContractRef`](../../../packages/topography/src/wayfind/provenance.ts) | The part of a topo that a fact was derived from, optionally down to one field. |
| [`WayfinderDriftStatus`](../../../packages/topography/src/wayfind/navigation.ts) | Whether saved artifacts are missing, consistent, or out of date. |
| [`WayfinderEntityFilterInput`](../../../packages/topography/src/wayfind/filters.ts) | Filters for finding items in a topo graph, such as kind, ID, intent, and surface. |
| [`WayfinderEntityFilters`](../../../packages/topography/src/wayfind/filters.ts) | Wayfinder filters after validation. |
| [`WayfinderEntityKind`](../../../packages/topography/src/wayfind/filters.ts) | Kind of item that Wayfinder can look up in a topo graph. |
| [`WayfinderEntityRef`](../../../packages/topography/src/wayfind/filters.ts) | One item found in a topo graph, with its ID, kind, and the graph data behind it. |
| [`WayfinderFact`](../../../packages/topography/src/wayfind/provenance.ts) | A value read by Wayfinder, with its source, category, and whether it may be out of date. |
| [`WayfinderFactCategory`](../../../packages/topography/src/wayfind/provenance.ts) | How a fact came to be known: authored, derived, inferred, or observed. |
| [`WayfinderFactDrift`](../../../packages/topography/src/wayfind/provenance.ts) | Whether the artifacts behind a fact are missing or out of date, with the reasons when known. |
| [`WayfinderFactDriftStatus`](../../../packages/topography/src/wayfind/provenance.ts) | Whether the artifacts behind a fact are absent, aligned, or drifted. |
| [`WayfinderFactInput`](../../../packages/topography/src/wayfind/provenance.ts) | Input for `wayfinderFact`, where `drift` is optional. |
| [`WayfinderFilterContext`](../../../packages/topography/src/wayfind/filters.ts) | Trailhead lookups for a topo graph, used to match filters on trailheads and surfaces. |
| [`WayfinderFreshness`](../../../packages/topography/src/wayfind/provenance.ts) | Alias of `WayfinderArtifactStatus`. |
| [`WayfinderFreshnessFresh`](../../../packages/topography/src/wayfind/provenance.ts) | Alias of `WayfinderArtifactStatusFresh`. |
| [`WayfinderFreshnessMissing`](../../../packages/topography/src/wayfind/provenance.ts) | Alias of `WayfinderArtifactStatusMissing`. |
| [`WayfinderFreshnessSchemaVersionDrift`](../../../packages/topography/src/wayfind/provenance.ts) | Alias of `WayfinderArtifactStatusSchemaVersionDrift`. |
| [`WayfinderFreshnessStale`](../../../packages/topography/src/wayfind/provenance.ts) | Alias of `WayfinderArtifactStatusStale`. |
| [`WayfinderGraphSnapshot`](../../../packages/topography/src/wayfind/queries.ts) | Graph snapshot accepted only through composition, never surface input. |
| [`WayfinderInclude`](../../../packages/topography/src/wayfind/navigation.ts) | Extra kind of fact to attach to a Wayfinder result. |
| [`WayfinderIntent`](../../../packages/topography/src/wayfind/filters.ts) | Trail intent that Wayfinder can filter by. |
| [`WayfinderNavigationPlan`](../../../packages/topography/src/wayfind/navigation.ts) | A Wayfinder request with defaults applied: what to read, how to find it, and how to show it. |
| [`WayfinderPopulationInput`](../../../packages/topography/src/wayfind/navigation.ts) | Filters and limit for `resolveWayfinderPopulation`. |
| [`WayfinderRelationMode`](../../../packages/topography/src/wayfind/navigation.ts) | Which relations to follow from an item: upstream (`deps`), downstream (`impact`), or both (`related`). |
| [`WayfinderRelationResolver`](../../../packages/topography/src/wayfind/navigation.ts) | Deprecated: Use WayfinderRelationMode. |
| [`WayfinderResolvedRelationInput`](../../../packages/topography/src/wayfind/navigation.ts) | The item to start from and how far to follow its relations, for `resolveWayfinderRelations`. |
| [`WayfinderResolvedRelations`](../../../packages/topography/src/wayfind/navigation.ts) | The items and relations found around one item in a topo graph. |
| [`WayfinderResolver`](../../../packages/topography/src/wayfind/navigation.ts) | How a Wayfinder target is looked up: by ID, pattern, search query, or source file. |
| [`WayfinderSourceMode`](../../../packages/topography/src/wayfind/navigation.ts) | Whether Wayfinder reads saved lock files (`locked`) or the app's current source (`live`). |
| [`WayfinderStaleReason`](../../../packages/topography/src/wayfind/provenance.ts) | One mismatch that makes saved artifacts stale, with the expected and actual values when there are any. |
| [`WayfinderTopoStoreLoad`](../../../packages/topography/src/wayfind/loader.ts) | Everything loaded from the newest topo snapshot in `trails.db`. |
| [`WayfinderView`](../../../packages/topography/src/wayfind/navigation.ts) | Form in which Wayfinder returns a result, such as a list, a contract, or a map. |
| [`WorkspaceAppLockBinding`](../../../packages/topography/src/workspace-view-types.ts) | Whether a lock file names the app it is configured for. |
| [`WorkspaceAppLockFreshness`](../../../packages/topography/src/workspace-view-types.ts) | Whether an app's lock matches the current graph hash supplied for it. |
| [`WorkspaceAppLockObservation`](../../../packages/topography/src/workspace-view-types.ts) | Evidence for one configured app's expected app-local lock. |
| [`WorkspaceAppLockStatus`](../../../packages/topography/src/workspace-view-types.ts) | Whether an app's lock file could be found, read, and validated. |
| [`WorkspaceTopoMetadata`](../../../packages/topography/src/types.ts) | Trail index and ID collisions stored in a topo graph that covers a whole workspace. |
| [`WorkspaceTrailCollision`](../../../packages/topography/src/types.ts) | A trail ID that more than one app in a workspace defines, with the apps that own it. |
| [`WorkspaceTrailEntry`](../../../packages/topography/src/types.ts) | The app and module that own one trail in a workspace. |
| [`WorkspaceTrailIndex`](../../../packages/topography/src/types.ts) | Lookup from trail ID to the app and module that own it in a workspace. |
| [`WorkspaceView`](../../../packages/topography/src/workspace-view-types.ts) | One canonical app-partitioned graph view plus current observation evidence. |
| [`WorkspaceViewApp`](../../../packages/topography/src/workspace-view-types.ts) | One Config-owned app and its complete saved graph. |
| [`WorkspaceViewCollectionSkip`](../../../packages/topography/src/workspace-view-types.ts) | A collection edge or policy skip observed while performing the lock census. |
| [`WorkspaceViewCollision`](../../../packages/topography/src/workspace-view-types.ts) | One graph identity owned by more than one configured app. |
| [`WorkspaceViewContent`](../../../packages/topography/src/workspace-view-types.ts) | Canonical graph content. |
| [`WorkspaceViewEvidence`](../../../packages/topography/src/workspace-view-types.ts) | Non-canonical evidence about the current workspace observation. |
| [`WriteOptions`](../../../packages/topography/src/types.ts) | Where to write lock files. |

## `@ontrails/topography/backend-support`

### `@ontrails/topography/backend-support` functions

| Name | Call | Description |
| --- | --- | --- |
| [`countPinnedSnapshots`](../../../packages/topography/src/internal/topo-snapshots.ts) | `countPinnedSnapshots(db): number` | Count the pinned topo snapshots in an open `trails.db`. |
| [`countPrunableSnapshots`](../../../packages/topography/src/internal/topo-snapshots.ts) | `countPrunableSnapshots(db, options): number` | Count the unpinned topo snapshots left over after keeping the newest `keep`. |
| [`countTopoSnapshots`](../../../packages/topography/src/internal/topo-snapshots.ts) | `countTopoSnapshots(db): number` | Count all topo snapshots in an open `trails.db`, pinned or not. |
| [`createStoredTopoSnapshot`](../../../packages/topography/src/internal/topo-store.ts) | `createStoredTopoSnapshot(db, topo, input?): Result<TopoSnapshot, Error>` | Save a topo as a new snapshot in an open `trails.db`. |
| [`getStoredTopoExport`](../../../packages/topography/src/internal/topo-store.ts) | `getStoredTopoExport(db, snapshotId): StoredTopoExport \| undefined` | Read the raw topo graph and lock manifest JSON saved with a snapshot. |
| [`pinStoredTopoSnapshot`](../../../packages/topography/src/internal/topo-snapshots.ts) | `pinStoredTopoSnapshot(db, input): TopoSnapshot \| undefined` | Pin a topo snapshot under a name in an open `trails.db`. |
| [`pruneUnpinnedSnapshots`](../../../packages/topography/src/internal/topo-snapshots.ts) | `pruneUnpinnedSnapshots(db, options): number` | Delete unpinned topo snapshots except the newest `keep`, and return how many were deleted. |
| [`unpinStoredTopoSnapshot`](../../../packages/topography/src/internal/topo-snapshots.ts) | `unpinStoredTopoSnapshot(db, nameOrId): TopoSnapshot \| undefined` | Remove the pin from a topo snapshot, found by pin name or snapshot ID, in an open `trails.db`. |

### `@ontrails/topography/backend-support` types

| Name | Description |
| --- | --- |
| [`StoredTopoExport`](../../../packages/topography/src/internal/topo-store.ts) | The topo graph and lock manifest saved with a snapshot, as raw JSON strings, plus the graph hash. |
