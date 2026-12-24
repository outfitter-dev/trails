# Trails API Reference

Canonical public surface-facing reference. For naming conventions and decision history, see [ADR-0001](./adr/0001-naming-conventions.md).

---

## `@ontrails/core`

```text
// Definitions
trail(id, spec)                    // define a unit of work (with optional composes for composition)
signal(id, spec)                    // define a payload schema with provenance
queue(id, spec)                     // define an inert queue activation source
schedule(id, spec)                  // define an inert cron activation source
webhook(id, spec)                   // define an inert HTTP webhook activation source
entity(name, shape, options)        // define a first-class domain object with identity metadata
resource(id, spec)                  // define a first-class resource dependency
createResourceLookup(getContext)   // bind ctx.resource() to a specific context snapshot
drainResources(resources, ctx, configValues?) // evict and dispose cached resource singletons
topo(name, ...modules, options?)   // assemble trails, entities, signals, resources, and optional observe sinks
intentValues                       // owner-held runtime vocabulary for trail intent
blobRefSchema, createBlobRef(...)  // declare and create binary output references
// Topo methods: .get(id), .has(id), .list(), .listSignals(), .ids(), .count
//               .getEntity(name), .hasEntity(name), .listEntities(), .entityIds(), .entityCount
//               .getResource(id), .hasResource(id), .listResources(), .resourceIds(), .resourceCount
openReadTrailsDb(options?), openWriteTrailsDb(options?), ensureSubsystemSchema(db, options)
deriveTrailsDir(options?), deriveTrailsDbPath(options?), deriveTrailsStateDir(options?)
deriveTrailsStateHome(options?), deriveTrailsProjectKey(options?)
// topo-store API (createTopoStore, createMockTopoStore, topoStore, snapshot helpers, etc.)
// has moved to @ontrails/topography per ADR-0042. See that section below.

// Types
Trail<I, O>, Signal<T>, QueueSource<T>, ScheduleSource, WebhookSource<T>, Entity<TName, TShape, TIdentity>, Resource<T>, Topo, Intent
ObserveConfig, ObserveInput, LogSink, TraceSink
TrailSpec<I, O>, SignalSpec<T>, QueueSpec<T>, ScheduleSpec, WebhookSpec<T>, ResourceSpec<T>, TrailExample<I, O>
AnyTrail, AnySignal, AnyEntity, AnyResource, ResourceContext, ResourceOverrideMap
BlobRef, BlobRefDescriptor
EntityOptions, EntityIdBrand, EntityIdMetadata, EntityIdSchema, EntityIdValue, EntityReference
TrailsDbLocationOptions, EnsureSubsystemSchemaOptions
ActivationSource, ActivationEntry, ActivationProvenance
WebhookMethod, WebhookVerify, WebhookVerifyRequest, WebhookVerifyHeaders, WebhookValidationIssue

// Type utilities
TrailInput<T>                      // extract input type from a Trail
TrailOutput<T>                     // extract output type from a Trail
TrailResult<T>                     // extract Result<Output, Error> from a Trail
inputOf(trail)                     // get the input Zod schema
outputOf(trail)                    // get the output Zod schema (or undefined)
getEntityIdMetadata(schema)        // read runtime entity identity metadata from a branded schema
getEntityReferences(entity)        // read structural entity references declared inside an entity

// Result
Result<T, E>
resultAccessorNames                // canonical Result instance accessors used by Warden
Result.ok(value?), Result.err(error), Result.combine(results)
Result.fromFetch(url, opts?), Result.fromJson(string), Result.toJson(value)

// Error taxonomy
TrailsError, ValidationError, NotFoundError, VersionNotSupportedError, AlreadyExistsError,
ConflictError, PermissionError, PermitError, AuthError, TimeoutError,
RateLimitError, NetworkError, InternalError, DerivationError,
RecoverableCompletionError, CancelledError, AmbiguousError, AssertionError,
RetryExhaustedError, WorkspaceShiftError
ErrorCategory, isTrailsError(value?), isRetryable(error)
mapSurfaceError(surface, error, method?), renderSurfaceError(surface, error, method?)
renderErrorClassSurface(surface, errorName)
DiagnosticBase, DiagnosticSeverity, RuleDiagnosticBase

// Implementation & context
Implementation<I, O>              // (input, ctx) => Result | Promise<Result>
TrailContext, createTrailContext(overrides?)
SURFACE_KEY                        // invoking surface extension key
ComposeFn, ResourceLookup, ProgressCallback, ProgressEvent, Logger
normalizeComposeBatchConcurrency(options), createComposeBatchValidationResults(calls, error)
claimNextComposeBatchIndex(counter, calls)

// Execution pipeline
DETOUR_MAX_ATTEMPTS_CAP
executeTrail(trail, rawInput, options?) // validate → resolve context → enforce permit → resolve resources → compose layers → run
run(topo, id, input, options?)    // look up and execute a trail by ID; accepts ctx/resource overrides
RunOptions

// Execution layers (pipeline utility, not a v1 graph primitive)
Layer                               // wrap(trail, implementation) → implementation
composeLayers(layers, trail, implementation)

// Validation
validateInput(schema, data)        // → Result<T, ValidationError>
validateOutput(schema, data)       // → Result<T, ValidationError>
stripDefaultWrappers(schema), stripDefaultsFromShape(schema)
validateTopo(topo)                 // → Result<void, ValidationError>; called by testAll()
validateEstablishedTopo(topo)      // → Result<void, ValidationError>; rejects draft-contaminated outputs
TopoDiagnostic

// Schema derivation
deriveFields(schema, overrides?)   // → Field[] (faithfully representable fields only)
deriveCliPath(trailId)             // trail ID → hierarchical CLI command path
Field, FieldOverride

// Shared glob and scope contracts
escapeRegExp(value), globToRegExp(pattern, config), matchesGlob(value, pattern, config), matchesAnyGlob(value, patterns, config)
matchesTrailIdGlob(id, pattern), matchesAnyTrailIdGlob(id, patterns)
pathScopeSchema, includedByPathScope(path, scope)
matchesPathGlob(path, pattern), matchesAnyPathGlob(path, patterns)
normalizePathScopePath(path)
GlobConfig, TrailIdGlob, PathGlob, PathScope

// Surface derivation
validateSurfaceTopo(topo, options?) // shared established-topo guard for surface renderings
withSurfaceMarker(surface, ctx?)    // merge a surface marker into execution context extensions
BaseSurfaceOptions, SurfaceSelectionOptions, SurfaceValidationOptions, SurfaceConfigValues

// Queue activation sources
validateQueueSource(source)          // validate queue name and parse shape

// Webhook activation sources
webhookMethods
validateWebhookSource(source)       // validate method/path/parse/verify shape
verifyWebhookRequest(source, request, ctx?) // run an optional source verify hook
getWebhookHeader(request, name)     // case-insensitive helper for verify hooks

// Draft state
DRAFT_ID_PREFIX, isDraftId(value), deriveDraftReport(topo)
validateDraftFreeTopo(topo)        // reject draft-contaminated IDs and schemas

// Resilience
retry(fn, options?), withTimeout(fn, ms, signal?), RetryOptions

// Branded types
brand, unbrand, uuid, email, nonEmptyString, positiveInt, shortId, deriveIdHash
Branded<T, Tag>, UUID, Email, NonEmptyString, PositiveInt

// Guards
isDefined, isNonEmptyString, isPlainObject, hasProperty, assertNever
isNonEmptyArray, NonEmptyArray<T>

// Collections & utilities
chunk(arr, size), dedupe(arr, key?), groupBy(arr, key), sortBy(arr, key)
DeepPartial<T>, Prettify<T>, AtLeastOne<T>

// Serialization
serializeError(error), deserializeError(data)
SerializedError, zodToJsonSchema(schema, options?)

// Path security & workspace
securePath, isPathSafe, deriveSafePath
findWorkspaceRoot, isInsideWorkspace, deriveRelativePath, listWorkspacePatterns
listWorkspacePackageDirs, listWorkspacePackages, findWorkspacePackage
WorkspaceRootManifest, WorkspacePackage
```

Core owns the shared glob machinery used by surface selectors, Wayfinder ID filters, Warden scope, and Regrade scan scope. Trail-id globs use dotted separators (`entity.*`, `entity.**`, `entity.????`); path-scope globs use path separators (`.agents/notes/**`, `src/**/*.ts`). `PathScope` is the stable scan/governance shape: `{ include?: string[], exclude?: string[], extensions?: string[] }`.

### `Result.combine(results)`

Combines already-produced Results when every value is required. A heterogeneous tuple preserves each success position and unions its error types. Readonly tuples produce readonly value tuples; mutable tuples produce mutable value tuples. Ordinary arrays, including readonly arrays, produce mutable value arrays. An empty tuple produces `Ok([])` with an empty value tuple and no possible error (`never`).

```typescript
import { Result } from '@ontrails/core';

const profile: Result<{ id: string }, 'profile-missing'> = Result.ok({
  id: 'ada',
});
const orders: Result<number[], 'orders-unavailable'> = Result.ok([1, 2]);
const combined = Result.combine([profile, orders] as const);
// Result<readonly [{ id: string }, number[]], 'profile-missing' | 'orders-unavailable'>
```

`ctx.compose()` owns trail execution, batch concurrency, and settlement. Await its typed batch result, then pass it to `Result.combine()` for explicit all-required aggregation:

```typescript
// Inside an implementation with these trail objects declared in `composes`,
// after checking that ctx.compose is available:
const results = await ctx.compose([
  [loadProfile, { userId }],
  [loadOrders, { userId }],
] as const);
const combined = Result.combine(results);
// Result<readonly [Profile, Order[]], Error>
```

Combination is synchronous: it returns the first error payload in **input order**, not completion order. It does not execute branches, await promises, or short-circuit composition. Every compose branch has settled before the awaited batch is combined. For best-effort or partial-success handling, inspect the individual Results instead.

## `@ontrails/core/trails`

```text
deriveTrail(entity, operation, spec) // derive CRUD-shaped trail contract pieces from an entity

DeriveTrailOperation                  // 'create' | 'read' | 'update' | 'delete' | 'list'
DeriveTrailInput<TEntity, TOp, TGenerated>
DeriveTrailOutput<TEntity, TOp>
DeriveTrailSpec<TEntity, TOp, TGenerated>

ingest(options)                       // derive an ingest trail from an external payload schema
IngestOptions, IngestTransform
```

## `@ontrails/cli`

Current shipped surface packages are `@ontrails/cli`, `@ontrails/commander`, `@ontrails/mcp`, `@ontrails/http`, `@ontrails/hono`, `@ontrails/rpc`, `@ontrails/library`, `@ontrails/tui`, and `@ontrails/vercel-tui`. `@ontrails/rpc` includes its WebSocket host at `@ontrails/rpc/websocket`.

```text
deriveCliCommands(graph, options?)     // derivation: Result-returning command definitions
validateCliCommands(commands)          // validate command tree shape and collisions
deriveFlags(schema, overrides?)        // Zod → CLI flags
normalizeCliArgv(commands, argv)        // normalize framework-owned argv grammar
output(value, mode)                    // write to stdout in text/json/jsonl
deriveOutputMode(flags, topoName)      // determine output format from flags/topo-derived env

DeriveCliCommandsOptions, ActionResultContext, ActionResultResolvedVersion, OutputMode
CliCommand, CliFlag, CliArg
CliTextRenderer, CliTextRendererEntry, CliTextRendererMap, CliTextRenderResult
DefaultOnResultOptions
outputModePreset(), cwdPreset(), dryRunPreset()
defaultOnResult(ctx, options?), createOnResult(options?), textRenderer(trail, fn)
passthroughResolver, isInteractive(options?)
InputResolver, ResolveInputOptions
```

## `@ontrails/commander`

```text
surface(graph, options?)               // one-liner: parse argv, execute, return exit code
createProgram(graph, options?)         // create a Commander program without parsing argv
toCommander(commands, options?)        // translate commands to Commander.js program

CreateProgramOptions, SurfaceCliResult, ToCommanderOptions
CustomCommandAction, CustomCommandDefinition, CustomCommanderCommand
ExtendProgramContext, HelpGroupConfig, HelpGroupsOption
```

## `@ontrails/mcp`

```text
surface(graph, options?)               // one-liner: create server, connect stdio, return close handle
createServer(graph, options?)          // create an MCP server without connecting
deriveMcpTools(graph, options?)        // derivation: Result-returning tool definitions
resolveMcpPermit(options, extra)       // apply request credential policy before trail authorization
connectStdio(factory, options?)        // serve protocol-aware stdio; returns a close handle
deriveToolName(appName, trailId)       // tool name derivation
deriveAnnotations(trail)               // MCP annotations from intent, idempotency, and description
createMcpProgressCallback(extra)       // progress bridge

CreateServerOptions, DeriveMcpToolsOptions
AuthorizeMcpResourceRead, AuthorizeMcpResourceReadInput // verified caller + canonical resource policy
McpResourceDefinition                  // optional real trailId, absent for aggregate resources
McpToolDefinition,                     // trailId on trail tools; trailheadId and memberTrailIds on trailhead tools
McpToolResult, McpContent, McpExtra, McpAnnotations
```

## `@ontrails/mcp/fetch`

```text
createFetchHandler(graph, options?)   // portable { fetch(Request), close() }, modern + legacy stateless
CreateMcpFetchHandlerOptions          // server options plus exact Host/Origin allowlists
McpFetchHandler
```

See [MCP Over HTTP](surfaces/mcp-http.md) for validation and remaining auth and client follow-ups.

## `@ontrails/rpc`

Host-agnostic JSON-RPC 2.0 kernel. Trail ids are method names, `params` is the trail input, and failures carry core's JSON-RPC codes with `data.category`, `data.retryable`, `data.name`. See the [RPC Guide](../packages/rpc/README.md).

```text
deriveRpcMethods(graph, options?)      // derivation: Result-returning method and channel table
createRpcHandler(graph, options?)      // kernel: createState, admit, run(state, work, host?), handle, recover, disconnect; maxConcurrentCalls caps running calls per connection
parseJsonRpcFrame(text, options?)      // one frame → validated requests or a single error response; maxBatchSize caps a batch
isReservedRpcMethod(method)            // trails.* and rpc.* are never trail ids
RPC_SUBPROTOCOL                        // 'trails.v1'

DeriveRpcMethodsOptions, CreateRpcHandlerOptions, RpcMethodTable, RpcTrailMethod
RpcHandler, RpcRunHost, RpcConnectionState, RpcAdmission, RpcAdmittedWork, RpcStepResult, RpcEffect
RpcDiscoverResult, RpcHostCapabilities
JsonRpcRequest, JsonRpcResponse, JsonRpcFrame, JsonRpcId
```

### `@ontrails/rpc/websocket`

```text
surface(graph, options?)               // Bun.serve with the upgrade on /rpc; returns { url, close }
createRpcWebSocketHost(graph, options?) // { upgrade, websocket, drain, handler } for an existing server
RPC_CLOSE_CODES                        // 1000, 1001, 1002, 1008, 1009, 1011, 1013
// options.allowedOrigins: origins that may connect, http(s) or another scheme listed exactly (default none; requests without Origin pass)
// options.allowedHosts: request hostnames that accept upgrades (default any)

RpcWebSocketOptions, SurfaceRpcWebSocketOptions, SurfaceRpcWebSocketResult
RpcWebSocketHost, RpcSocketData, ResolveRpcPermit, ResolveRpcPermitInput, RpcCloseCode
```

### `@ontrails/rpc/testing`

```text
createRpcConformanceCases()           // cases with name/check; every RPC host runs them
runRpcConformance(host, cases?)       // registers the cases as a bun:test suite
createRpcConformanceTopo()            // the topo the cases run against

RpcConformanceHost, RpcConformanceServer, RpcConformanceConnection
RpcConformanceHostOptions, RpcConformanceConnectInit, RpcConformanceCase
```

The testing entrypoint uses Bun's test runner.

## `@ontrails/http`

```text
deriveHttpRoutes(graph, options?)      // derivation: route definitions without server; returns Result<HttpRouteDefinition[], Error>
deriveOpenApiSpec(graph, options?)     // OpenAPI 3.1 spec for the HTTP surface
deriveHttpMethod(intent)               // intent → HTTP method
deriveHttpOperationMethod(intent)      // intent → OpenAPI operation method
deriveHttpInputSource(method)          // HTTP method → input source
httpMethodByIntent

DeriveHttpRoutesOptions, HttpMethod, HttpOperationMethod, HttpRouteDefinition, InputSource
OpenApiOptions, OpenApiSpec, OpenApiServer
```

`@ontrails/http/protocol` exports `HTTP_DRY_RUN_PARAM` and `HTTP_DRY_RUN_HEADER` with no other imports, for browser callers. The main entrypoint exports them too.

## `@ontrails/http/fetch`

```text
createRouteHandler(route, options?)    // materialize one Web Fetch Request -> Response handler
createFetchHandler(graph, options?)    // materialize a full topo Web Fetch dispatcher

CreateRouteHandlerOptions, CreateFetchHandlerOptions // onUnmatched? runs only on dispatch misses
```

The fetch kernel owns query/body parsing, content-length checks, public HTTP error rendering, diagnostics, request ID/header forwarding, abort propagation, and webhook verification/parsing semantics for HTTP bindings.

## `@ontrails/http/bun`

```text
createApp(graph, options?)             // create Bun routes + fetch fallback + onError handler
surface(graph, options?)               // serve the topo with Bun.serve()

BunHttpApp, CreateAppOptions, SurfaceHttpResult
```

Use this subpath for Bun-native serving without Hono or another third-party HTTP framework.

## `@ontrails/hono`

```text
surface(graph, options?)               // one-liner: create and serve Hono app; returns close handle + url
createApp(graph, options?)             // create a Hono app without serving

CreateAppOptions, SurfaceHttpResult
```

## `@ontrails/cloudflare/workers`

The [Workers guide](../adapters/cloudflare/README.md) covers HTTP/queue/scheduled hosting, the additive structural MCP slot, and assets fallback after unmatched HTTP routes. The package root re-exports this host API alongside its existing Cloudflare resource collection.

```text
createWorkersHandler(graph, options?) // Worker fetch/queue/scheduled export; optional exact MCP host path + factory
workersHostConfigSchema              // pure strict host data; no runtime handler/native env objects
buildEnvResourceOverrides(graph, env, options?)
registerEnvBinding(resource, spec), getEnvBinding(resource)

CloudflareWorker, CreateWorkersHandlerOptions, WorkersExecutionContext
WorkersResourceOverrides, WorkersEnv, EnvBindingSpec, BuildEnvResourceOverridesOptions
WorkersHostConfig, WorkersMcpContext, WorkersMcpFactory, WorkersMcpHandler
```

`host.mcp.path` is the sole MCP path declaration; the separate `mcp` factory receives env-resolved resources, shared config/context hooks and selections. Exact pathname matching reserves the endpoint for every method, rejects HTTP collisions, and never treats MCP errors as route misses. No-MCP apps retain existing behavior. With `cloudflareOverlay` registered, `trails.lock` saves the path in the `deploy.cloudflare` overlay, and `fromTrailsLock()` from `@ontrails/cloudflare/deploy` uses it to route that path to the Worker ahead of static assets.

## `@ontrails/cloudflare/d1`

The [D1 migration guide](./migration/d1-schema.md) covers schema preparation and the default/seed compatibility change. Runtime connections require pre-applied schema unless `autoCreate: true` is explicitly selected for development/tests.

```text
cloudflareD1(definition, options)        // resource using the native Worker D1 binding
connectD1(definition, database, options?) // connect to an already-prepared database
renderD1SchemaSql(definition, options?)  // deterministic create-only physical SQL; no I/O

ConnectD1Options                        // tablePrefix?, autoCreate?, seed?, generateIdentity?
CloudflareD1Options, CloudflareD1Resource, CloudflareD1Connection
```

## Cloudflare role bindings

The [deployment fieldguide](./surfaces/cloudflare.md) covers native env wiring, migration from target-locked resources, provider limits and verification boundaries. The package root re-exports these factories.

```text
// @ontrails/cloudflare/kv
createCloudflareKvBinding(namespace)               // Kv; classic paginated Workers KV
// @ontrails/cloudflare/r2
createCloudflareBlobBinding(bucket, options)       // BlobStorage; required maxBufferedBytes
CloudflareBlobBindingOptions
// @ontrails/cloudflare/queues
createCloudflareQueueBinding<Body>(queue)           // QueueProducer<Body>; JSON wire domain
```

These clients bind the existing portable role contracts through ordinary resource overrides. The native resource factories remain available; this API adds no global env registry or deploy-lock markers.

## `@ontrails/topography`

These are programmatic Topography APIs for deriving, hashing, diffing, reading, and writing TopoGraph artifacts. App authors usually run the artifact lifecycle through the top-level CLI commands instead: `trails compile`, `trails validate`, and `trails diff`. The package does not expose a separate CLI binary, and retired `trails topo compile` / `trails topo verify` / `trails topo check` forms are not aliases.

```text
// TopoGraph and lock artifact helpers
deriveTopoGraph(graph, options?), deriveTopoGraphHash(topoGraph), deriveTopoGraphDiff(before, after)
deriveTopoGraphEntryHash(entry) // stable hash of one TopoGraph entry
deriveTopoGraphForceIdentity(force) // every persisted event fact, including timestamp and optional reason
carryForwardTopoGraphForces(previous, next) // stable union; orphan history stays at graph level
deriveWorkspaceView({ identity, selectedAppIds?, currentAppGraphHashes?, lockScope? })
collectTopoGraphOverlays(topo, registrations) // namespaced overlays (adapter-contributed facts)
deriveActivationGraph(topo), deriveDeclaredTrailActivation(trail)
deriveSignalActivationRelations(topo, signalId)
writeTrailsLock(lock, { dir: appRoot }), readTrailsLock({ dir: appRoot }) // v5 app lock; omitted dir retains legacy .trails/
readTopoGraph(options?), readWorkspaceTrailIndex(options?)
writeTopoGraph(topoGraph, options?), writeLockManifest(manifest, options?), readLockManifest(options?) // legacy beta artifact-family helpers

// Topo store (durable graph substrate; relocated from @ontrails/core per ADR-0042)
createTopoStore(options?), createMockTopoStore(seed?), topoStore
createTopoSnapshot(topo, options?), listTopoSnapshots(options?)
pinTopoSnapshot(id, name, options?), unpinTopoSnapshot(nameOrId, options?)
TOPO_STORE_SCHEMA_VERSION

TopoGraph, TopoGraphEntry, TopoGraphEntityReference, TrailsLock, LockManifest, DiffResult, DiffEntry, JsonSchema
WorkspaceView, WorkspaceViewContent, WorkspaceViewEvidence, WorkspaceViewApp, WorkspaceViewCollision
WorkspaceAppLockObservation, UnownedWorkspaceLockObservation, WORKSPACE_VIEW_SCHEMA_VERSION
TopoGraphOverlays, TopoGraphOverlayRegistration
ActivationGraphReport, TrailActivationReport, SignalActivationRelations
ActivationOverviewReport, ActivationSourceReport, ActivationChainReport, ActivationEdgeReport
WriteOptions, ReadOptions
ReadOnlyTopoStore, MockTopoStoreSeed, TopoSnapshot, TopoStoreRef
TopoStoreActivationContextRecord, TopoStoreExportRecord, TopoStoreResourceRecord
TopoStoreSurfaceDerivedRecord, TopoStoreTrailRecord, TopoStoreTrailDetailRecord
TopoStoreEntityRecord,
CreateTopoSnapshotInput, ListTopoSnapshotsOptions

// Wayfind graph-read topo and query trails
wayfinderTopo
wayfindOverviewTrail, wayfindSearchTrail
wayfindTrailsTrail, wayfindEntitiesTrail, wayfindResourcesTrail, wayfindSignalsTrail
wayfindSurfacesTrail, wayfindTrailheadsTrail, wayfindVersionsTrail, wayfindExamplesTrail
wayfindErrorsTrail, wayfindAdaptersTrail, wayfindOverlayTrail
wayfindDescribeTrail, wayfindContractTrail, wayfindNearbyTrail, wayfindImpactTrail
wayfindDiffTrail

// Artifact loading, provenance, and typed filters
loadWayfinderArtifacts, wayfinderTopoGraphSource, wayfinderTopoStoreSource
wayfinderFact
createWayfinderFilterContext, createWayfinderEntityPredicate
createWayfinderGraphEntityPredicate, filterWayfinderEntityRefs, listWayfinderEntityRefs
wayfinderEntityFilterSchema, wayfinderEntityKindSchema, wayfinderIntentSchema

WayfinderArtifactLoad, WayfinderArtifactLoaderOptions, WayfinderTopoStoreLoad
WayfinderArtifactKind, WayfinderArtifactSource, WayfinderContractRef
WayfinderFact, WayfinderFactCategory, WayfinderFreshness
WayfinderFreshnessFresh, WayfinderFreshnessMissing
WayfinderFreshnessSchemaVersionDrift, WayfinderFreshnessStale, WayfinderStaleReason
WayfinderEntityFilters, WayfinderEntityFilterInput, WayfinderEntityKind
WayfinderEntityRef, WayfinderFilterContext, WayfinderIntent
```

Wayfind graph reads are part of `@ontrails/topography` because they query the durable TopoGraph, lock, topo-store, and adapter evidence that Topography owns. The product, trail IDs, CLI/MCP routes, and public type names remain Wayfinder/Wayfind; the package import path is `@ontrails/topography`.

Wayfind trails are internal by default. Surface hosts expose selected query trails deliberately, usually by exact trail ID for operator tooling.

The removed `@ontrails/wayfinder` package has no compatibility route. Move programmatic imports to `@ontrails/topography`:

```diff
- import { wayfinderTopo, loadWayfinderArtifacts } from '@ontrails/wayfinder';
+ import { wayfinderTopo, loadWayfinderArtifacts } from '@ontrails/topography';
```

The Trails operator owns the file-outline composite view. Use `trails wayfind file <file> --outline` when you need source-to-graph reconciliation for one source file; Topography owns the reusable saved-artifact loading, provenance, filtering, and graph-read query trails behind that operator surface.

### `@ontrails/topography/backend-support`

```text
createStoredTopoSnapshot(db, topo, input?), getStoredTopoExport(db, snapshotId)
countTopoSnapshots(db), countPinnedSnapshots(db), countPrunableSnapshots(db, { keep })
pruneUnpinnedSnapshots(db, { keep })
pinStoredTopoSnapshot(db, { id, name }), unpinStoredTopoSnapshot(db, nameOrId)

StoredTopoExport
```

## `@ontrails/kv`

Provider-neutral string storage through ordinary resource overrides and isolated test mocks. See the [KV Guide](../packages/kv/README.md) for TTL, cursor, and failure semantics.

```text
kv(id, options?)                  // declare a resource with fixed role: 'kv'
createKvMock(options?)             // isolated memory client; optional millisecond clock
kvPutOptionsSchema, kvListOptionsSchema, kvListPageSchema

Kv, KvResource, KvResourceOptions, CreateKvMockOptions
KvPutOptions, KvListOptions, KvListPage
```

### `@ontrails/kv/testing`

```text
createKvContractCases(options)     // cases with name/check; fixtures own clock and cleanup
KvContractSubject, KvContractOptions, KvContractCase
```

The testing entrypoint uses Bun's test runner. A mock passing these cases does not prove a provider binding conforms.

## `@ontrails/blob`

Provider-neutral object storage reuses core `BlobRef` for reads and byte/stream bodies. See the [Blob Guide](../packages/blob/README.md) for actual size, MIME, cursor, and ownership guarantees.

```text
blob(id, options?)                // declare a resource with fixed role: 'blob'
createBlobMock()                   // isolated memory storage with independent reads
blobInfoSchema, blobPutOptionsSchema, blobListOptionsSchema, blobListPageSchema

BlobStorage, BlobResource, BlobResourceOptions
BlobInfo, BlobPutOptions, BlobListOptions, BlobListPage
```

### `@ontrails/blob/testing`

```text
createBlobContractCases(options)   // cases with name/check; fixtures own binding isolation and cleanup
BlobContractSubject, BlobContractOptions, BlobContractCase
```

The testing entrypoint uses Bun's test runner. Shared cases qualify each binding, including prefix/binding cursor rejection; mock success alone is not provider proof.

## `@ontrails/queue`

Provider-neutral producers remain separate from core `queue()` consumer activation. See the [Queue Producer Guide](../packages/queue/README.md) for the JSON wire domain, batch validation, delays, and acceptance limits.

```text
queueProducer<Body>(id, options?)  // declare a resource with fixed role: 'queue'
createQueueMock<Body>()            // isolated producer recorder, not a broker
queueBodySchema, queueSendOptionsSchema, queueMessageSchema, queueBatchSchema

QueueProducer, QueueMock, QueueProducerOptions, QueueProducerResource
QueueBody, QueueSendOptions, QueueMessage
```

### `@ontrails/queue/testing`

```text
createQueueContractCases(options)  // cases with name/check; fixtures observe acceptance and native attempts
QueueContractSubject, QueueContractOptions, QueueContractCase
```

The testing entrypoint uses Bun's test runner. Native provider attempts are counted before calls, including rejections; accepted-message logs do not prove pre-I/O validation or consumer processing on their own. Actual provider conformance and core consumer integration remain separate proofs.

## `@ontrails/store`

```text
store(tables, options?)            // backend-agnostic store definition
crudOperations                     // canonical create/read/update/delete/list order
crudAccessorExpectations           // canonical accessor methods/fallbacks per CRUD operation
// every normalized table exposes derived schemas and signals directly:
// table.schema          — normalized full entity schema
// table.insertSchema    — entity schema minus generated fields
// table.updateSchema    — partial update schema keyed by identity
// table.fixtureSchema   — fixture schema with generated fields optional
// table.signals.created | table.signals.updated | table.signals.removed
// pre-bind handles preserve shape; the canonical bound id is resource:table.change

StoreDefinition, StoreTable, StoreTableSignals, StoreTablesInput, StoreTableInput
EntityOf<T>, InsertOf<T>, UpdateOf<T>, UpsertOf<T>, FixtureInputOf<T>, FixtureOf<T>
FiltersOf<T>, StoreListOptions
StoreConnection<T>, StoreTableConnection<T>, ReadOnlyStoreConnection<T>
StoreAccessor<T>, StoreTableAccessor<T>, ReadOnlyStoreTableAccessor<T>
CrudOperation, CrudAccessorExpectation

// `versioned: true` on a store table adds a framework-managed integer `version`
// field to returned entities and allows `upsert()` optimistic concurrency.
// writable store resources fire canonical scoped signals when accessed through `db.from(ctx)`.
```

### `@ontrails/store/trails`

```text
crud(table, resource, options?)        // derive create/read/update/delete/list trails
sync(options)                          // copy one source entity into a target store table
reconcile(options)                     // upsert a versioned entity with conflict recovery

CrudTrails<T>, CrudOptions<T>, CrudImplementationOverrides<T>
SyncEndpoint<T, C>, SyncOptions<TSource, TTarget, TSourceConnection, TTargetConnection>
SyncTransform<TSource, TTarget>
ReconcileConflict<T>, ReconcileOptions<T, C>, ReconcileStrategy<T>
CrudOperation, CrudAccessorExpectation, TableEntity<T>

// crud() options: `permit` declares a permit on every produced trail;
// `permits: { delete: {...} }` overrides per operation (destroy trails need
// one for permit governance); `entity` accepts an existing table entity.
// The returned tuple exposes the entity it registered as `.entity` —
// pass it to reconcile({ entity }) so one table registers one entity.
// reconcile() likewise accepts `permit` to declare its trail's requirement.
```

### `@ontrails/store/adapter-support`

```text
bindStoreDefinition(definition, scope) // bind derived store signals to a resource scope
createStoreTableSignals(tableName, payload), composeStoreSignalId(scope, tableName, change)
isValidResourceId(resourceId)

StoreSignalChange
```

## `@ontrails/store/testing`

```text
createStoreAccessorContractCases(options) // shared writable accessor contract cases

StoreAccessorContractOptions<T>, StoreAccessorContractSubject<T>
```

## `@ontrails/drizzle`

```text
connectDrizzle(definition, options)          // bind a root store definition to a writable Drizzle resource
connectReadOnlyDrizzle(definition, options)  // bind a root store definition to a read-only Drizzle resource
binding.tables                               // expose raw derived Drizzle tables on the bound resource

DrizzleStoreOptions
DrizzleStoreResource, DrizzleStoreConnection, ReadOnlyDrizzleStoreConnection
DrizzleQueryContext, DrizzleStoreSchema
```

## `@ontrails/testing`

```text
// Test runners
testAll(topo, ctxOrFactory?)
testExamples(topo, ctxOrFactory?), testTrail(trail, scenarios, ctx?)
testComposes(trail, scenarios, options?)
testContracts(topo, ctxOrFactory?), testDetours(topo)

// Assertion helpers
expectOk(result), expectErr(result)
assertFullMatch(result, expected), assertSchemaMatch(result, schema)
assertErrorMatch(result, errorClass, expectedMessage?)

// Factories
createTestContext(options?), createTestLogger(options?)
createComposeContext(options?)       // minimal context for testing trail composition via ctx.compose()
assertDryRunIsolated(resource, { snapshot, write, live? }) // writes made in a dry run stay out of the live instance
assertResourcesDrained(resources, options?) // bounded framework-cache drain plus optional application-owned leakProbe

TestExecutionOptions, TestComposeOptions
TestScenario, ComposeScenario, TestLogger, TestTrailContextOptions
```

Surface harnesses and all-surface validation live on explicit subpaths so the root contract-testing import path does not require CLI, MCP, or HTTP peers:

```text
// @ontrails/testing/cli
createCliHarness(options: { graph: Topo })
CliHarness, CliHarnessOptions, CliHarnessResult

// @ontrails/testing/mcp
createMcpHarness(options: { graph: Topo })
McpHarness, McpHarnessOptions, McpHarnessResult, McpHarnessTool // listTools(), callTool(), close()

// @ontrails/testing/http
createHttpHarness(options: { graph: Topo })
HttpHarness, HttpHarnessOptions, HttpHarnessResult

// @ontrails/testing/established
testAllEstablished(topo, optionsOrFactory?)
TestAllEstablishedOptions

// @ontrails/testing/surface-parity
testSurfaceParity(graph, optionsOrFactory?) // examples plus separate schema-derived probes across CLI, MCP, HTTP, and RPC
runSurfaceParityExample(...), runAdvertisedSchemaProbe(...)
SurfaceParityOptions, // generateNonReadSchemaProbes opts in disposable write/destroy fixtures
SurfaceParityComparison // CLI, MCP, HTTP, and RPC public discovery + dispatch
```

### `@ontrails/testing/rpc`

```text
createRpcHarness({ graph, permit?, ctx?, ...kernelOptions })  // in-process harness over the RPC kernel
rpc.call(method, params?)      // one request; { ok, result?, error?, id, response }
rpc.notify(method, params?)    // one notification
rpc.send(frame)                // raw single or batch frame → outbound frames
rpc.discover()                 // typed trails.discover result
rpc.pushed, rpc.state, rpc.handler

RpcHarness, RpcHarnessOptions, RpcHarnessResult
```

## `@ontrails/warden`

```text
// Main runtime
runWarden(options?), formatWardenReport(report), checkDrift(rootDir, topo?, options?)
// WardenOptions includes optional tier: source-static | project-static | topo-aware | drift | advisory
// WardenOptions includes projectRules: false for embedders that opt out of project-local rules
// WardenOptions includes scope.exclude root-relative globs for paths Warden should not govern
loadProjectWardenRules(rootDir)    // load .trails/rules.ts or direct .trails/rules/*.ts modules

// Built-in registries and wrapped topo
wardenRules                        // ReadonlyMap<string, WardenRule> — built-in per-file rules (file-scoped and project-aware)
wardenTopoRules                    // ReadonlyMap<string, TopoAwareWardenRule> — built-in topo-aware rules
wardenTopo                         // pre-built Topo of all wrapped built-in warden rule trails

// Built-in rule metadata
builtinWardenRuleMetadata
getWardenRuleMetadata(ruleOrName), listWardenRuleMetadata()
wardenRuleTiers, wardenRuleScopes, wardenRuleLifecycleStates

// Trail runners
runWardenTrails(filePath, sourceCode, options?) // run file-scoped warden rules against a single file
runTopoAwareWardenTrails(topo)     // run built-in topo-aware warden rule trails once per topo

// Formatting helpers
formatGitHubAnnotations(report), formatJson(report), formatSummary(report)

// Cache controls for long-lived tooling
clearImplementationReturnsResultCache()

// Draft-state helpers
DRAFT_FILE_PREFIX, DRAFT_FILE_SEGMENT
isDraftMarkedFile(path), stripDraftFileMarkers(path)

// Trail-wrapping helpers and schemas
wrapRule({ rule, examples })
wrapTopoRule({ rule, examples })
ruleInput, projectAwareRuleInput, ruleOutput, topoAwareRuleInput, diagnosticSchema
<builtInRuleName>Trail             // built-in wrapped rule trails, e.g. noThrowInImplementationTrail

// Types
WardenOptions, WardenReport, WardenDiagnostic, WardenSeverity, DriftResult
ProjectAwareWardenRule, ProjectContext, TopoAwareWardenRule, WardenRule
WardenRuleMetadata, WardenRuleTier, WardenRuleScope, WardenRuleLifecycle
RuleInput, ProjectAwareRuleInput, RuleOutput, TopoAwareRuleInput
WardenScope
```

Project `trails.config.*` files may provide `warden.scope.exclude` defaults, and `trails warden --scope-exclude <glob>` can override them for a single run. Scope globs are root-relative path-scope controls for governance; use Regrade `scope.exclude` for migration scan scope.

## `@ontrails/source`

```text
parse(filePath, sourceCode), parseWithDiagnostics(filePath, sourceCode)
walk(ast, visitor), walkScope(ast, visitor)
walkWithParents(ast, visitor), walkWithScopeContext(ast, visitor)
offsetToLine(source, offset), offsetToLineColumn(source, offset)
createSourceEdit(start, end, replacement)
validateSourceEdits(edits, sourceLength?), applySourceEdits(source, edits)
findTrailDefinitions(ast), findImplementationBodies(node)
findEntityDefinitions(ast, context?, options?), isImplementationCall(node)
findStringLiterals(ast, predicate?), isStringLiteral(node), getStringValue(node)

AstNode, TrailDefinition, EntityDefinition, FindEntityDefinitionsOptions
FrameworkNamespaceContext, StringLiteralMatch
AstParentContext, AstScopeContext, AstScopeDeclaration
AstParseResult, AstParseDiagnostic, SourceEdit, SourceLocation
```

`source` means source code. It is not activation source, signal source, data source, or execution source. Import these helpers from the package root; `@ontrails/source` does not publish `/ast`, `/trails`, or `/utils` subpaths.

## `@ontrails/regrade`

```text
// Downstream migration reporting and safe rewrites
runRegrade({ root, classes, selection?, collection?, apply?, includeEntries? }) // Result<RegradeReport | null, InternalError>
runVocabularyRegrade({ root, plan, apply?, includeEntries?, preserveInventory? }) // Result<RegradeReport | null, Error>
prepareRegradeRun({ root, classes, identity, ... }) // in-memory classified evaluation
validatePreparedRegradeRun(prepared, currentIdentity) // read-only freshness check
applyPreparedRegradeRun(prepared, currentIdentity) // freshness-checked mutation
prepareVocabularyRegradeRun({ root, plan, identity, ... })
applyPreparedVocabularyRegradeRun(prepared, currentIdentity)
buildRegradeReport({ root, files, skipped, classes, selection?, includeEntries? })
selectRegradeClasses(classes, selection?)
// Legacy transition-record compatibility helpers; prefer the Trails app Regrade plan commands.
vocabularyTransitionRecordPath({ root, run, environment? })
buildVocabularyTransitionRecord({ root, report, environment?, recordPath? })
writeVocabularyTransitionRecord({ root, report, status, environment?, recordPath? })
readVocabularyTransitionRecord(path)
transitionRecordReportWithSummary(report, summary)

// Built-in Warden-backed migration classes
loadWardenTermRewriteClasses(root?)
wardenTermRewriteClasses
createWardenTermRewriteClass(rule)
createTermRewriteClass({ from, to, id?, describe? })

// AST-backed class builders
createAstRewriteClass({ id, describe, shouldScan?, visit })
createAstIdentifierRenameClass({ from, to, id?, describe?, reviewDeclarationTypes? })

// Schemas
regradeReportOutput
vocabularyRegradePlanSchema, vocabularyRegradeRunOutput, vocabularyTransitionRecordSchema
regradeHistoryReceiptSchema, regradeReceiptPlanSchema, regradeFormJudgmentSchema
REGRADE_HISTORY_RECEIPT_SCHEMA_VERSION
literalRegradeTopo, literalRegradeTrail

// Compact receipt serialization, resolution, and content addressing
serializeRegradeHistoryReceipt, resolveRegradeHistoryReceipt
canonicalRegradeJson, regradeReceiptContentHash
regradeReceiptPlanContentHash, regradeClassifiedStateHash
verifyDownstreamPackageSource

// Types
RegradeClass, RegradeClassResult, RegradeReport, RegradeReportEntry
RegradePackageSourceEvidence, RegradePackageSourceExpectation
RegradeReviewDetail, RegradeReviewJudgment, RegradeReviewSpan, RegradeScanTargets, RegradeSelection
RegradeScanDirectoryBucket, RegradeScanExtensionBucket, RegradeScanSummary
VocabularyRegradePlan, VocabularyRunLedger, VocabularyRunReport
VocabularyTransitionRecord, VocabularyTransitionRecordSummary // legacy compatibility types
RegradeFormJudgment, RegradeHistoryReceipt, RegradeReceiptPlan, RegradeReceiptPlanProvenance
ResolvedRegradeHistoryReceipt, ResolvedRegradeHistoryReceiptRun
```

Regrade reports always include full aggregate counts, unknown class IDs, scan statistics, and skip reasons. Git-derived `nested-worktree`, `nested-repository`, and `submodule-boundary` skips come from the shared Source collector before authored scope is applied; the selected root itself remains directly scannable. `regrade audit` carries the same `skippedByReason` counts in each transition summary. Review entries carry structured review details — span, symbol, node kind, matched form, expected target, candidate replacement, signals, preserve cautions, and suggested validation — with a `judgment` field distinguishing unresolved occurrence judgment from completed preserve/rewrite verdicts, populated where the producing class can supply them. Report `entries` default to actionable rewrite and review outcomes; pass `includeEntries: 'all'` to include no-op and skip entries. The `scan` block summarizes matched, scanned, and skipped files, then groups matched files by extension and top-level path segment; vocabulary reports include occurrence counts in those buckets. Vocabulary regrade runs add a `run` block with the authored plan, observed form and occurrence ledger, and completion gate so CLI and MCP callers can see what was applied, modified, skipped, or deferred with an `open` count. Applied rewrites remain in the live run report occurrence ledger with an `applied` verdict so aggregate dispositions and scope-tier totals reconcile after source changes. Each occurrence also carries an `in-scope` or `policy-classified` tier, and the report groups those counts, `historical-by-policy` dispositions, and expected/touched/missing `teachingSurfaces`. `scope.exclude` remains the hard boundary for mechanical noise that is never scanned; `scope.policyClassified` keeps protected path globs scanned and counted while preventing default rewrites. Vocabulary plans may also author `fileRenames: [{ from, to }]`. Preview derives reference closure from that map and scope without writing; apply validates every move, performs all moves first, then makes one bounded reference pass against the final paths. Exact code string literals use the AST engine, prose paths use the vocabulary boundary rules, ambiguous or residual code contexts route to review, and policy-classified references remain unchanged. `run.report.fileRenames` persists old/new paths plus rewritten, preserved, deferred, skipped, and historical counts through CLI, MCP, and consolidated history. The Trails app exposes that lifecycle as Regrade plan commands: `trails regrade plan <from> <to>` writes an active plan under `.trails/regrade/<slug>.json`, `trails regrade plans` lists active, stale, and applied plans, `trails regrade check` proves the saved plan is fresh and gate-green, `trails regrade preview` reruns the plan without writing, and `trails regrade apply` consumes the plan and appends a run entry to the transition's consolidated append-only history file at `.trails/regrade/history/<transition>.json`. `@ontrails/regrade` exposes the canonical v3 `RegradeHistoryReceipt` contract for receipt persistence: each run embeds or content-addresses authored intent and classified form judgments, records exact Git blob transitions plus source, policy, lock, and detail evidence hashes, and carries compact completion facts without duplicating occurrence ledgers or reports. `serializeRegradeHistoryReceipt` emits deterministic bytes, and `resolveRegradeHistoryReceipt` fails closed on malformed paths, stale hashes, broken references, duplicate identities, or contradictory completion evidence without consulting a cache. Application surfaces must cut over their history writer before claiming their histories use this contract. History files are generated evidence — never hand-edit them. A transition is never truly closed — the lifecycle is cyclic between active and history: `trails regrade adjust <transition>` pulls a graduated transition back into an active plan built from the last recorded run's authored intent, preserving the transition's stable id so the re-run's apply appends to the same consolidated history instead of forking it; the graduated history file itself is left untouched by adjust. `trails regrade plan --dry-run` derives and prints the plan artifact without writing it; `trails regrade apply --dry-run` proves the apply path without mutating source or writing history. `trails regrade plan --expand` stages wide-net candidates in the plan's `expansion` section with kind, value, evidence, suggested classification, and status; pending candidates are review inventory and are not applied until adopted into the primary authored plan. Project `trails.config.*` files may provide `regrade.scope` defaults for `include`, `exclude`, and `extensions`; explicit CLI or MCP plan inputs override those defaults. A large regrade can be applied in scoped parts across a PR stack by re-planning the same transition with progressively scoped `--include`/`--exclude` and applying each part — every scoped apply appends its stamped run to the same consolidated history, with no separate coordinating artifact. Class-mode plans accept `--name` to give multi-class transitions a clean transition-name key for the plan and history files instead of a concatenated class-id filename.

Plan, check, preview, apply, and adjust completion results include a `lifecycle` block with total wall-clock duration and ordered completed phases. Human CLI output streams those phases to stderr. JSON and JSONL output keep stderr quiet so machine-readable output and structured error diagnostics remain intact; the lifecycle block carries the same facts instead. MCP returns that block unchanged and sends progress notifications when the request includes a progress token. These observational timings are command-result metadata only: saved plans and v3 history receipts never include them, so timing cannot change receipt hashes or regeneration.

Apply retains its preflight classification in memory and reuses it only after a fail-closed freshness check. The identity uses the receipt vocabulary for plan content, policy/registry, scope, lock state, and tool version, while a separate source-state hash covers exact root-relative paths and raw bytes; class runs also hash the nearest package manifests that provide classification context. Project Warden policy identity resolves the local import graph from each discoverable rule and hashes every project-owned module byte, including underscore-prefixed or outside-`.trails` support modules, so closure-captured rule changes cannot hide behind stable function source. Source additions, removals, edits, unreadable paths, plan edits, registry changes, scope or entry-detail changes, lock changes, and tool-version changes reject the prepared run. The handle is process-local and object-identity-bound: it is never serialized, persisted, or required to regenerate a receipt. Vocabulary apply deliberately reruns its symbol preview before mutation and reevaluates the symbol lane after a prepared prose mutation so offset-based rewrites and rollback snapshots observe the current tree; only the independently fresh prose lane is reused. The post-apply completion scan remains mandatory.

Current consolidated histories use the Regrade-owned v3 receipt contract. Each run records compact authored intent with exact field provenance, classified form judgments, completion facts, exact before/after Git blob identities, source and policy evidence keys, and a project-relative root. Unchanged intent or classified state is hash-referenced to an earlier run in the same file; resolution never depends on a cache. Intent hashes cover both the plan body and its provenance so `regrade adjust` restores authored decisions without promoting derived fields. The serializer emits canonical bytes, repository formatters exclude generated history, and readers fail closed on broken references, hash drift, non-normalized or absolute paths, and embedded/observed path mismatches. The tool selects the generator-owned filename, while `regrade adjust` and graduated `regrade check` select it by the opaque stable transition ID returned by apply. Warden validates an independent narrow projection of these receipts and consumes compact form judgments rather than persisted execution ledgers.

For vocabulary work, `trails regrade plan <from> <to>` treats that pair as a seed rather than a complete hand-authored migration. Its saved `derivation` section deterministically proposes safe and review-only morphology, source-observed compound and public-identifier review candidates, review-only filename moves with reference-closure evidence, namespace occurrence counts, and preserves for matching trail IDs and library exports found in `trails.lock`. Every item records `authored` or `derived` provenance. An incompatible lock fails planning rather than silently removing the live-API safety boundary. The observed run ledger remains separate execution evidence, and `--expand` remains an optional wider discovery pass; neither review inventory nor filename proposals apply until they are explicitly adopted into the plan.

The Trails app history writer persists the canonical v3 receipt contract described above.

For governed classified vocabulary transitions, parser-native source comments and TSDoc are exact review-only entries. Their structured details include source-line context, exact spans, and `SourceComment` or `TSDocComment` node kinds; they never authorize a rewrite and keep lifecycle and audit completion checks open until reviewed. Preserve rules can retain ordinary domain uses, and CLI, JSON, and MCP expose the same inventory.

Class-mode runs can opt into downstream package-source proof with `packageSource`. Select one directly declared `@ontrails/*` package by an exact published version or an exact local tarball locator and SHA-256. Regrade requires the complete normalized regular-file set and bytes under the installed package root to match the selected artifact before loading migration classes, reports the selected version and artifact/content digests, and fails before framework writes on a declaration, version, hash, path-set, or byte mismatch. To keep that comparison portable, artifacts with duplicate, dot-segment, case-equivalent, or Unicode-normalization-equivalent member paths are rejected even when the current filesystem could store them distinctly. Class plans preserve their authored expectation, so plan creation, regeneration, listing, check, preview, adjust, and apply repeat the proof before loading configured migration classes and after class evaluation; apply repeats it again after preparation and before mutation. A tarball path persisted in a plan or receipt must be a normalized root-relative POSIX path, while a direct run may select an external local artifact without persisting that locator. An apply-time expectation may supply proof for a legacy plan without one, but cannot replace a stored expectation. Published proof trusts the configured npm registry; it proves delivered artifact bytes match installed bytes, not publisher identity or package-manager installation history. Omit `packageSource` to preserve ordinary local runs without making a source-verification claim. On CLI, pass the nested value through `--input-json`, for example `--input-json '{"packageSource":{"kind":"published","name":"@ontrails/core","version":"0.2.0"}}'`.

## `@ontrails/config`

```text
// Schema & resolution
defineConfig(options)                // define a config schema with base, profiles, and extensions
appConfig(name, options)             // lower-level config factory without Trails conventions
resolveUserConfig(name, schema, options?) // resolve flags > env > XDG user config > defaults
userConfigPath(name, options?)       // resolve the XDG user config JSON path
writeUserConfig(name, value, options?) // atomically persist owner-only XDG user config

// Trails conventions
findTrailsConfigModulePath(options)  // locate root trails.config.*
findTrailsLocalConfigModulePath(rootDir) // locate root trails.config.local.*
findTrailsProjectRoot(options?)      // walk upward to a project root marker
resolveTrailsProjectRoot(options?)   // explicit root or discovered/fallback root
// @ontrails/config/workspace (build-time source inspection)
readTrailsProjectIdentity(options)   // statically read bounded workspace.apps identity without module execution

// Extensions
env(schema, envVar)                  // bind a schema field to an environment variable
secret(schema)                       // mark a field as sensitive (redacted in output)
deprecated(schema, message)          // mark a field as deprecated with migration guidance

// Resource
configResource                       // resource for resolved config state

// State management
registerConfigState(state)           // register resolved config at bootstrap
getConfigState()                     // read registered config state
clearConfigState()                   // clear global config state (for tests)

// Derivation helpers
deriveConfig(options)                // resolve config values against schema + sources
deriveConfigFields(schema)           // field descriptions from the schema
deriveConfigSecretFields(schema, options?) // declared secret-field metadata, or typed incomplete evidence
deriveConfigProvenance(options)      // provenance by resolved field
deriveConfigEnvExample(schema)       // .env.example content from the schema
deriveConfigExample(schema, format)  // commented example config for TOML / YAML / JSON
deriveConfigJsonSchema(schema, options?) // JSON Schema Draft 2020-12 from the config schema

// Trail definitions
configCheck                          // validate config values against schema
configDescribe                       // describe all schema fields
configInit                           // generate example config files

DefineConfigOptions, TrailsWorkspaceConfig, TrailsWorkspaceAppConfig
ReadTrailsProjectIdentityOptions, ReadTrailsProjectIdentityResult, ResolvedTrailsWorkspaceApp
ConfigState, ConfigFieldMeta, ConfigReport, ConfigFieldReport
ConfigSecretAncestor, ConfigSecretField, ConfigSecretFieldDerivation, DeriveConfigSecretFieldsOptions
```

Pass only trusted, application-owned Zod schemas and ordinary inputs to `deriveConfigSecretFields`. Nothing in the inspected schema, metadata, or options graph may be a Proxy. The helper is not a sandbox or a Proxy detector, and inputs outside this contract are not guaranteed to return typed incompleteness.

Derivation accepts only checks and ancestor shapes known to preserve explicit branch selectors. Unknown checks, value-changing formats, and container refinements return incomplete without being run. Selecting a branch by its declared literal does not validate config values; a refinement can still reject the selector during parsing.

Secret-field derivation uses explicit non-secret discriminant selections and returns only names, paths, sensitivity, local requiredness, and ancestor wrapper facts. Every present non-undefined object catchall, including strict and loose object policies, returns typed incompleteness at the containing object; plain stripped objects remain supported. Callers own effective profile applicability and must treat incomplete results as blocked derivation. Descriptor-safe object inspection is capability-gated: complete derivation is qualified on Zod 4.6.7; exact 4.3.5 imports and typechecks the API but returns incomplete for object inspection. The existing peer range is unchanged. For inputs within this contract, no defaults, getters, refinements, transforms, or resource factories are evaluated. See the [Config fieldguide](../packages/config/README.md#declared-secret-field-metadata).

## `@ontrails/permits`

```text
// Resource
authResource                         // resource for auth adapter lifecycle
                                     // (permit scope enforcement is intrinsic to executeTrail)

// Permits
getPermit(ctx)                       // extract the resolved permit from context
Permit                               // { actors, id, scopes, issuer?, expiresAt?, roles?, tenantId?, admission?, metadata? }
PermitActor                          // { id, issuer?, kind, verified } (Core-owned)
permitSchema                         // complete permit validation derived from Core
derivePermitIdentityKey(permit)      // Result of exact [issuer, id, tenantId ?? null] key; requires issuer
PermitExtractionInput                // surface-agnostic auth input

// Adapters
AuthAdapter                          // interface: authenticate(input) -> Result<Permit | null>
// The root also re-exports JWT adapter names for convenience.
// Prefer the @ontrails/permits/jwt subpath for JWT adapter imports.

// Trail definitions
authVerify                           // verify a bearer token and return a permit

// Governance
validatePermits(trails)              // check trails against permit governance rules
PermitDiagnostic, PermitDiagnosticSeverity
```

### `@ontrails/permits/jwt`

```text
createJwtAdapter(options)            // built-in HS256 JWT adapter
JwtAlgorithm, JwtAdapterOptions
```

## `@ontrails/permits/testing`

```text
createTestPermit(overrides?)         // create a permit for tests
createPermitForTrail(trail)          // create a permit matching a trail's requirements
```

## `@ontrails/observability`

```text
// Log and trace sink contracts
LogLevel, LogRecord, Logger, LogSink, LogFormatter
TraceRecord, TraceContext, TraceSink
ObserveCapabilities, ObserveConfig, ObserveInput

// Sink composition
combine(...sinks)                    // compose log and trace sink contracts

// Built-in sinks and formatters
createConsoleSink(options?)          // write log records to console output
createFileSink(options)              // append log records to a file
createMemorySink(options?)           // bounded in-memory trace sink
createBoundedMemorySink(options?)    // explicit alias for createMemorySink
DEFAULT_MEMORY_SINK_MAX_RECORDS      // default retained trace record cap
createJsonFormatter()                // JSON log formatter
createPrettyFormatter(options?)      // human-readable log formatter
renderTraceTree(records)             // render trace records as a tree

CombinedSink, ConsoleSinkOptions, FileSinkOptions, FileLogSink, FileSinkConfig
MemorySinkOptions, MemoryTraceSink, PrettyFormatterOptions
```

## `@ontrails/logtape`

```text
createLogtapeSink(options?)            // forward Trails records through a real LogTape logger

LogtapeSinkOptions
```

## `@ontrails/pino`

```text
createPinoSink(options?)                // construct or accept a real Pino logger

PinoLogSink, PinoSinkOptions
```

## Intrinsic tracing and developer state

Tracing is intrinsic in `executeTrail`. With a real sink installed, a trail execution writes a root `TraceRecord`, `ctx.trace(label, fn)` writes child spans, typed signal fan-out records `signal.*` lifecycle entries, and activation materializers record `activation.*` boundary entries. With `NOOP_SINK`, `executeTrail` short-circuits the tracing allocation path and `ctx.trace(label, fn)` stays a passthrough.

```text
// Sink registration (from @ontrails/core)
registerTraceSink(sink)              // install a sink for trace records
getTraceSink()                       // get the currently registered sink
clearTraceSink()                     // revert to the default no-op sink
NOOP_SINK                            // stable disabled-tracing sentinel
TRACE_CONTEXT_KEY                    // context extensions key for the active trace context
createTraceRecord(options)           // construct a root or child TraceRecord explicitly

// Activation boundary helpers (from @ontrails/core)
createActivationTraceRecord(name, options?) // construct an activation boundary TraceRecord
writeActivationTraceRecord(name, attrs, status?, category?, parent?) // write an activation boundary TraceRecord

// Signal lifecycle helpers (from @ontrails/core)
createSignalTraceRecord(parent, name, attrs?) // construct a signal lifecycle TraceRecord
writeSignalTraceRecord(ctx, name, attrs, status?, category?) // write a signal lifecycle TraceRecord

// Developer-state tools (from @ontrails/observability/dev)
createDevStore(options?)             // SQLite-backed persistent sink for development
registerTraceStore(store)            // expose a store to tracing query/status trails
getTraceStore(), clearTraceStore()   // read or clear the registered store
registerTracingState(state)          // bootstrap full tracing state
getTracingState(), clearTracingState() // read or clear the full tracing state
toTraceStore(store)                  // read-only TraceStore view that does not own the writable connection
countTraceRecords(db), previewTraceCleanup(db, options?), applyTraceCleanup(db, options?)
withTraceStoreDb(options, run), ensureTraceSchema(db)
DEFAULT_MAX_RECORDS, DEFAULT_MAX_AGE

// Resource & trails
tracingResource                      // resource for tracing state
tracingStatus                        // trail: report tracing state and record count
tracingQuery                         // trail: query execution history with filters

// Context access (inside a trail implementation)
ctx.trace(label, fn)                 // record a nested span around fn
getTraceContext(ctx)                 // get current trace context

// Sampling
shouldSample(intent, config?)        // sampling decision based on intent
DEFAULT_SAMPLING                     // default sampling rates by intent

SamplingConfig, TraceCleanupReport, TraceStore, TracingState, DevStore, DevStoreOptions, DevStoreQueryOptions

// Trace contracts (from @ontrails/core)
TraceRecord, TraceSink, TraceContext, TraceFn
```

Import intrinsic trace contracts from `@ontrails/core` and `createMemorySink()` from `@ontrails/observability`. The developer-state APIs live at `@ontrails/observability/dev`.

For v1, OpenTelemetry trace export lives at `@ontrails/observability/otel`; there is no standalone `@ontrails/otel` package. Use `@ontrails/pino` separately for Pino log forwarding.

## `@ontrails/observability/otel`

`@ontrails/observability/otel` is the v1 OpenTelemetry adapter home. It translates Trails-native `TraceRecord` values outward and does not require an OpenTelemetry SDK runtime dependency.

```text
createOtelAdapter(options)           // create a TraceSink with explicit flush()

OtelAdapterOptions                   // { exporter, batchSize? }
OtelExporter                         // (spans: readonly OtelSpan[]) => void | Promise<void>
OtelSink                             // TraceSink plus flush()
OtelSpan                             // OTel-shaped span record
```

The adapter emits stable `trails.*` attributes for trace identity, lineage, trail IDs, intent, surface, permits, status, timing, signal lifecycle, and activation boundaries. Custom primitive attrs are forwarded only when they are safe and cannot override stable `trails.*` fields. Call `sink.flush()` during shutdown after the app stops accepting work; failed exporter batches remain buffered for retry.

## Reserved

| Name | Intent |
| --- | --- |
| `trailblaze(topo, options?)` | Future hosted runtime; not shipped |
| `trailhead()` | Historical boundary API retired in favor of `surface()` |
| `scout` | Agent-side runtime discovery |
| `validateExample`, `validateCompose` | Contract verification family |
| `generateDocs`, `generateOpenApi`, `generateLlmsTxt` | Build-time doc generation |
| `deriveMocks`, `deriveExamples` | Schema-derived test data |
