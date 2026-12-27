# Topo Store Reference

Schema definitions, query patterns, and programmatic API for the topo store. For the user-facing operations guide, see [Topo Store](../concepts/topo-store.md).

## SQLite Schema

The SQL for each table is generated from the store Trails builds. The store also has indexes, which this page leaves out.

### `topo_snapshots`

Every topo snapshot. Pinned snapshots have a non-null `pinned_as` name.

<!-- topo-schema:topo_snapshots:start -->
<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

```sql
CREATE TABLE topo_snapshots (
  id TEXT PRIMARY KEY,
  git_sha TEXT,
  git_dirty INTEGER NOT NULL DEFAULT 0,
  trail_count INTEGER NOT NULL DEFAULT 0,
  signal_count INTEGER NOT NULL DEFAULT 0,
  resource_count INTEGER NOT NULL DEFAULT 0,
  pinned_as TEXT,
  app_name TEXT,
  source_fingerprint TEXT,
  created_at TEXT NOT NULL
);
```
<!-- topo-schema:topo_snapshots:end -->

### `topo_trails`

Trail definitions for each snapshot.

<!-- topo-schema:topo_trails:start -->
<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

```sql
CREATE TABLE topo_trails (
  id TEXT NOT NULL,
  intent TEXT,
  idempotent INTEGER NOT NULL DEFAULT 0,
  has_output INTEGER NOT NULL DEFAULT 0,
  has_examples INTEGER NOT NULL DEFAULT 0,
  example_count INTEGER NOT NULL DEFAULT 0,
  description TEXT,
  pattern TEXT,
  meta TEXT,
  snapshot_id TEXT NOT NULL,
  PRIMARY KEY (id, snapshot_id),
  FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
);
```
<!-- topo-schema:topo_trails:end -->

### `topo_composings`

Trail composition graph.

<!-- topo-schema:topo_composings:start -->
<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

```sql
CREATE TABLE topo_composings (
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  PRIMARY KEY (source_id, target_id, snapshot_id),
  FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
);
```
<!-- topo-schema:topo_composings:end -->

### `topo_resources`

Resource definitions. Renamed from `topo_provisions` per ADR-0023.

<!-- topo-schema:topo_resources:start -->
<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

```sql
CREATE TABLE topo_resources (
  id TEXT NOT NULL,
  has_mock INTEGER NOT NULL DEFAULT 0,
  has_health INTEGER NOT NULL DEFAULT 0,
  snapshot_id TEXT NOT NULL,
  PRIMARY KEY (id, snapshot_id),
  FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
);
```
<!-- topo-schema:topo_resources:end -->

### `topo_trail_resources`

Which resources each trail declares. Renamed from `topo_trail_provisions` per ADR-0023.

<!-- topo-schema:topo_trail_resources:start -->
<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

```sql
CREATE TABLE topo_trail_resources (
  trail_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  PRIMARY KEY (trail_id, resource_id, snapshot_id),
  FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
);
```
<!-- topo-schema:topo_trail_resources:end -->

### `topo_signals`

Signal definitions.

<!-- topo-schema:topo_signals:start -->
<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

```sql
CREATE TABLE topo_signals (
  id TEXT NOT NULL,
  description TEXT,
  snapshot_id TEXT NOT NULL,
  PRIMARY KEY (id, snapshot_id),
  FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
);
```
<!-- topo-schema:topo_signals:end -->

### `topo_trail_signals`

Legacy producer hints from `signal.from`. Prefer `topo_trail_fires` for authored trail `fires` declarations.

<!-- topo-schema:topo_trail_signals:start -->
<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

```sql
CREATE TABLE topo_trail_signals (
  trail_id TEXT NOT NULL,
  signal_id TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  PRIMARY KEY (trail_id, signal_id, snapshot_id),
  FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
);
```
<!-- topo-schema:topo_trail_signals:end -->

### `topo_trail_fires`

Signals each trail declares in `fires`.

<!-- topo-schema:topo_trail_fires:start -->
<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

```sql
CREATE TABLE topo_trail_fires (
  trail_id TEXT NOT NULL,
  signal_id TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  PRIMARY KEY (trail_id, signal_id, snapshot_id),
  FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
);
```
<!-- topo-schema:topo_trail_fires:end -->

### `topo_trail_on`

Signals each trail declares in `on`.

<!-- topo-schema:topo_trail_on:start -->
<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

```sql
CREATE TABLE topo_trail_on (
  trail_id TEXT NOT NULL,
  signal_id TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  PRIMARY KEY (trail_id, signal_id, snapshot_id),
  FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
);
```
<!-- topo-schema:topo_trail_on:end -->

### `topo_activation_sources`

Activation sources declared by the trails in each snapshot. `source` holds the serialized source.

<!-- topo-schema:topo_activation_sources:start -->
<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

```sql
CREATE TABLE topo_activation_sources (
  source_key TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  source TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  PRIMARY KEY (source_key, snapshot_id),
  FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
);
```
<!-- topo-schema:topo_activation_sources:end -->

### `topo_activation_edges`

Which trails each activation source starts. `edge` holds the serialized edge.

<!-- topo-schema:topo_activation_edges:start -->
<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

```sql
CREATE TABLE topo_activation_edges (
  source_key TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  trail_id TEXT NOT NULL,
  has_where INTEGER NOT NULL DEFAULT 0,
  edge TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  PRIMARY KEY (source_key, trail_id, snapshot_id),
  FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
);
```
<!-- topo-schema:topo_activation_edges:end -->

### `topo_examples`

Trail examples with input, expected output, and authored error cases. The `error` column stores the example's declared error class name; it is not an exhaustive per-trail error contract.

<!-- topo-schema:topo_examples:start -->
<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

```sql
CREATE TABLE topo_examples (
  id TEXT PRIMARY KEY,
  trail_id TEXT NOT NULL,
  ordinal INTEGER NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  input TEXT NOT NULL,
  expected TEXT,
  expected_match TEXT,
  error TEXT,
  signals TEXT,
  snapshot_id TEXT NOT NULL,
  FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
);
```
<!-- topo-schema:topo_examples:end -->

### `topo_surfaces`

Which surfaces expose which trails.

This table is an operational query derived view, not the canonical complete surface graph. In the current v1 posture it records CLI-derived rows only: `surface = 'cli'`, the CLI command name in `derived_name`, and `method = NULL`. Schema-rich contract detail lives in the saved `TopoGraph` (`topo_exports.topo_graph`) and the typed `store.topoGraph` / `store.entries` accessors. The TopoGraph's durable surface-related facts are the authored `surfaces` list and CLI path metadata. Complete shipped-surface derived view inventory is derived at survey/report time from the loaded topo; use `trails survey surfaces` or trail detail `derivedSurfaces` for the CLI, MCP, and HTTP derived view matrix. The RPC surface, hosted on WebSocket, remains excluded until its method table renders into the lock.

<!-- topo-schema:topo_surfaces:start -->
<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

```sql
CREATE TABLE topo_surfaces (
  trail_id TEXT NOT NULL,
  surface TEXT NOT NULL,
  derived_name TEXT NOT NULL,
  method TEXT,
  snapshot_id TEXT NOT NULL,
  PRIMARY KEY (trail_id, surface, snapshot_id),
  FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
);
```
<!-- topo-schema:topo_surfaces:end -->

### `topo_exports`

Serialized TopoGraphs and lock manifests. In v1, `topo_graph` is the richer inspectable graph artifact. `lock_manifest` carries the committed manifest payload used for drift/hash verification.

<!-- topo-schema:topo_exports:start -->
<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

```sql
CREATE TABLE topo_exports (
  snapshot_id TEXT PRIMARY KEY,
  topo_graph TEXT NOT NULL,
  topo_graph_hash TEXT NOT NULL,
  lock_manifest TEXT NOT NULL,
  FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
);
```
<!-- topo-schema:topo_exports:end -->

### `topo_schemas`

JSON Schemas derived for each snapshot's trails and signals, with a hash of the Zod definition.

<!-- topo-schema:topo_schemas:start -->
<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

```sql
CREATE TABLE topo_schemas (
  owner_id TEXT NOT NULL,
  owner_kind TEXT NOT NULL,
  schema_kind TEXT NOT NULL,
  zod_hash TEXT NOT NULL,
  json_schema TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  PRIMARY KEY (owner_id, owner_kind, schema_kind, snapshot_id),
  FOREIGN KEY (snapshot_id) REFERENCES topo_snapshots(id) ON DELETE CASCADE
);
```
<!-- topo-schema:topo_schemas:end -->

## Query Patterns

### Find all trails by intent

```sql
SELECT id, intent, description FROM topo_trails
WHERE snapshot_id = ? AND intent = ?
ORDER BY id ASC
```

### Find trails using a specific resource

```sql
SELECT DISTINCT t.id, t.intent
FROM topo_trails t
JOIN topo_trail_resources tp ON t.id = tp.trail_id AND t.snapshot_id = tp.snapshot_id
WHERE t.snapshot_id = ? AND tp.resource_id = ?
```

### Find incoming callers

```sql
SELECT source_id FROM topo_composings
WHERE snapshot_id = ? AND target_id = ?
```

### Trails without output schemas

```sql
SELECT id, intent FROM topo_trails
WHERE snapshot_id = ? AND has_output = 0
```

### Compare two snapshots (trails added)

```sql
SELECT id FROM topo_trails WHERE snapshot_id = ?
EXCEPT
SELECT id FROM topo_trails WHERE snapshot_id = ?
```

### Composition closure (recursive)

```sql
WITH RECURSIVE closure(id) AS (
  VALUES(?)
  UNION
  SELECT c.target_id FROM topo_composings c
  JOIN closure cl ON c.source_id = cl.id
  WHERE c.snapshot_id = ?
)
SELECT id FROM closure
```

## Programmatic API

### `createTopoStore(options?)`

Create a read-only interface.

```typescript
import { createTopoStore } from '@ontrails/topography';

const store = createTopoStore({ rootDir: '/path/to/workspace' });
store.trails.list({ intent: 'write' });
store.trails.get('auth.login');
store.resources.get('db.main');
store.entries.get('auth.login', { kind: 'trail' });
store.entries.list({ kind: 'entity' });
store.topoGraph.get();
store.snapshots.list({ pinned: true });
store.snapshots.latest();
```

### `createMockTopoStore(seed?)`

Create a mock for testing.

<!-- ropes-disable-next-line code-block-parse -->

```typescript
import { createMockTopoStore } from '@ontrails/topography';

const mock = createMockTopoStore({
  snapshots: [{ id: 'snap-1', ... }],
  trails: [{ id: 'auth.login', intent: 'write', hasOutput: true, snapshotId: 'snap-1', ... }],
  resources: [{ id: 'db.main', hasMock: true, snapshotId: 'snap-1', ... }],
});
```

Seed at least one snapshot and point each record's `snapshotId` at it. Without a snapshot, every accessor returns nothing. `mock.query()` is unsupported and throws `NotFoundError`.

### `topoStore` resource

Read-only resource for accessing the topo store in trails.

```typescript
import { Result, trail } from '@ontrails/core';
import { topoStore } from '@ontrails/topography';
import { z } from 'zod';

trail('warden.check', {
  input: z.object({}),
  intent: 'read',
  resources: [topoStore],
  implementation: async (_input, ctx) => {
    const store = topoStore.from(ctx);
    // Also: store.resources, store.entries, store.topoGraph, store.query()
    return Result.ok(store.trails.list());
  },
});
```

### `TopoStoreRef`

Reference type for querying by snapshot or pin:

```typescript
interface TopoStoreRef {
  readonly pin?: string;
  readonly snapshotId?: string;
}
```

- `{ pin: 'v1.0' }` — look up snapshot by pin name
- `{ snapshotId: 'uuid' }` — use exact snapshot ID
- `{}` — use the latest snapshot

## Record Types

### `TopoStoreTrailRecord`

```typescript
{
  id: string;
  kind: 'trail';
  intent: 'read' | 'write' | 'destroy';
  safety: '-' | 'read' | 'write' | 'destroy';
  idempotent: boolean;
  hasOutput: boolean;
  hasExamples: boolean;
  exampleCount: number;
  description: string | null;
  pattern: string | null;
  meta: Readonly<Record<string, unknown>> | null;
  snapshotId: string;
}
```

### `TopoStoreTrailDetailRecord`

Extends trail record with `composes`, `detours`, `resources`, and `examples` arrays. It also carries resolved `TopoGraph` contract facts for blind agents: `input`, `output`, `cli`, `surfaces`, `derivedSurfaces`, `entities`, `entityDetails`, `activationContext`, `activationEdges`, `activationSources`, `fieldOverrides`, `layers`, and `governance`. `derivedSurfaces` are the operational rows from `topo_surfaces`; `surfaces` and the schema-rich contract fields come from the saved `TopoGraph`. `activationSources` lists each source once with its `id`, `key` and `kind` at the top level, the same shape as `trails survey`; the `where` and `meta` a trail adds to a source are on `activationEdges`. Per-trail `permit` challenge-scope facts are read from `TopoStoreTopoGraphEntryRecord` (`store.entries.get(id, { kind: 'trail' })`) or Wayfinder (`wayfind.contract`, `wayfind.describe`, `wayfind.trails`). For the complete shipped CLI/MCP/HTTP surface inventory, use the app-level survey derived view instead of treating the operational rows as canonical.

Detailed examples preserve `expected`, `expectedMatch`, and structured signal assertions when they are JSON-serializable. Detours preserve authored recovery declarations, including the matched error class name and effective attempt count. Neither examples nor detours are exhaustive per-trail error inference; see [ADR-0045](../adr/0045-v1-resolved-graph-error-scope.md).

### `TopoStoreTopoGraphRecord`

Typed view over the saved `TopoGraph` content artifact for a snapshot. It is parsed from the snapshot's `topo_exports.topo_graph` column. Its content matches the TopoGraph that `trails.lock` embeds (see [ADR-0054](../adr/0054-project-substrate-names-its-truth.md)):

```typescript
{
  snapshot: TopoSnapshot;
  topoGraph: TopoGraph;
}
```

Use `store.topoGraph.get(ref?)` when a caller needs the canonical graph content without parsing `topoGraphJson` itself.

### `TopoStoreTopoGraphEntryRecord`

Extends a `TopoGraphEntry` with the owning `snapshotId`. Use `store.entries.list({ kind })` or `store.entries.get(id, { kind })` to inspect typed saved graph entries, including per-trail `permit` challenge-scope facts, surfaces, schemas, examples, activation metadata, layer attachments, field overrides, governance metadata, and entity references.

### `TopoStoreEntityRecord`

Entity-specific entry record returned by `store.entries.get(id, { kind: 'entity' })` and `store.entries.list({ kind: 'entity' })`. It is a `TopoStoreTopoGraphEntryRecord` whose `kind` is `'entity'`.

### `TopoStoreResourceRecord`

<!-- ropes-disable-next-line code-block-parse -->

```typescript
{
  id: string;
  kind: 'resource';
  lifetime: 'singleton';
  health: 'available' | 'none';
  description: string | null;
  hasMock: boolean;
  hasHealth: boolean;
  snapshotId: string;
  usedBy: readonly string[];
}
```
