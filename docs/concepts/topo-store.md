# Topo Store

The topo store is Trails' queryable database of your application's topology — every trail, signal, resource, and their relationships. Its default `trails.db` lives in the per-user Trails state store (`$TRAILS_STATE_HOME`, `$XDG_STATE_HOME`, then `~/.local/state`) and is created automatically when you run topo commands.

For the full SQLite schema and programmatic query API, see the [Topo Store Reference](../reference/topo-store-reference.md). If you are migrating from the old surface-map or root database layout, see the [TopoGraph Artifact Family Migration](../migration/topograph-artifact-family.md).

## Project files and local state

Current v1 builds write one committed resolved-truth file per lock-owning app:

```text
<app-root>/trails.lock      # Trails lock v5 envelope (git-tracked)
<project-root>/.trails/     # committed Trails control directory
```

- **`trails.lock`** — Committed lock v5 envelope at a standalone or configured app root. It embeds the serialized TopoGraph plus the hash, summary, and scope facts needed for drift checks and graph reads. A configured workspace names its lock-owning apps through static `workspace.apps`; it never owns an aggregate workspace-root lock. A root `trails.lock` is app-owned only when `root: '.'` explicitly assigns that root to one app.
- **`.trails/`** — Committed Trails control directory. Project-local Warden rules and scaffold/control metadata live here; cache, generated lock fragments, and SQLite state do not.
- **`trails.db`** — SQLite database containing topo snapshots, pins, and derived JSON schemas. It is local state under the per-user Trails state store, not a repo file.

Local per-developer overrides live at the project root as `trails.config.local.*`, not under `.trails/`.

## What trails.db contains

### Saves

Every topo write creates a **save** — a snapshot of your topology at that moment. Each save records a unique ID, git SHA, dirty state, trail/signal/resource counts, and timestamp. Unpinned saves accumulate until you run `trails dev clean`, which keeps the newest 50 by default.

### Pins

A **pin** is a durable, human-friendly name you assign to a save you care about. Pins persist until you explicitly unpin them. They are your landmarks in topo history.

### Metadata

For each save, the database stores trail IDs, intents, descriptions, examples, compositions, signals, resources, and their relationships. It also stores the JSON Schema derived for each trail and signal, with a hash of its Zod definition.

### Error scope

For v1, the topo store and TopoGraph record authored error-related contract facts:

- `examples` may include named error examples from `trail.examples`.
- `detours` include the declared recovery error class name and effective capped attempt count.

These fields are not exhaustive per-trail error contracts. Error categories, retryability, and surface codes stay owned by the core error taxonomy registry, while public body redaction stays owned by the shared error derived view policy. See [ADR-0045](../adr/0045-v1-resolved-graph-error-scope.md).

### Permit and challenge-scope facts

Each protected or public trail entry in `trails.lock` carries its own canonical `permit` fact (`"public"` or `{ "scopes": [...] }`, with scopes deduplicated and sorted):

- Challenge scopes live on each trail's own entry rather than in a shared lock table, so parallel PRs adding unrelated protected trails touch different entries and merge cleanly.
- `scopes_supported` is derived at read or metadata-rendering time from exposed trail entries and is never stored in `trails.lock`, avoiding an aggregate conflict line.
- No separate auth overlay is created for challenge scopes; `permits.roles` remains the only auth overlay namespace (see [ADR-0056](../adr/0056-permits-as-oauth-resource-server.md)).
- `trails diff` (and `wayfind.diff`) diffs per-trail `permit` changes, classifying added or newly required scopes as breaking and loosened requirements as warnings.
- Wayfinder reads these lock facts offline: `trails wayfind <id> --contract` and `trails wayfind <id> --describe` report a trail's `permit` and derived `challengeScopes`, `trails wayfind --trails` lists each trail's `permit` and `challengeScopes`, and `trails wayfind --surfaces` derives per-surface `scopesSupported` from the trail entries recorded for that surface in `trails.lock` (host-level standalone route exposure configured outside the lock is still reflected when runtime metadata renders via `@ontrails/permits`).

## Commands

Artifact lifecycle commands are top-level `trails` commands: `trails compile`, `trails validate`, and `trails diff`. The `trails topo` namespace is reserved for topo-store history and pin management.

Retired shapes such as `trails topo compile`, `trails topo verify`, and `trails topo check` are not aliases. Use the top-level commands instead:

- `trails compile` writes one selected app's `trails.lock`. A configured workspace-root invocation requires `--app <id>` and never creates an aggregate root lock.
- `trails validate` checks one selected app, or proves the complete configured app set when run at a workspace root without `--app`.
- `trails diff` compares the current topo against a saved TopoGraph target.

Commands that write need a permit with the right scope, and stop with exit code 4 without one. `trails compile`, `trails topo pin`, and `trails topo unpin` need `topo:write`; `trails revise` and `trails deprecate` need `version:write`. `--dry-run` needs the same permit. The examples on this page leave the flag out for brevity:

```bash
trails compile --permit '{"actors":[],"id":"local-dev","scopes":["topo:write"]}'
```

Programmatic consumers use `@ontrails/topography` APIs directly; the package does not ship a separate CLI binary.

### `trails topo pin`

Create a named pin for the current topo state. The pin records the same graph, overlays included, and the same source fingerprint as `trails compile`, without the force history that the lock keeps.

```bash
trails topo pin --name before-auth-refactor
trails topo pin --name v1.2.0-baseline
```

Use before major refactors, deployments, or release boundaries.

### `trails topo unpin`

Remove a pin. Pass `--yes` to confirm, or `--dry-run` to preview. The command stops when given neither. The underlying save becomes eligible for pruning.

```bash
trails topo unpin --name experimental-feature --yes
```

### `trails survey <id>`

Display every trail, resource, or signal matching an ID. Use the typed survey accessors when you want exactly one kind.

```bash
trails survey auth.login
trails survey trail auth.login
trails survey resource db.main
trails survey signal user.created
```

Use `trails survey surfaces` when a blind agent or parity check needs the complete shipped-surface derived view inventory. The report lists every public trail eligible for CLI, MCP, and HTTP, including CLI command paths, MCP tool names, HTTP method/path pairs, and whether each derived view came from explicit authored surface metadata or default derivation. The RPC surface, hosted on WebSocket, is intentionally reported as excluded until its method table renders into the lock.

### `trails topo history`

List saved topo states (pinned and recent autosaves).

```bash
trails topo history --limit 20
```

### `trails compile`

Compile the selected app topo to that app root's `trails.lock`.

```bash
# Standalone app or CWD inside a configured app root
trails compile

# Configured workspace root
trails compile --app api
```

Add `--dry-run` to run the same checks and get the new hash without changing `trails.lock` or the topo store.

`--root-dir` fixes the discovery boundary, `--app` selects a configured app, and CWD selects an app when it is inside exactly one configured app root. A standalone Trails project nested in that app, such as one scaffolded into `examples/`, is selected instead when CWD is inside it: it needs its own `package.json` that depends on `@ontrails/core`, with `src/app.ts` or `trails.lock` beside it. Pass `--app` to reach the surrounding app from there. `--module` only refines the selected app's entry module; it cannot select an app, change its lock root, or bypass the configured topo-name binding. Compile at a configured workspace root without `--app` fails with the configured app IDs and writes nothing.

#### Recover unreadable or conflicted locks

For an ordinary merge or rebase conflict, start with [`trails resolve`](../guides/troubleshooting.md#git-conflict-markers-in-trailslock), which rebuilds the lock from both sides. The rest of this section covers locks it cannot recover.

An existing `trails.lock` is compilation input, including force audit history that source cannot reconstruct. Compile refuses Git conflict markers, malformed JSON, and unsupported lock schemas before replacing artifacts or persisting a snapshot. `--force` does not bypass this integrity check. A first compile still works when no lock exists.

Preserve the conflicting versions, finish the source merge, and restore a verified lock from Git before compiling again. For example, use `git restore --source=HEAD -- trails.lock` only after verifying that `HEAD` contains the audit history you need to retain; select the appropriate revision and app-relative path otherwise. Do not delete or hand-merge an audit-bearing lock to make compilation pass. Recovery that combines different histories requires preserving both sides rather than choosing one blindly.

For an older schema, follow the documented migration for that schema while retaining the original artifact. Compile does not repair a corrupt file or perform an unsupported schema migration. The same preservation rule applies to committed legacy `topo.lock` artifacts.

### Programmatic lock recovery

Low-level Topography I/O retains `.trails/` when `dir` is omitted. It does not select a project or app. Pass the selected app root explicitly to both the write and read; writing a legacy path cannot repair a conflicted root lock.

The following script writes an already verified v5 candidate, including its complete force and provenance history. It does not combine histories or reconstruct missing audit records. Preserve the original files and verify the candidate before running it. Save the example as `recover-lock.ts` in a project with Trails installed:

```typescript
import { deepStrictEqual } from 'node:assert';
import { resolve } from 'node:path';
import { readTrailsProjectIdentity } from '@ontrails/config/workspace';
import {
  deriveTopoGraphHash,
  readTrailsLock,
  trailsLockSchema,
  writeTrailsLock,
} from '@ontrails/topography';

const projectRoot = resolve(process.argv[2] ?? '.');
const candidatePath = process.argv[3];
const appId = process.argv[4];
const configPath = process.argv[5];
if (!candidatePath) {
  throw new Error(
    'Usage: recover-lock.ts <project-root> <candidate> [app-id] [config-path]'
  );
}
const identity = await readTrailsProjectIdentity({
  boundaryDir: projectRoot,
  startDir: projectRoot,
  ...(configPath === undefined ? {} : { configPath }),
});
const selectedApp = identity.apps.find((app) => app.id === appId);
const appRoot = identity.workspace ? selectedApp?.rootDir : identity.rootDir;
if (!appRoot) {
  throw new Error('Select a configured app ID before writing its lock.');
}
const recovered = trailsLockSchema.parse(await Bun.file(candidatePath).json());
if (selectedApp && recovered.scope.app !== selectedApp.id) {
  throw new Error('The verified candidate belongs to a different app.');
}
const candidate = {
  ...recovered,
  topoGraphHash: deriveTopoGraphHash(recovered.topoGraph),
};
const artifactOptions = { dir: appRoot };
await writeTrailsLock(candidate, artifactOptions);
const saved = await readTrailsLock(artifactOptions);
deepStrictEqual(saved, candidate);
```

For a standalone app, run `bun recover-lock.ts /path/to/app /safe/verified-candidate.json`, then run `trails compile` and `trails validate` from that app root. For a configured workspace, pass the explicit app ID, for example `bun recover-lock.ts /path/to/workspace /safe/verified-candidate.json api`, then run `trails compile --app api` and `trails validate --app api` from the same workspace. These CLI steps require conventionally discoverable project config. A custom config path is the optional final script argument and is resolved from the explicit project root; Config's programmatic identity reader can select its app directory for the read/write. Current `compile` and `validate` contracts do not expose that explicit custom-config selection, so this programmatic case does not qualify their custom workspace binding or other settings. That CLI limitation is separate work. Config's static app identity owns the selected `rootDir`; the workspace root and sibling app locks are not recovery targets.

The recomputed hash proves the candidate's internal graph consistency, not that missing history was recovered. Read-back equality checks that the same selected artifact retained the supplied candidate, including its audit facts. Normal compile and validate still prove source and app binding.

### `trails diff`

Compare the current topo against a saved TopoGraph target. The default target is the selected app root's committed `trails.lock`; explicit targets may be a workspace-relative directory that holds `trails.lock` or a legacy `topo.lock`, a `topo.lock` or `.json` TopoGraph file, a pin, or a snapshot ID.

Schemas are compared at every depth. Removing a field is breaking, and so is making a public trail internal. For the fields that stay, a change is breaking when an input accepts less than before, such as a new required field, or when an output field can hold a value it could not hold before, such as a new enum value. The reverse changes are informational, and so is a new output field. A signal payload or entity schema is breaking in either direction, and so is a change between a typed field and one whose type the saved schema cannot describe, such as a date or a record. Both sides of the comparison include the app's overlays, so a diff taken right after `trails compile` or against a fresh pin is empty. After `trails compile --force`, a diff against the lock lists the recorded force events, because they live in the lock and not in the app. A saved schema keeps types, fields, enum values, and defaults, but not lengths, numeric bounds, patterns, or whether an object is strict, so a change to one of those is not reported.

Overlay changes are listed too, one entry for each namespace with the kind `overlay`. The entry names each fact that was added, removed or changed, with its old and new value; a value longer than 120 characters is shown by its hash. An added overlay is informational. A removed or changed one is a warning: only the overlay's owner knows what its facts mean, so the diff does not guess that a caller breaks. CLI aliases and MCP groups live in the `surfaces` overlay, so a removed alias shows here as a warning.

```bash
trails diff
trails diff user.create@1..2 --against pre-refactor
trails diff --breaks
trails diff --forces
```

### `trails revise`

Scaffold trail version lifecycle entries from source. The default shape creates a revision entry for the current version and bumps the trail to the next version. Use `--as fork` when the historical version needs its own preserved implementation, and pass `--dry-run` to preview the planned file write without modifying source files.

```bash
trails revise billing.quote
trails revise billing.quote --dry-run
trails revise billing.quote --as fork
trails revise billing.quote@1 --as fork --dry-run
```

### `trails deprecate`

Mark a historical version entry deprecated, or archived when the historical version should remain inspectable but leave default runtime negotiation.

```bash
trails deprecate billing.quote@1 --successor 2 --note "Use v2."
trails deprecate billing.quote@1 --archive --reason "Superseded before GA."
```

### `trails doctor`

Summarize version lifecycle state for the loaded app, including deprecated and archived historical entries plus forced topo break audit events.

```bash
trails doctor
```

### `trails validate`

Check that committed app locks match current source. From an app root or with `--app`, validation is scoped to one app and does not require unrelated apps to be available. From a configured workspace root without `--app`, validation loads every configured app and fails closed unless every binding, lock, live graph, and freshness verdict is complete.

```bash
# One app
trails validate --app api || exit 1

# Complete configured workspace
trails validate || exit 1
```

Machine-readable compile and validate results distinguish `standalone-app`, `configured-app`, and `workspace` extents and include the selected project root, selection provenance, configured app IDs, module source, artifact path, and completeness evidence. Workspace validation additionally returns the per-app evidence and canonical workspace-view hash.

## Workflows

### Pre-deployment

1. Make topology changes
2. Compile each changed app: `trails compile` for a standalone app or from inside a configured app root, or `trails compile --app <id>` at a configured workspace root
3. Commit each app-root `trails.lock`
4. In CI, validate the configured workspace: `trails validate`

### Pin before refactoring

```bash
trails topo pin --name pre-refactor
# ... make changes ...
trails compile
trails diff --against pre-refactor
```

### Querying from trails

Use the `topoStore` resource for programmatic access:

```typescript
import { Result, trail } from '@ontrails/core';
import { topoStore } from '@ontrails/topography';
import { z } from 'zod';

trail('warden.check-outputs', {
  input: z.object({}),
  resources: [topoStore],
  intent: 'read',
  implementation: async (_input, ctx) => {
    const store = topoStore.from(ctx);
    const writeTrails = store.trails.list({ intent: 'write' });
    const missing = writeTrails.filter((t) => !t.hasOutput);
    return Result.ok({ pass: missing.length === 0, missing });
  },
});
```

The resource is read-only by design — available in dev and CI, not production.
