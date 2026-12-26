# Resources

Trails implementations are pure functions -- input in, `Result` out. But real implementations need databases, API clients, caches, and queues. Without a dependency mechanism, every trail constructs its own connections inline. Tests can't swap them, the framework can't manage lifecycle, and governance can't see what a trail actually needs. Resources fill that gap. They make dependencies declarative, injectable, and governable.

## Defining a Resource

Run this from the Trails app root, not the enclosing workspace root, to create an editable in-memory resource:

```bash
trails add resource db.main --description 'In-memory values' --permit '{"id":"local-scaffold","scopes":["project:write"]}'
```

This writes `src/resources/db-main.ts` and `__tests__/db-main.test.ts`, exporting `db_mainResource`. Scaffold IDs use lowercase dotted segments with an optional `_draft.` prefix; that file/export naming subset does not restrict Core's broader resource ID grammar. Existing targets and paths blocked by a file are rejected. Links to directories inside the app are followed; broken links and links that leave the app are refused. The files are written together or not at all, and `--dry-run` reports them without writing.

The scaffold rejects IDs such as `_draft.d`, `_draft.test`, and `_draft.spec` because Warden would treat their generated source as a declaration or test file.

Import the definition into your intended topo and declare it in consuming trails' `resources` arrays. Scaffolding does not edit the topo. The starter's `config.initialValues` seeds a `Map<string, string>`, health reports its size, disposal clears it, and each mock returns an independent empty map. Normal execution requires the resource's config slice (for example, `{ initialValues: {} }`); defaulting the field does not default a missing outer config object. `testAll(app)` uses the mock without resource configuration.

Use `resource()` to create a typed resource definition:

```typescript
import { resource, Result } from '@ontrails/core';

const db = resource('db.main', {
  create: (resourceCtx) =>
    Result.ok(openDatabase(resourceCtx.env?.DATABASE_URL)),
  dispose: (conn) => conn.close(),
  health: (conn) => conn.ping(),
  mock: () => createInMemoryDb(),
  description: 'Primary database connection',
});
```

The type of the resource instance is inferred from the `create` factory return. No manual generic needed.

| Field | Purpose |
| --- | --- |
| `create` | Factory returning `Result<T, Error>`. Receives a `ResourceContext` with `env`, `cwd`, `workspaceRoot`, validated `config`, and resolved `resources` -- not the full `TrailContext`. |
| `dispose` | Optional cleanup on shutdown. Database pools close, API clients disconnect. |
| `health` | Optional readiness probe. Feeds into topo and survey reporting plus operational checks. |
| `mock` | Optional test factory. When present, `testExamples(graph)` uses it automatically. |
| `description` | Human-readable label for topo or survey output and agent introspection. |
| `access` | `'readonly'` or `'readwrite'`. A readonly resource needs no `dryRun`. Omit it and the resource counts as one that can write. |
| `dryRun` | Optional. Receives the live instance and returns the one a dry run uses. See [Dry Run](#dry-run). |

The `create` factory receives `ResourceContext` -- a narrow subset of `TrailContext` -- because resources are singletons resolved once per process. Request-scoped fields like `requestId` would be stale after the first resolution.

## Resource Config Schemas

Resources can declare a `config` field with a Zod schema. When present, the framework validates the resource's config slice during resolution and passes the typed result to the `create` factory through `ResourceContext.config`:

```typescript
import { resource, Result } from '@ontrails/core';
import { z } from 'zod';

const db = resource('db.main', {
  config: z.object({ poolSize: z.number(), url: z.string().url() }),
  create: (resourceCtx) =>
    Result.ok(openPool(resourceCtx.config.url, resourceCtx.config.poolSize)),
  dispose: (pool) => pool.end(),
  mock: () => createInMemoryDb(),
});
```

Pass the config values as `configValues`, keyed by resource ID, in the options for `surface()` or `run()`. `@ontrails/config` provides `collectResourceConfigs(resources)` to gather the config schemas from a list of resources, and `defineConfig()`, whose `resolve()` applies profiles, environment variables, and local overrides. The framework does not pass resolved app config to resources for you. Resources without a `config` schema receive `unknown` and ignore `ResourceContext.config`.

## Declaring Resources on a Trail

Add resources to the trail spec with the `resources` array:

```typescript
import { trail, Result } from '@ontrails/core';
import { z } from 'zod';

const search = trail('search', {
  resources: [db],
  intent: 'read',
  input: z.object({ query: z.string() }),
  output: z.array(z.object({ id: z.string(), title: z.string() })),
  implementation: async (input, ctx) => {
    const conn = db.from(ctx);
    const results = await conn.search(input.query);
    return Result.ok(results);
  },
});
```

The `resources` array is a flat set of resource objects, parallel to `composes` for trail composition. Resource objects carry their type from the factory return, so `db.from(ctx)` infers the correct type at the call site.

## Accessing Resources

The primary access pattern uses the resource definition as a typed accessor:

```typescript
const conn = db.from(ctx); // typed as the return of create()
```

The escape hatch for dynamic or string-based access:

```typescript
const conn = ctx.resource?.<Database>('db.main');
```

Both resolve the same way at runtime. Prefer `db.from(ctx)` -- it carries the type automatically. `ctx.resource` is optional on `TrailContext`, so the lookup needs `?.`.

## Resource Lifecycle

Resources are app-scoped singletons in v1. They are created once on first resolution and cached by resource definition plus stable resource context (`cwd`, `env`, `workspaceRoot`, and validated resource config). A resource may declare a `dispose` callback for cleanup.

Resolution happens eagerly during `executeTrail`, after input validation and before layer composition:

1. Validate input
2. Resolve context
3. Enforce the trail's permit requirement and, for a dry run, check that the trail supports it
4. **Resolve resources** (create singletons or retrieve cached)
5. Compose layers
6. Enter the implementation

This means failures surface at the boundary -- a missing `DATABASE_URL` fails before execution enters the implementation, not on line 47. It also means layers can access resources via `db.from(ctx)` because resolution is already complete.

If a later resource fails during eager resolution, Trails rolls back resource instances created during that same resolution pass in reverse declaration order. Rollback evicts an owned instance from the singleton cache before calling `dispose`, so the next execution gets a fresh create attempt. If the instance has already been shared with another in-flight execution, rollback leaves it cached and avoids disposing a resource that another trail may still be using.

## Dry Run

A dry run runs a trail for real, except that nothing it writes lasts. The resource makes that true. Its `dryRun` receives the live instance and returns one that reads real data and keeps writes to itself:

```typescript
const notes = resource('notes', {
  create: () => Result.ok(openNotes()),
  dispose: (store) => store.close(),
  dryRun: (live) => {
    const staged: string[] = [];
    return Result.ok({
      instance: {
        add: (note: string) => void staged.push(note),
        close: () => {},
        list: () => [...live.list(), ...staged],
      },
    });
  },
  mock: () => createMemoryNotes(),
});
```

The implementation does not change. Return a `dispose` next to `instance` when the dry-run instance holds something that needs closing. `create` still runs, so it must not change anything a user would notice, such as creating a database file.

The JSON file and Drizzle SQLite stores already have a `dryRun`. See [`@ontrails/store`](../../packages/store/README.md#dry-run).

Check a `dryRun` with `assertDryRunIsolated()` from [`@ontrails/testing`](../../packages/testing/README.md). It fails when a write reaches the live instance, or when the dry run cannot see its own write.

Trails derives which trails support dry run:

- A trail with `intent: 'read'` always does.
- A trail that writes does when every resource it declares is `access: 'readonly'` or has a `dryRun`, and every trail it composes supports dry run too.
- A trail that writes and declares neither resources nor composed trails does not, because there is nothing to derive from.

`dryRun: true` on a trail says that its implementation reads `ctx.dryRun` and changes nothing when it is set. Prefer a resource where one fits. `dryRun: false` turns dry run off, for example for a trail that sends email. The trail's lock entry records `dryRunCapable: true` when a trail that writes supports dry run.

Asking for a dry run that a trail does not support returns a `ValidationError` naming the cause, before any resource is created. Inside a dry run:

- Every composed trail is part of it. They share one dry-run instance of each resource, so a later trail reads what an earlier one staged.
- Signals are held. Fired signals are recorded in the trace as `signal.held`, and no consumer runs.
- The trace's root span carries `trails.dry_run: true`.

Callers ask for a dry run with `--dry-run` on the [CLI](../surfaces/cli.md#dry-run), `dryRun=true` over [HTTP](../surfaces/http.md#dry-run), a `dryRun` argument over [MCP](../surfaces/mcp.md#dry-run), and a call option in the [library](../../packages/library/README.md) and [typed client](../../packages/client/README.md#preview-a-write).

A live trail can also plan one step with `ctx.compose(id, input, { dryRun: true })`.

## Resource Dependencies

A `resource()` definition can declare upstream resource dependencies through the `resources` map. `createResources()` resolves the dependency graph in topological order, instantiates each shared resource once per container/context key, passes the typed resolved instances on `resourceCtx.resources`, and rejects dependency cycles with a `ValidationError`.

```typescript
const identityStore = resource('identity.store', {
  create: () => Result.ok(openIdentityStore()),
  dispose: (store) => store.close(),
});

const inboxStore = resource('inbox.store', {
  resources: { identity: identityStore },
  create: ({ resources }) => Result.ok(createInboxStore(resources.identity)),
  dispose: (store) => store.close(),
});
```

At shutdown, `drainResources()` expands declared resource dependencies and disposes dependents in reverse topological order before draining the upstream resources they rely on. Declared resource dependencies are validated by `validateTopo()` (`resource-exists`, `resource-cycle`) and recorded on `kind: 'resource'` entries in `trails.lock`.

Surfaces and test harnesses own shutdown timing. At shutdown, call `drainResources(resources, ctx, configValues?)` with the topo's resources and the same stable context/config values used during execution. Draining evicts cached instances first, disposes them in reverse topological order, continues through sibling resources if one dispose fails, and reports disposal failures as `Result.err(InternalError)`. Partial drain errors include `disposed` and `evicted` arrays in the error context so shutdown callers can tell which cleanup already happened. If a cached or pending singleton exists for a resource but the supplied context/config computes a different stable key, the successful drain report includes `missed` with that resource ID; call drain again with the execution context/config to evict it. Uncached configured resources are treated as no-ops when config is missing; if cached entries exist but supplied config no longer validates, drain evicts and disposes those cached entries while still reporting the config error.

## Testing with Resources

Resources with a `mock` factory auto-resolve during `testAll`, `testExamples`, and `testContracts`:

```typescript
import { testAll } from '@ontrails/testing';
import { graph } from '../app';

// db.mock() is used automatically -- no configuration
testAll(graph);
```

If a resource cannot honestly provide a mock, mark that explicitly instead of leaving the gap ambiguous:

```typescript
const hsm = resource('hsm.signer', {
  create: () => connectToHsm(),
  unmockable: {
    reason:
      'Signing depends on a hardware-backed key that has no faithful in-memory double.',
  },
});
```

Testing helpers skip `unmockable` resources during auto-mock resolution. Trails that need them still require explicit resource overrides when their examples or contracts execute.

Override explicitly when you need specific behavior:

```typescript
testAll(graph, () => ({
  resources: { 'db.main': createSpecialTestDb() },
}));
```

Pass a factory (the `() => ({...})` form) when overrides contain mutable state, so each test gets a fresh instance. This prevents test pollution from shared in-memory stores.

The same override mechanism works with `run` and `surface()`:

```typescript
run(graph, 'search', input, {
  resources: { 'db.main': testDb },
});

surface(graph, {
  resources: { 'db.main': stagingDb },
});
```

See [Testing](./testing.md) for the full testing API.

## Topo Registration

Resources register alongside trails through `topo()`:

```typescript
import { topo } from '@ontrails/core';
import * as entityTrails from './trails/entity';
import * as resources from './resources';

const graph = topo('myapp', entityTrails, resources);
// graph.resources -- Map<id, Resource>
```

`topo()` scans module exports for objects with `kind: 'resource'`, the same way it discovers trails and signals. Duplicate resource IDs fail topo construction.

Namespace resource IDs with dots for packs and multi-resource apps: `db.primary`, `entity.store`, `cache.redis`.

## Governance

The warden provides these resource-related rules:

**`resource-declarations`** -- validates that `db.from(ctx)` and `ctx.resource(...)` calls inside the implementation match the declared `resources: [...]` array. Undeclared usage is an error. Unused declarations are a warning.

**`resource-exists`** -- validates that every resource referenced in trail declarations exists in the topo. Same pattern as other cross-file declaration rules like `valid-describe-refs`.

**`dry-run-direct-write`** -- validates that a trail whose dry run comes from its resources makes no change around them. See [Dry Run](./warden.md#dry-run) in the Warden guide for what it can and cannot see.

The first two use the established AST analysis pattern used by `composes-declarations`. `resource-id-grammar`, `resource-mock-coverage`, `static-resource-accessor-preference`, and `undeclared-dry-run-read` also cover resources and dry run.

## Design Rationale

Resources complete the trail contract. A trail now declares what it takes (input), what it produces (output), what it composes (`composes`), and what it needs (resources). The full dependency graph -- trails, resources, signals -- is queryable through the current topo, survey, and the committed lock artifacts.

For the complete design decision, tradeoffs, and future directions (request-scoped resources, composable config, intent-based type narrowing), see [ADR-0009: First-Class Resources](../adr/0009-first-class-resources.md).
