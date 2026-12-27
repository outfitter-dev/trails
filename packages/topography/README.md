# @ontrails/topography

Topography is the durable graph substrate for Trails: deterministic TopoGraphs, lockfile helpers, semantic diffing, topo-store persistence, and Wayfinder graph-read APIs.

Most applications reach this package through top-level `trails compile`, `trails validate`, and `trails diff`. Those CLI trails layer workspace and topo-store behavior on top of the building blocks in `@ontrails/topography`. The package itself ships library entry points, not a separate CLI binary, and retired `trails topo compile`, `trails topo verify`, and `trails topo check` forms are not aliases.

## Why this package earns a README

[ADR-0042](../../docs/adr/0042-core-topography-boundary-doctrine.md) draws the boundary by lifecycle: core owns the in-process graph, while Topography owns durable graph artifacts that cross process boundaries or compare state across time. That boundary is easy to blur because the same authored topo feeds both runtime execution and saved evidence, so this README keeps the package's job explicit.

The four-role story is:

- author with core;
- resolve to the topography;
- render with surfaces;
- govern with Warden.

This is not a private helper package. The Trails operator app consumes Topography for compile, validate, run, survey, topo history, and Wayfinder support. `@ontrails/warden` consumes it for drift detection and topo-aware governance rules. `apps/trails-demo` consumes it as the example app's governance proof. Regrade's contract suite also derives TopoGraph evidence through it. Those independent consumers make the package boundary worth documenting directly.

## What it owns

- deterministic TopoGraph generation from an established topo
- deterministic app-partitioned workspace views from Config-owned app identity
  and app-local locks, with completeness, binding, freshness, collection-edge,
  and unowned-lock evidence kept outside the canonical hash
- structured example and field-override provenance derivation for TopoGraph entries
- stable hashing for CI drift detection
- semantic diffing between two TopoGraphs
- file I/O helpers for app-root `trails.lock` plus legacy artifact-family readers
- the topo-store: queryable persistence of the resolved topo graph in the shared
  `trails.db` in the per-user Trails state store, including snapshots, pinning,
  history, and read-only query accessors (relocated from `@ontrails/core` per
  ADR-0042)
- Wayfinder graph-read trails and helpers over saved Topography artifacts,
  including artifact loading, provenance envelopes, typed entity filters,
  relation traversal, error facts, adapter facts, and explicit graph diffs

Configured workspace lock observation reconciles authored app roots with their canonical physical paths, including case-only differences on case-insensitive filesystems. This preserves the authored app identity while applying lock-scope exclusions and collection boundaries to the same physical app; a case-only spelling does not create an unowned lock.

`@ontrails/topography` is the durable graph substrate for Trails. Generic `trails-db` plumbing (read/write SQLite handles, subsystem schema management, derived paths) stays in `@ontrails/core` so other subsystems (tracing, signals) can share it without depending on Topography.

## Usage

Force audit retention and graph diffs use complete serialized event facts through `deriveTopoGraphForceIdentity(force)`. Timestamp-only or reason-only changes remain audit warnings. `carryForwardTopoGraphForces(previous, next)` preserves the next graph's event order and appends unseen parent events by `(kind, id)`. Orphan events move unchanged to graph-level history; an identical graph copy takes precedence over an entry copy. A mismatched event container raises `ValidationError` before union. These helpers retain evidence rather than granting authorization or resolving pending obligations. For generated-lock conflicts, use [Trails Lock Recovery](../../docs/contributing/trails-lock-recovery.md).

```typescript
import {
  deriveTopoGraph,
  deriveTopoGraphDiff,
  deriveTopoGraphHash,
  trailsLockSchema,
  writeTrailsLock,
} from '@ontrails/topography';

const topoGraph = deriveTopoGraph(graph);
const hash = deriveTopoGraphHash(topoGraph);
const artifactOptions = { dir: process.cwd() }; // Run from the owning app root.

const lock = trailsLockSchema.parse({
  scope: { app: 'demo' },
  summary: { entities: 0, resources: 0, signals: 0, trails: 1 },
  topoGraph,
  topoGraphHash: hash,
  version: 5,
});
await writeTrailsLock(lock, artifactOptions);

// Later, after changes:
const nextTopoGraph = deriveTopoGraph(graph);
const diff = deriveTopoGraphDiff(topoGraph, nextTopoGraph);

if (diff.hasBreaking) {
  console.error('Breaking changes:', diff.breaking);
}
```

Configured workspaces name apps through `@ontrails/config`. Topography consumes that static identity and reads exactly those app-root locks; its bounded lock census supplies coaching evidence but never discovers additional app identity:

```typescript
import { readTrailsProjectIdentity } from '@ontrails/config/workspace';
import { deriveWorkspaceView } from '@ontrails/topography';

const projectRoot = process.cwd();
const identity = await readTrailsProjectIdentity({
  boundaryDir: projectRoot,
  startDir: projectRoot,
});
const view = await deriveWorkspaceView({ identity });

if (view.evidence.configuredCompleteness === 'partial') {
  console.error(view.evidence.apps);
}
for (const unowned of view.evidence.unownedLocks) {
  console.warn(unowned.path, unowned.coaching);
}
```

`workspaceViewHash` exists only for a complete, correctly bound configured app set. It hashes the schema version, sorted app IDs and project-relative roots, app graph hashes, and collision facts. Selected scope, absolute checkout location, lock paths, freshness, collection skips, and unowned-lock evidence do not affect it. Passing `currentAppGraphHashes` proves `fresh` or `stale` state; without live evidence, saved graphs report freshness as `unknown`.

`deriveTopoGraph()` rejects draft-contaminated topos. Only established state can be serialized into the committed artifacts.

## Authored trail metadata

Authored `trail(..., { meta: ... })` facts survive normal TopoGraph derivation and lock serialization. Object keys are canonicalized recursively using Topography's existing deterministic fact serializer. Metadata remains authored evidence; Topography does not infer semantic differences from implementation bodies or descriptions.

Apps with existing artifacts should run `trails compile` from the owning app root, then `trails validate` and `trails warden`, to include previously authored trail metadata in their saved graph. Use the normal compile path so existing force-audit history is carried forward; do not patch lock JSON by hand. Newly visible authored facts can refine duplicate-contract coaching without changing runtime trail behavior.

Graphs derived with authored trail metadata include a checksum version that covers every own JSON key in that metadata. Existing unmarked artifacts keep their original checksum rules. Use a Topography version that supports the marker to read newly compiled graphs that contain authored trail metadata.

## File outputs

The normal exported artifact is:

- `trails.lock` — committed resolved truth at the root of one lock-owning app.
  It embeds the serialized TopoGraph plus the hash and summary needed for drift
  detection. A configured workspace has one such file per configured app and no
  workspace-root aggregate lock, unless the root itself is a configured app.

`trails compile` writes it from the current topo and needs a permit with the `topo:write` scope. `trails validate` and `@ontrails/warden` use the lockfile helpers here to detect drift.

In v5 root locks, large structures use two-space indentation and short objects and arrays stay on one line. This changes only whitespace. Parsed data, object and array order, graph hashes, force history, and validation semantics remain unchanged. Regenerate committed locks with `trails compile` to preserve deterministic formatting.

Compatibility helpers still read the previous `.trails/trails.lock` plus `.trails/topo.lock` artifact family during the migration window. Current writes use `writeTrailsLock(lock, { dir: appRoot })`. All low-level I/O helpers retain `.trails/` when `dir` is omitted; they do not discover a project or select an app. Use the same explicit directory for reads and writes. For configured workspaces, choose the app by ID from Config's static identity and use its `rootDir`, never the workspace root unless it is itself the selected app. See [lock recovery](../../docs/concepts/topo-store.md#programmatic-lock-recovery) for an executable recipe.

## API

| Export | What it does |
| --- | --- |
| `deriveTopoGraph(topo, options?)` | Deterministic TopoGraph of every established trail, signal, resource, and entity |
| `deriveTrailChallengeScopes(permit)` | Sorted, deduplicated challenge scopes derived from one trail's lock-entry `permit` fact |
| `deriveTopoGraphScopesSupported(graph, options?)` | Derive `scopes_supported` from per-trail `permit` lock facts without storing an aggregate scope list in `trails.lock` |
| `deriveActivationGraph(topo)` | Static activation overview for the trails, signals, and activation sources in a topo |
| `deriveDeclaredTrailActivation(trail)` | Trail-local activation report from one trail's declarations |
| `deriveSignalActivationRelations(topo, signalId)` | Producers and consumers of one signal |
| `deriveTopoGraphHash(topoGraph)` | Stable SHA-256 hash of the TopoGraph |
| `deriveTopoGraphEntryHash(entry)` | Stable hash of one complete entry; normalizes object key order and preserves array order |
| `deriveWorkspaceView(options)` | Config-fed app-partitioned saved graph view with separate observation evidence |
| `deriveTopoGraphDiff(prev, curr)` | Semantic diff with `breaking`, `warning`, and `info` classifications |
| `deriveTopoGraphBreakingChanges(prev, curr)` | Only the changes that are breaking on their own, without the harmless ones to the same entry |
| `deriveSchemaDiffDetailSeverity(detail)` | Severity of one schema detail line from a diff entry, or `undefined` when the line is not a schema detail |
| `serializeTrailsLock(lock)` | Validate a v5 lock and return the canonical JSON string used by compile and resolve |
| `writeTrailsLock(lock, { dir: appRoot })` | Write the selected app's v5 `trails.lock`; omitted options retain `.trails/` |
| `readTrailsLock({ dir: appRoot })` | Read the same selected app's v5 `trails.lock`; omitted options retain `.trails/` |
| `readTopoGraph(options?)` | Read a TopoGraph from v5 `trails.lock` or legacy `topo.lock` in the explicit directory |
| `writeTopoGraph(topoGraph, options?)` | Write legacy `topo.lock` for explicit migration/testing paths |
| `writeLockManifest(manifest, options?)` | Write legacy `trails.lock` as a v4 manifest |
| `readLockManifest(options?)` | Read v4 manifests, deriving v5 locks back to v4 for compatibility |
| `createTopoStore(options?)` | Read-only query interface over the persisted topo state in the Trails state-store `trails.db` |
| `createMockTopoStore(seed?)` | Seeded in-memory mock for tests that need a `ReadOnlyTopoStore` |
| `topoStore` | Read-only `resource()` wrapper around `createTopoStore`, suitable for `resources: [...]` |
| `createTopoSnapshot(topo, options?)` | Persist a new topo snapshot row plus its denormalized derived facts |
| `listTopoSnapshots(options?)` | List historical topo snapshots (filterable by pinned status) |
| `pinTopoSnapshot(id, name, options?)` / `unpinTopoSnapshot(nameOrId, options?)` | Manage human-named pins |

## Wayfinder graph reads

Wayfinder is the name for graph navigation in Trails; `wayfind` is its command and trail-ID prefix. The package boundary is Topography: there is no `@ontrails/wayfinder` compatibility package. Programmatic consumers should import the Wayfinder APIs from `@ontrails/topography`:

```typescript
import {
  loadWayfinderArtifacts,
  wayfindContractTrail,
  wayfindOverviewTrail,
  wayfinderTopo,
} from '@ontrails/topography';
```

The Wayfinder catalog is cold and deterministic. Graph queries read the selected app root's `trails.lock` and topo-store records; adapter queries read `@ontrails/adapter-kit` package and conformance evidence. They do not boot apps, resolve resources, reach the network, or mutate local state.

| Export | What it does |
| --- | --- |
| `wayfinderTopo` | Internal topo containing the reusable `wayfind.*` graph-read trails |
| `wayfindOverviewTrail` / `wayfindSearchTrail` | Summarize and search saved graph facts |
| `wayfindTrailsTrail` / `wayfindEntitiesTrail` / `wayfindResourcesTrail` / `wayfindSignalsTrail` | List typed graph populations with filters (including per-trail `permit` and `challengeScopes` on trail summaries) |
| `wayfindSurfacesTrail` / `wayfindTrailheadsTrail` | Inspect saved surface and trailhead membership facts (with per-surface `scopesSupported` derived from exposed trail entries) |
| `wayfindVersionsTrail` / `wayfindExamplesTrail` | Inspect saved version and example facts without executing trails |
| `wayfindErrorsTrail` / `wayfindAdaptersTrail` / `wayfindOverlayTrail` | Inspect error facts, adapter evidence, and namespaced overlays |
| `wayfindDescribeTrail` / `wayfindContractTrail` | Inspect one saved entity or trail contract (including per-trail `permit` and `challengeScopes`) |
| `wayfindNearbyTrail` / `wayfindImpactTrail` | Traverse typed relation edges around saved graph entities |
| `wayfindDiffTrail` | Compare two explicit saved TopoGraph baselines as a low-level artifact query |
| `loadWayfinderArtifacts` | Load lock, TopoGraph, and topo-store evidence with drift status |
| `createWayfinderGraphEntityPredicate` / `filterWayfinderEntityRefs` | Reuse the typed Wayfinder entity filter kit |

Wayfinder trails are internal by default. Surface hosts expose selected query trails deliberately, usually by exact trail ID for operator tooling. The Trails operator CLI preserves the existing `trails wayfind` grammar and adds Config-owned project/app selection around saved navigation and semantic diff. Topography continues to own artifact loading, app-partitioned workspace derivation, and graph comparison; it does not interpret `--app`. The operator MCP surface preserves the selected direct `wayfind.*` tools through that same project-aware command boundary.

### Operator File Outline

File outline is an operator capability, not a public Topography query trail. Use `trails wayfind file <file> --outline` for a compact map of authored trail and app declarations, surface membership, saved graph matches, and diagnostics. Add `--source` when the inspection also needs import, export, and declaration rows. The operator parses the explicit file through `@ontrails/source` and reconciles trail IDs with saved Topography artifacts. Missing artifacts are diagnostics, not hard failures, so outline remains useful in a fresh checkout or during repair work.

### Backend Support Subpath

Direct shared database helper APIs are public, but they are backend-support APIs rather than root graph contracts. Import them from `@ontrails/topography/backend-support`:

```typescript
import {
  countPinnedSnapshots,
  countPrunableSnapshots,
  countTopoSnapshots,
  createStoredTopoSnapshot,
  getStoredTopoExport,
  pruneUnpinnedSnapshots,
} from '@ontrails/topography/backend-support';
```

This subpath owns lower-level snapshot counters, pruning helpers, and direct DB-handle variants for callers that already hold an open `trails.db` handle.

## Breaking change detection

The diff classifies every change by severity. The common cases:

| Change | Severity |
| --- | --- |
| Trail removed | breaking |
| Required input field added | breaking |
| Input or output field removed | breaking |
| Optional input field became required | breaking |
| Input or output field changed to an unrelated type | breaking |
| Input schema narrowed, at any depth | breaking |
| Output schema widened, at any depth | breaking |
| Signal payload or entity schema narrowed or widened | breaking |
| Field changed to or from a type the saved schema cannot describe | breaking |
| Field added under a built-in object member name | breaking |
| Declared schema removed | breaking |
| Schema change the diff cannot classify | breaking |
| Public trail made internal | breaking |
| Surface removed | breaking |
| Permit scope added | breaking |
| CLI path changed | breaking |
| Resource removed | breaking |
| Safety property changed | warning |
| Trail deprecated | warning |
| Compositions changed | warning |
| Declared resources changed | warning |
| Layer attached or detached, without input | warning |
| Schema default changed | warning |
| Trail added | info |
| Resource added | info |
| Optional input field added | info |
| Output field added | info |
| Input schema widened, at any depth | info |
| Output schema narrowed, at any depth | info |
| Internal trail made public | info |

Schemas are compared recursively through object fields, array items, and union members. An input accepts less when a type, enum value, or union member is removed, or an optional field becomes required; an output may carry more when the reverse happens. Two ways of writing the same values are equal: `boolean` matches `true | false`, and a union member that another member already accepts adds nothing. A default on such a member is still compared. An output field with a default counts as always present, because validation fills it in. Entity schemas and signal payloads are written by one side and read by another, so a change in either direction is breaking. A layer's input schema is compared as trail input. A keyword the diff does not model is reported as breaking so that no change to the saved schema passes without an entry.

A saved schema does not hold string lengths, numeric bounds, patterns, or whether an object is strict, so a change to one of those is not reported.

A saved schema states no type for a value it cannot describe, such as a date, a record, a tuple, or a transformed value. The diff does not treat such a field as one that accepts anything: a change between it and a typed field is breaking in both directions. A change from one such type to another, including a change to a record's value type, leaves the saved graph unchanged and is not reported.

Every object inherits members such as `constructor` and `toString`, and validation reads a field by name. An object without the field therefore stops validating once a field with one of those names is declared, so adding one is breaking even when it is optional.

Entries are matched by kind and id, so a trail removed in the same compile that adds another kind of entry under its id is still reported as removed.

`deriveSchemaDiffDetailSeverity(detail)` reads the severity of one schema detail line back from its wording, for callers that filter the details of an entry.

Because CLI paths are now full hierarchical command paths, command-tree changes are reflected directly in the semantic diff.

## Drift detection with warden

```typescript
import {
  deriveTopoGraph,
  deriveTopoGraphHash,
  readTrailsLock,
} from '@ontrails/topography';

const current = deriveTopoGraphHash(deriveTopoGraph(graph));
const committed = await readTrailsLock({ dir: process.cwd() }); // Owning app root.

if (committed?.topoGraphHash !== current) {
  // lock file is stale -- topo has changed
}
```

The `@ontrails/warden` package wraps this into `checkDrift()` with CI-friendly reporting.

## Installation

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact -d @ontrails/topography@0.9.0
```
