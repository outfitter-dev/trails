<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/core` exports

Contracts for typed, agent-ready TypeScript: trails, Result, errors, resources, signals and the topo.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/core) for full types.

## `@ontrails/core`

### `@ontrails/core` functions

| Name | Call | Description |
| --- | --- | --- |
| [`activationSourceDeclarationSignature`](../../../packages/core/src/activation-source-derivation.ts) | `activationSourceDeclarationSignature(source): string` | Return a string that shows whether two source declarations agree. |
| [`activationSourceKey`](../../../packages/core/src/activation-source-derivation.ts) | `activationSourceKey(source): string` | Return the `kind:id` key that identifies an activation source. |
| [`assertNever`](../../../packages/core/src/guards.ts) | `assertNever(value): never` | Exhaustive switch helper. |
| [`assertTrailVersionMarker`](../../../packages/core/src/version-marker.ts) | `assertTrailVersionMarker(marker): void` | Throw `ValidationError` unless a string is a full trail version marker. |
| [`assertUniqueTrailVersionMarkers`](../../../packages/core/src/version-marker.ts) | `assertUniqueTrailVersionMarkers(trailId, markers): void` | Throw `ValidationError` when two versions of a trail share a marker or a marker is malformed. |
| [`attachLateBoundSignalRef`](../../../packages/core/src/signal-ref.ts) | `attachLateBoundSignalRef(signal, ref): Signal<T>` | Return a frozen copy of a signal that carries a late-bound reference. |
| [`brand`](../../../packages/core/src/branded.ts) | `brand(_tag, value): Branded<T, Tag>` | Brand a value. |
| [`buildActivationProvenanceTraceAttrs`](../../../packages/core/src/activation-provenance.ts) | `buildActivationProvenanceTraceAttrs(activation): Readonly<Record<string, unknown>>` | Build the trace attributes that describe an activation. |
| [`buildComposeValidationSchema`](../../../packages/core/src/compose-schema.ts) | `buildComposeValidationSchema(trailDef): z.ZodType \| undefined` | Build the validation schema for a compose-invoked trail. |
| [`canonicalizeTrailVersionMarkerContent`](../../../packages/core/src/version-marker.ts) | `canonicalizeTrailVersionMarkerContent(content): unknown` | Return marker content with object keys sorted, so equal contracts hash the same. |
| [`chunk`](../../../packages/core/src/collections.ts) | `chunk(array, size): T[][]` | Split an array into chunks of at most `size` elements. |
| [`claimNextComposeBatchIndex`](../../../packages/core/src/compose-batch.ts) | `claimNextComposeBatchIndex(nextIndex, calls): number \| undefined` | Claim the next branch index from a shared counter. |
| [`classifySurfaceBinding`](../../../packages/core/src/surface-overlay.ts) | `classifySurfaceBinding(value): SurfaceBindingShape` | Classify a surface binding value by its authored shape. |
| [`clearTraceSink`](../../../packages/core/src/tracing.ts) | `clearTraceSink(): void` | Reset the sink registry back to the default no-op sink. |
| [`cloneSignalWithId`](../../../packages/core/src/signal-ref.ts) | `cloneSignalWithId(signal, id): Signal<T>` | Return a frozen copy of a signal under a new ID. |
| [`collectAttachedTypedLayers`](../../../packages/core/src/layer-field-rendering.ts) | `collectAttachedTypedLayers(graph, trail, surfaceLayers?): readonly AttachedTypedLayer[]` | Collect every typed layer attached to a trail in the same composition order the executor uses (topo → surface → trail). |
| [`composeLayers`](../../../packages/core/src/layer.ts) | `composeLayers(layers, trail, implementation): Implementation<I, O>` | Apply layers outermost-first: layers\[0] wraps layers\[1] wraps ... wraps the base implementation. |
| [`createActivationTraceRecord`](../../../packages/core/src/tracing.ts) | `createActivationTraceRecord(name, options?): TraceRecord` | Create an activation-kind `TraceRecord`. |
| [`createBlobRef`](../../../packages/core/src/blob-ref.ts) | `createBlobRef(options): BlobRef` | Creates a frozen BlobRef. |
| [`createComposeBatchValidationResults`](../../../packages/core/src/compose-batch.ts) | `createComposeBatchValidationResults(calls, error): Result<unknown, Error>[]` | Produce one validation-error result per call, preserving the original call order. |
| [`createLateBoundSignalMarker`](../../../packages/core/src/signal-ref.ts) | `createLateBoundSignalMarker(ref, displayId): string` | Build the placeholder string a trail holds until `topo()` finds the final signal ID. |
| [`createObserveLogger`](../../../packages/core/src/observe.ts) | `createObserveLogger(log, category, metadata): Logger` | Create a logger with fixed metadata from an existing logger or a log sink. |
| [`createResourceLookup`](../../../packages/core/src/resource.ts) | `createResourceLookup(getContext): ResourceLookup` | Create a `ctx.resource(...)` accessor bound to a concrete context snapshot. |
| [`createResources`](../../../packages/core/src/resource-config.ts) | `createResources(trail, ctx, overrides?, configValues?): Promise<Result<ResolvedResourceScope, Error>>` | Resolve all declared resources for a resource-bearing declaration. |
| [`createScheduleRuntime`](../../../packages/core/src/schedule-runtime.ts) | `createScheduleRuntime(graph, options?): ScheduleRuntime` | Create a runtime that runs a topo's trails on their cron schedules. |
| [`createSignalFireSuppressedDiagnostic`](../../../packages/core/src/signal-diagnostics.ts) | `createSignalFireSuppressedDiagnostic(input): SignalFireSuppressedDiagnostic` | Create the diagnostic for a fire stopped by the cycle or depth check. |
| [`createSignalHandlerFailedDiagnostic`](../../../packages/core/src/signal-diagnostics.ts) | `createSignalHandlerFailedDiagnostic(input): SignalHandlerFailedDiagnostic` | Create the diagnostic for a consumer trail that returned an error. |
| [`createSignalHandlerRejectedDiagnostic`](../../../packages/core/src/signal-diagnostics.ts) | `createSignalHandlerRejectedDiagnostic(input): SignalHandlerRejectedDiagnostic` | Create the diagnostic for a consumer trail run that threw. |
| [`createSignalInvalidDiagnostic`](../../../packages/core/src/signal-diagnostics.ts) | `createSignalInvalidDiagnostic(input): SignalInvalidDiagnostic` | Create the diagnostic for a signal payload that failed its schema. |
| [`createSignalPredicateFailedDiagnostic`](../../../packages/core/src/signal-diagnostics.ts) | `createSignalPredicateFailedDiagnostic(input): SignalPredicateFailedDiagnostic` | Create the diagnostic for a `where` predicate that threw an error. |
| [`createSignalTraceRecord`](../../../packages/core/src/tracing.ts) | `createSignalTraceRecord(parent, name, attrs?): TraceRecord` | Build a signal lifecycle record from a parent trace context. |
| [`createSignalUnknownDiagnostic`](../../../packages/core/src/signal-diagnostics.ts) | `createSignalUnknownDiagnostic(input): SignalUnknownDiagnostic` | Create the diagnostic for a fired signal that is not in the topo. |
| [`createSurfaceErrorMapper`](../../../packages/core/src/transport-error-map.ts) | `createSurfaceErrorMapper(mappings): SurfaceErrorMapper<T>` | Build a function that looks up a value for an error by its category. |
| [`createTraceRecord`](../../../packages/core/src/tracing.ts) | `createTraceRecord(options): TraceRecord` | Create a fresh trail-kind `TraceRecord`. |
| [`createTrailContext`](../../../packages/core/src/context.ts) | `createTrailContext(overrides?): TrailContext` | Create a TrailContext with sensible defaults. |
| [`dedupe`](../../../packages/core/src/collections.ts) | `dedupe(array, key?): T[]` | Remove duplicate items. |
| [`deriveActivationSourceFacts`](../../../packages/core/src/activation-source-derivation.ts) | `deriveActivationSourceFacts(source): ActivationSourceFacts` | Derive serializable facts from an activation source, with sorted keys. |
| [`deriveBackoffDelay`](../../../packages/core/src/resilience.ts) | `deriveBackoffDelay(attempt, options?): number` | Compute exponential backoff delay with full jitter. |
| [`deriveCliPath`](../../../packages/core/src/derive.ts) | `deriveCliPath(trailId): string[]` | Derive the canonical ordered CLI path from a trail ID. |
| [`deriveCurrentTrailVersionMarker`](../../../packages/core/src/version-marker.ts) | `deriveCurrentTrailVersionMarker(trail): string` | Derive the marker for a trail's current contract. |
| [`deriveCurrentTrailVersionMarkerContent`](../../../packages/core/src/version-marker.ts) | `deriveCurrentTrailVersionMarkerContent(trail): Readonly<Record<string, unknown>>` | Derive the contract facts that identify a trail's current version. |
| [`deriveDraftReport`](../../../packages/core/src/draft.ts) | `deriveDraftReport(topo): DraftReport` | Report the draft IDs in a topo and every node that depends on one. |
| [`deriveDryRunSupport`](../../../packages/core/src/dry-run.ts) | `deriveDryRunSupport(trail, topo?): DryRunSupport` | Derive whether a trail supports dry run. |
| [`deriveFields`](../../../packages/core/src/derive.ts) | `deriveFields(schema, overrides?): Field[]` | Derive a runtime-agnostic Field\[] from a Zod object schema. |
| [`deriveIdHash`](../../../packages/core/src/branded.ts) | `deriveIdHash(input): string` | Produce a deterministic hex hash from an input string. |
| [`deriveMcpToolName`](../../../packages/core/src/derive.ts) | `deriveMcpToolName(appName, trailId): string` | Convert app name + trail ID to an MCP-safe tool name. |
| [`deriveMcpTrailheadDescription`](../../../packages/core/src/surface-overlay.ts) | `deriveMcpTrailheadDescription(memberIds): string` | Derive the deterministic default description for an MCP grouped entry rendered from the `surfaces` overlay. |
| [`deriveRelativePath`](../../../packages/core/src/workspace.ts) | `deriveRelativePath(filePath, workspaceRoot): string` | Returns the relative path from `workspaceRoot` to `filePath`. |
| [`deriveSafePath`](../../../packages/core/src/path-security.ts) | `deriveSafePath(basePath, ...segments): Result<string, PermissionError>` | Joins multiple path segments, resolves them against `basePath`, and validates the result stays within the base directory. |
| [`deriveShortestUnambiguousTrailVersionMarkerPrefix`](../../../packages/core/src/version-marker.ts) | `deriveShortestUnambiguousTrailVersionMarkerPrefix(marker, markers, minLength?): string` | Derive the shortest marker prefix that matches only one of the given markers. |
| [`deriveStructuredSignalExamples`](../../../packages/core/src/structured-examples.ts) | `deriveStructuredSignalExamples(examples): readonly StructuredSignalExample[] \| undefined` | Derive JSON-safe signal examples from authored payloads. |
| [`deriveStructuredTrailExamples`](../../../packages/core/src/structured-examples.ts) | `deriveStructuredTrailExamples(examples, options?): readonly StructuredTrailExample[] \| undefined` | Derive JSON-safe trail examples from authored examples. |
| [`deriveSupportedTrailVersions`](../../../packages/core/src/trail.ts) | `deriveSupportedTrailVersions(trail): readonly number[]` | Derive the version numbers callers can still request, in ascending order. |
| [`deriveSurfaceTrailVersionDeprecation`](../../../packages/core/src/surface-versioning.ts) | `deriveSurfaceTrailVersionDeprecation(trail, reference): SurfaceTrailVersionDeprecation \| undefined` | Derive the deprecation a surface reports for the version a call selects. |
| [`deriveSurfaceTrailVersionDescription`](../../../packages/core/src/surface-versioning.ts) | `deriveSurfaceTrailVersionDescription(trail): string \| undefined` | Describe the version field of a versioned trail: the live versions, newest first, and what replaces a deprecated one. |
| [`deriveSurfaceTrailVersionRenderings`](../../../packages/core/src/surface-versioning.ts) | `deriveSurfaceTrailVersionRenderings(trail): readonly SurfaceTrailVersionRendering[] \| undefined` | Derive the list of supported versions a surface shows for a trail. |
| [`deriveTrail`](../../../packages/core/src/trails/derive-trail.ts) | `deriveTrail(entity, operation, spec)` | Mechanically derive one CRUD-shaped trail from a entity declaration. |
| [`deriveTrailCliCommandRendering`](../../../packages/core/src/derive.ts) | `deriveTrailCliCommandRendering(trail, options?): TrailCliCommandRendering` | Derive resolved CLI command routes for one trail. |
| [`deriveTrailVersionEntryMarker`](../../../packages/core/src/version-marker.ts) | `deriveTrailVersionEntryMarker(entry): string` | Derive the marker for a historical version entry. |
| [`deriveTrailVersionEntryMarkerContent`](../../../packages/core/src/version-marker.ts) | `deriveTrailVersionEntryMarkerContent(entry): Readonly<Record<string, unknown>>` | Derive the contract facts that identify a historical version entry. |
| [`deriveTrailVersionMarker`](../../../packages/core/src/version-marker.ts) | `deriveTrailVersionMarker(content): string` | Derive a trail version marker by hashing contract content. |
| [`deriveTrailVersionMarkers`](../../../packages/core/src/version-marker.ts) | `deriveTrailVersionMarkers(trail): readonly TrailVersionMarkerRecord[]` | Derive the markers for a trail's current and historical versions, archived ones included. |
| [`deriveTrailsDbPath`](../../../packages/core/src/trails-db.ts) | `deriveTrailsDbPath(options?): string` | Derive the path of the Trails database file for an app root. |
| [`deriveTrailsDir`](../../../packages/core/src/trails-db.ts) | `deriveTrailsDir(options?): string` | Derive the path of the `.trails` directory in an app root. |
| [`deriveTrailsProjectKey`](../../../packages/core/src/trails-db.ts) | `deriveTrailsProjectKey(options?): string` | Derive the directory name that identifies an app root in the per-user Trails state. |
| [`deriveTrailsStateDir`](../../../packages/core/src/trails-db.ts) | `deriveTrailsStateDir(options?): string` | Derive the per-user directory that holds Trails state for an app root. |
| [`deriveTrailsStateHome`](../../../packages/core/src/trails-db.ts) | `deriveTrailsStateHome(options?): string` | Derive the base directory for per-user state. |
| [`describeDryRunBlockers`](../../../packages/core/src/dry-run.ts) | `describeDryRunBlockers(blockers): string` | Say in one line why a trail does not support dry run. |
| [`deserializeError`](../../../packages/core/src/serialization.ts) | `deserializeError(data): TrailsError` | Reconstruct a TrailsError from serialized data. |
| [`drainResources`](../../../packages/core/src/resource-config.ts) | `drainResources(resources, ctx, configValues?): Promise<Result<ResourceDrainReport, Error>>` | Evict cached resource instances and dispose them, dependents first. |
| [`email`](../../../packages/core/src/branded.ts) | `email(value): Result<Email, ValidationError>` | Check that a string has the basic shape of an email address and brand it. |
| [`ensureSubsystemSchema`](../../../packages/core/src/trails-db.ts) | `ensureSubsystemSchema(db, options): void` | Run a subsystem's migration when its stored schema version is behind. |
| [`ensureTrailsWorkspace`](../../../packages/core/src/trails-db.ts) | `ensureTrailsWorkspace(rootDir): void` | Bootstrap the `.trails/` workspace at `rootDir`. |
| [`enterTraceSink`](../../../packages/core/src/tracing.ts) | `enterTraceSink(sink, record, action): Promise<T>` | Run `action` inside the sink's `TraceSink.enter`, when it has one. |
| [`entity`](../../../packages/core/src/entity.ts) | `entity(name, shape, options): Entity<TName, TShape, TIdentity>` | Create an entity definition from a raw Zod object shape. |
| [`escapeRegExp`](../../../packages/core/src/glob.ts) | `escapeRegExp(value): string` | Escape a literal string so it can be embedded safely in a RegExp source. |
| [`executeTrail`](../../../packages/core/src/execute.ts) | `executeTrail(trail, rawInput, options?): Promise<Result<unknown, Error>>` | Run a trail through the full pipeline: validate input, resolve the context, enforce the permit, resolve resources, compose layers, then call the implementation. |
| [`expandCliSurfaceBindings`](../../../packages/core/src/surface-overlay.ts) | `expandCliSurfaceBindings(bindings, trailIds): CliSurfaceBindingAliases \| undefined` | Expand the `surfaces` overlay's `cli` bindings into per-trail CLI alias inputs, validating every binding against the topo's trail ids. |
| [`expandMcpSurfaceBindings`](../../../packages/core/src/surface-overlay.ts) | `expandMcpSurfaceBindings(bindings, trailIds): McpSurfaceBindingExpansion \| undefined` | Expand the `surfaces` overlay's `mcp` bindings against the topo's trail ids, validating every binding. |
| [`filterSurfaceTrails`](../../../packages/core/src/surface-filter.ts) | `filterSurfaceTrails(trails, options?): Trail<unknown, unknown, unknown>[]` | Return the trails that a surface should expose under the given filters. |
| [`findDuplicateResourceId`](../../../packages/core/src/resource.ts) | `findDuplicateResourceId(resources): string \| undefined` | Return the first duplicate resource ID in a collection, if any. |
| [`findWorkspacePackage`](../../../packages/core/src/workspace.ts) | `findWorkspacePackage(rootDir, packageName): WorkspacePackage<Manifest> \| undefined` | Find a workspace package by its package name. |
| [`findWorkspaceRoot`](../../../packages/core/src/workspace.ts) | `findWorkspaceRoot(startDir?): Promise<Result<string, NotFoundError>>` | Walks up from `startDir` (defaults to `process.cwd()`) looking for a `package.json` that contains a `"workspaces"` field. |
| [`forkVersion`](../../../packages/core/src/trail.ts) | `forkVersion(spec): TrailVersionForkEntry` | Author a fork version entry with a implementation typed by the entry's own schemas. |
| [`formatZodIssues`](../../../packages/core/src/validation.ts) | `formatZodIssues(issues): string[]` | Format each ZodIssue as "path: message" (or just "message" for root). |
| [`getActivationProvenance`](../../../packages/core/src/activation-provenance.ts) | `getActivationProvenance(ctx): ActivationProvenance \| undefined` | Return the activation provenance on a context, if it has a valid record. |
| [`getActivationWherePredicate`](../../../packages/core/src/activation-source.ts) | `getActivationWherePredicate(where): ActivationWherePredicate \| undefined` | Return the predicate from either form of a `where` filter. |
| [`getEntityIdMetadata`](../../../packages/core/src/entity.ts) | `getEntityIdMetadata(schema): EntityIdMetadata \| undefined` | Read entity-reference metadata from a schema returned by `entity.id()`. |
| [`getEntityReferences`](../../../packages/core/src/entity.ts) | `getEntityReferences(entity): readonly EntityReference[]` | Inspect an entity schema for fields that reference other entities via `.id()`. |
| [`getLateBoundSignalRef`](../../../packages/core/src/signal-ref.ts) | `getLateBoundSignalRef(signal): LateBoundSignalRef \| undefined` | Return the late-bound reference a signal carries, or `undefined` when it has none. |
| [`getResourceDependencies`](../../../packages/core/src/resource.ts) | `getResourceDependencies(definition): readonly AnyResource[]` | Return the unique upstream resources declared on a resource definition, preserving first-seen declaration order. |
| [`getTopoDiagnostics`](../../../packages/core/src/validate-topo.ts) | `getTopoDiagnostics(error): readonly TopoDiagnostic[]` | Extract structured topo diagnostics from a validation error. |
| [`getTraceContext`](../../../packages/core/src/tracing.ts) | `getTraceContext(ctx): TraceContext \| undefined` | Read trace context from trail context extensions. |
| [`getTraceSink`](../../../packages/core/src/tracing.ts) | `getTraceSink(): TraceSink` | Retrieve the currently registered sink (never undefined). |
| [`getTrailVersionEntryKind`](../../../packages/core/src/trail.ts) | `getTrailVersionEntryKind(entry): TrailVersionEntryKind` | Return `fork` when a version entry has its own implementation, otherwise `revision`. |
| [`getWebhookHeader`](../../../packages/core/src/webhook.ts) | `getWebhookHeader(request, name): string \| undefined` | Read the first value of a webhook request header, ignoring case. |
| [`getWebhookHeaders`](../../../packages/core/src/webhook.ts) | `getWebhookHeaders(request, name): readonly string[]` | Return every value of a webhook request header, ignoring case. |
| [`globToRegExp`](../../../packages/core/src/glob.ts) | `globToRegExp(pattern, config): RegExp` | Convert a glob to a `RegExp` that must match the whole value. |
| [`groupBy`](../../../packages/core/src/collections.ts) | `groupBy(array, key): Record<string, T[]>` | Group items by a string key. |
| [`hasDeprecatedTrailVersionGuidance`](../../../packages/core/src/trail.ts) | `hasDeprecatedTrailVersionGuidance(status): boolean` | Check whether a deprecated status names a successor, migration steps or a note. |
| [`hasProperty`](../../../packages/core/src/guards.ts) | `hasProperty(obj, key): obj is Record<K, unknown>` | Checks that `obj` is an object with the given key present. |
| [`includedByPathScope`](../../../packages/core/src/path-scope.ts) | `includedByPathScope(path, scope?): boolean` | Check whether a path falls within a scope. |
| [`ingest`](../../../packages/core/src/trails/ingest.ts) | `ingest(options): Trail<SchemaValue<TSchema>, void>` | Derive a trail that validates an external payload and fires a signal with it. |
| [`inputOf`](../../../packages/core/src/type-utils.ts) | `inputOf(trail): T['input']` | Get the input Zod schema from a trail, preserving the specific schema type. |
| [`isActivationEntrySpec`](../../../packages/core/src/activation-source.ts) | `isActivationEntrySpec(value): value is ActivationEntrySpec` | Check whether a value is an `on` entry that wraps a source. |
| [`isActivationSource`](../../../packages/core/src/activation-source.ts) | `isActivationSource(value): value is ActivationSource` | Check whether a value looks like an activation source. |
| [`isArchivedTrailVersionEntry`](../../../packages/core/src/trail.ts) | `isArchivedTrailVersionEntry(entry): boolean` | Check whether a version entry is archived. |
| [`isBlobRef`](../../../packages/core/src/blob-ref.ts) | `isBlobRef(value): value is BlobRef` | Type guard for BlobRef-shaped values. |
| [`isDefined`](../../../packages/core/src/guards.ts) | `isDefined(value?): value is T` | Narrows `T \| null \| undefined` to `T`. |
| [`isDeprecatedTrailVersionEntry`](../../../packages/core/src/trail.ts) | `isDeprecatedTrailVersionEntry(entry): boolean` | Check whether a version entry is deprecated. |
| [`isDraftId`](../../../packages/core/src/draft.ts) | `isDraftId(id): boolean` | Check whether an ID starts with the draft prefix. |
| [`isInsideWorkspace`](../../../packages/core/src/workspace.ts) | `isInsideWorkspace(filePath, workspaceRoot): boolean` | Returns `true` if `filePath` is inside `workspaceRoot`. |
| [`isInternalTrail`](../../../packages/core/src/surface-filter.ts) | `isInternalTrail(trail): boolean` | Check whether a trail stays off surfaces unless one names it. |
| [`isKnownActivationSourceKind`](../../../packages/core/src/activation-source.ts) | `isKnownActivationSourceKind(kind): kind is BuiltinActivationSourceKind` | Check whether Trails supports an activation source kind. |
| [`isLiveTrailVersionEntry`](../../../packages/core/src/trail.ts) | `isLiveTrailVersionEntry(entry): boolean` | Check whether a version entry can still be called. |
| [`isLogSink`](../../../packages/core/src/observe.ts) | `isLogSink(value): value is LogSink` | Check whether a value has the `name` and `write` of a `LogSink`. |
| [`isLogger`](../../../packages/core/src/observe.ts) | `isLogger(value): value is Logger` | Check whether a value has the log methods and `child` of a `Logger`. |
| [`isNonEmptyArray`](../../../packages/core/src/collections.ts) | `isNonEmptyArray(array): array is NonEmptyArray<T>` | Narrows a readonly array to a NonEmptyArray. |
| [`isNonEmptyString`](../../../packages/core/src/guards.ts) | `isNonEmptyString(value?): value is string` | Returns true when `value` is a string with length > 0. |
| [`isObserveInput`](../../../packages/core/src/observe.ts) | `isObserveInput(value): value is ObserveInput \| undefined` | Type guard for the `ObserveInput` union. |
| [`isOverlay`](../../../packages/core/src/overlay.ts) | `isOverlay(value): value is Overlay` | Structurally recognize an `Overlay`. |
| [`isPathSafe`](../../../packages/core/src/path-security.ts) | `isPathSafe(basePath, userPath): boolean` | Returns `true` if `userPath` (resolved against `basePath`) stays within `basePath`. |
| [`isPlainObject`](../../../packages/core/src/guards.ts) | `isPlainObject(value): value is Record<string, unknown>` | Returns true when `value` is a plain object (not an array, Date, etc.). |
| [`isResource`](../../../packages/core/src/resource.ts) | `isResource(value): value is AnyResource` | Narrow unknown values to resource definitions during topo discovery. |
| [`isRetryable`](../../../packages/core/src/errors.ts) | `isRetryable(error): boolean` | Returns true if the error is retryable (TrailsError with retryable category). |
| [`isTraceSink`](../../../packages/core/src/observe.ts) | `isTraceSink(value): value is TraceSink` | Check whether a value has the `write` method of a `TraceSink`. |
| [`isTrailAvailableForSurface`](../../../packages/core/src/surface-filter.ts) | `isTrailAvailableForSurface(trail, surface): boolean` | Check the trail's contract restriction before applying surface selections. |
| [`isTrailsError`](../../../packages/core/src/errors.ts) | `isTrailsError(error?): error is TrailsError` | Type guard: narrows unknown to TrailsError |
| [`listWorkspacePackageDirs`](../../../packages/core/src/workspace.ts) | `listWorkspacePackageDirs(rootDir, patterns): readonly string[]` | List package directories matched by workspace patterns. |
| [`listWorkspacePackages`](../../../packages/core/src/workspace.ts) | `listWorkspacePackages(rootDir): readonly WorkspacePackage<Manifest>[]` | List workspace package manifests from a workspace root. |
| [`listWorkspacePatterns`](../../../packages/core/src/workspace.ts) | `listWorkspacePatterns(manifest): readonly string[]` | List workspace patterns from a root package manifest. |
| [`mapSurfaceError`](../../../packages/core/src/transport-error-map.ts) | `mapSurfaceError(surface, error, method?): SurfaceErrorCode` | Return the code a surface reports for an error, such as an exit code or HTTP status. |
| [`matchWebhookPath`](../../../packages/core/src/webhook.ts) | `matchWebhookPath(pattern, path): Readonly<Record<string, string>> \| undefined` | Match a concrete request path against a webhook path pattern. |
| [`matchesAnyGlob`](../../../packages/core/src/glob.ts) | `matchesAnyGlob(value, patterns, config): boolean` | Check whether a value matches at least one glob in a list. |
| [`matchesAnyPathGlob`](../../../packages/core/src/path-scope.ts) | `matchesAnyPathGlob(path, patterns): boolean` | Check whether a path matches at least one path glob in a list. |
| [`matchesAnyTrailIdGlob`](../../../packages/core/src/trail-id-glob.ts) | `matchesAnyTrailIdGlob(id, patterns): boolean` | Check whether a trail ID matches at least one dotted glob pattern. |
| [`matchesGlob`](../../../packages/core/src/glob.ts) | `matchesGlob(value, pattern, config): boolean` | Check whether a value matches a glob. |
| [`matchesPathGlob`](../../../packages/core/src/path-scope.ts) | `matchesPathGlob(path, pattern): boolean` | Check whether a path matches a path glob, after normalizing both. |
| [`matchesTrailIdGlob`](../../../packages/core/src/trail-id-glob.ts) | `matchesTrailIdGlob(id, pattern): boolean` | Check whether a trail ID matches a dotted glob pattern. |
| [`matchesTrailPattern`](../../../packages/core/src/surface-filter.ts) | `matchesTrailPattern(trailId, pattern): boolean` | Check whether a trail ID matches a dotted glob pattern such as `entity.*`. |
| [`matchesTrailSelection`](../../../packages/core/src/surface-filter.ts) | `matchesTrailSelection(trail, options): boolean` | Check a trail against the `exclude`, `include` and `intent` a caller chose, and nothing else. |
| [`nonEmptyString`](../../../packages/core/src/branded.ts) | `nonEmptyString(value): Result<NonEmptyString, ValidationError>` | Check that a string has at least one character and brand it. |
| [`normalizeCliCommandPath`](../../../packages/core/src/derive.ts) | `normalizeCliCommandPath(value, context?): readonly string[]` | Normalize an authored CLI command path. |
| [`normalizeComposeBatchConcurrency`](../../../packages/core/src/compose-batch.ts) | `normalizeComposeBatchConcurrency(options): Result<number \| undefined, Error>` | Validate the `concurrency` option on a batch `ctx.compose()` call. |
| [`normalizeObserve`](../../../packages/core/src/observe.ts) | `normalizeObserve(observe): ObserveConfig \| undefined` | Resolve an `observe` option to its log and trace targets. |
| [`normalizePathScopePath`](../../../packages/core/src/path-scope.ts) | `normalizePathScopePath(value): string` | Convert a path to forward slashes and remove one leading `./`. |
| [`normalizeTrailVersionMarkerPrefix`](../../../packages/core/src/version-marker.ts) | `normalizeTrailVersionMarkerPrefix(prefix): string` | Return a marker prefix in lowercase, or throw `ValidationError` when it is malformed. |
| [`offersDryRun`](../../../packages/core/src/dry-run.ts) | `offersDryRun(trail, topo?): boolean` | Whether a surface offers callers a dry run of this trail. |
| [`openReadTrailsDb`](../../../packages/core/src/trails-db.ts) | `openReadTrailsDb(options?): Database` | Open an existing Trails database in read-only mode. |
| [`openWriteTrailsDb`](../../../packages/core/src/trails-db.ts) | `openWriteTrailsDb(options?): Database` | Open the Trails database for writing, creating the file and its directory if needed. |
| [`outputOf`](../../../packages/core/src/type-utils.ts) | `outputOf(trail): T['output']` | Get the output Zod schema from a trail, if defined, preserving the specific schema type. |
| [`parseLateBoundSignalMarker`](../../../packages/core/src/signal-ref.ts) | `parseLateBoundSignalMarker(value): LateBoundSignalMarker \| null` | Read the token and display ID from a late-bound signal marker string. |
| [`parseTrailIdVersionReference`](../../../packages/core/src/version-resolution.ts) | `parseTrailIdVersionReference(id): Result<ParsedTrailVersionReference, ValidationError>` | Split a reference such as `gear.create@2` into a trail ID and version. |
| [`parseWebhookPathParams`](../../../packages/core/src/webhook.ts) | `parseWebhookPathParams(path): readonly string[]` | Parse the dynamic segment names out of a webhook path pattern. |
| [`passthroughTrace`](../../../packages/core/src/context.ts) | `passthroughTrace(label, fn): Promise<T>` | Default passthrough `trace` used when a context is built outside `executeTrail`. |
| [`positiveInt`](../../../packages/core/src/branded.ts) | `positiveInt(value): Result<PositiveInt, ValidationError>` | Check that a number is an integer above zero and brand it. |
| [`queue`](../../../packages/core/src/queue.ts) | `queue(id, spec): QueueSource<TOutput>`<br>`queue(spec): QueueSource<TOutput>` | Define a queue activation source. |
| [`recordSignalDiagnostic`](../../../packages/core/src/signal-diagnostics.ts) | `recordSignalDiagnostic(ctx, diagnostic): Promise<SignalDiagnosticRecordResult>` | Send a signal diagnostic to the sink on the context, if there is one. |
| [`redactErrorContext`](../../../packages/core/src/error-rendering.ts) | `redactErrorContext(context): Record<string, unknown> \| undefined` | Return a redacted copy of an error's context. |
| [`redactErrorStack`](../../../packages/core/src/error-rendering.ts) | `redactErrorStack(stack): string \| undefined` | Return an error stack with sensitive values redacted. |
| [`redactErrorString`](../../../packages/core/src/error-rendering.ts) | `redactErrorString(value): string` | Return text with values that match the default patterns redacted. |
| [`registerTraceSink`](../../../packages/core/src/tracing.ts) | `registerTraceSink(sink): void` | Register a trace sink globally. |
| [`renderErrorClassSurface`](../../../packages/core/src/transport-error-map.ts) | `renderErrorClassSurface(surface, errorName, method?): ErrorClassSurfaceRendering \| undefined` | Render a known error class name onto a surface without constructing it. |
| [`renderErrorDiagnostics`](../../../packages/core/src/error-rendering.ts) | `renderErrorDiagnostics(error): ErrorDiagnosticsRendering` | Render an error for logs, with its message, context and stack redacted. |
| [`renderJsonRpcError`](../../../packages/core/src/transport-error-map.ts) | `renderJsonRpcError(surface, error, method?): JsonRpcErrorRendering` | Render a protocol error using core codes, public redaction, and taxonomy data. |
| [`renderLayerFieldName`](../../../packages/core/src/layer-field-rendering.ts) | `renderLayerFieldName(_layerName, originalName, renderedName, renamedName, claimedNames, reservedNames): RenderedLayerField` | Apply the deterministic collision rename rule to a single rendered layer field name. |
| [`renderLayerInputField`](../../../packages/core/src/layer-field-rendering.ts) | `renderLayerInputField(layerName, fieldName, claimedNames): RenderedLayerField` | Claim a camel-case layer field for a JSON request, including names shared with the trail or reserved by Trails. |
| [`renderPublicError`](../../../packages/core/src/error-rendering.ts) | `renderPublicError(error): PublicErrorRendering` | Render an error through the shared public redaction policy. |
| [`renderPublicSurfaceError`](../../../packages/core/src/transport-error-map.ts) | `renderPublicSurfaceError(surface, error, method?): SurfaceErrorRendering` | Render an error for a surface with the message that callers should see. |
| [`renderSurfaceError`](../../../packages/core/src/transport-error-map.ts) | `renderSurfaceError(surface, error, method?): SurfaceErrorRendering` | Render an error for a surface with its original message. |
| [`resolveResourceConfig`](../../../packages/core/src/resource-config.ts) | `resolveResourceConfig(declaredResource, configValues?): Result<unknown, Error>` | Validate and resolve a resource's config from the provided configValues map. |
| [`resolveSurfaceOverlayBindings`](../../../packages/core/src/surface-overlay.ts) | `resolveSurfaceOverlayBindings(overlays): SurfaceOverlayBindings \| undefined` | Resolve the `surfaces` bindings from a collection of overlay envelopes. |
| [`resolveTrailVersion`](../../../packages/core/src/version-resolution.ts) | `resolveTrailVersion(trail, reference?): Result<ResolvedTrailVersion, Error>` | Find the trail version that a reference selects, or the current one when it is omitted. |
| [`resolveTrailVersionMarkerPrefix`](../../../packages/core/src/version-marker.ts) | `resolveTrailVersionMarkerPrefix(markers, prefix): TrailVersionMarkerResolution` | Find the one version whose marker starts with a prefix. |
| [`resolveTrailsOverlays`](../../../packages/core/src/overlay.ts) | `resolveTrailsOverlays(moduleExports, sourceLabel): readonly Overlay[] \| undefined` | Read an app module's `trailsOverlays` export as validated overlays. |
| [`resolveTuiSurfaceMetadata`](../../../packages/core/src/surface-overlay.ts) | `resolveTuiSurfaceMetadata(bindings, eligibleTrailIds): TuiSurfaceBindings \| undefined` | Validate and deterministically order TUI metadata for surface-eligible trails. |
| [`resource`](../../../packages/core/src/resource.ts) | `resource(id, spec): Resource<T, z.infer<S>, R>`<br>`resource(id, spec): Resource<T, z.infer<S>>`<br>`resource(id, spec): Resource<T, C, R>` | Create a typed resource definition. |
| [`retry`](../../../packages/core/src/resilience.ts) | `retry(fn, options?): Promise<Result<T, Error>>` | Call an async function again while it returns a retryable error. |
| [`run`](../../../packages/core/src/run.ts) | `run(topo, id, input, options?): Promise<Result<unknown, Error>>` | Execute a trail by ID from a topo without registering it on a surface. |
| [`schedule`](../../../packages/core/src/schedule.ts) | `schedule(id, spec): ScheduleSource<TInput>`<br>`schedule(id, spec): ScheduleSource<ScheduleInputDefault>`<br>`schedule(spec): ScheduleSource<TInput>`<br>`schedule(spec): ScheduleSource<ScheduleInputDefault>` | Define an inert cron activation source. |
| [`securePath`](../../../packages/core/src/path-security.ts) | `securePath(basePath, userPath): Result<string, PermissionError>` | Resolves `userPath` relative to `basePath` and ensures it stays within the base directory. |
| [`serializeError`](../../../packages/core/src/serialization.ts) | `serializeError(error): SerializedError` | Extract structured data from an Error for transport. |
| [`shortId`](../../../packages/core/src/branded.ts) | `shortId(length?): string` | Generate a random alphanumeric ID. |
| [`shouldIncludeTrailForSurface`](../../../packages/core/src/surface-filter.ts) | `shouldIncludeTrailForSurface(trail, options?): boolean` | Check whether a surface should expose a trail under the given filters. |
| [`shouldIncludeWebhookTrail`](../../../packages/core/src/surface-filter.ts) | `shouldIncludeWebhookTrail(trail, options?): boolean` | Check whether an HTTP host should serve the webhooks of a trail. |
| [`shouldPromoteSignalDiagnostic`](../../../packages/core/src/signal-diagnostics.ts) | `shouldPromoteSignalDiagnostic(diagnostic, strictMode?): boolean` | Check whether strict mode promotes a signal diagnostic. |
| [`shouldRetry`](../../../packages/core/src/resilience.ts) | `shouldRetry(error): boolean` | Default retry predicate using the error taxonomy. |
| [`shouldValidateSurfaceTopo`](../../../packages/core/src/surface-derivation.ts) | `shouldValidateSurfaceTopo(options?): boolean` | Check whether a surface should validate its topo. |
| [`signal`](../../../packages/core/src/signal.ts) | `signal(id, spec): Signal<T>`<br>`signal(spec): Signal<T>` | Create a signal definition. |
| [`sortBy`](../../../packages/core/src/collections.ts) | `sortBy(array, key): T[]` | Return a new sorted array based on a key function (ascending). |
| [`stripDefaultWrappers`](../../../packages/core/src/zod-wrappers.ts) | `stripDefaultWrappers(schema): z.ZodType` | Strip `default` wrappers from a Zod type so that partial update schemas do not silently re-materialize defaults. |
| [`stripDefaultsFromShape`](../../../packages/core/src/zod-wrappers.ts) | `stripDefaultsFromShape(schema): Record<string, z.ZodType>` | Apply `stripDefaultWrappers` to every field in a Zod object shape and return the resulting shape record. |
| [`summarizeSignalPayload`](../../../packages/core/src/signal-diagnostics.ts) | `summarizeSignalPayload(payload): SignalPayloadSummary` | Summarize a signal payload by size, digest and shape, without its values. |
| [`surfaceBindingsFromLockOverlays`](../../../packages/core/src/surface-overlay.ts) | `surfaceBindingsFromLockOverlays(overlays): SurfaceOverlayBindings \| undefined` | Read and validate the `surfaces` bindings from a lock's overlays record. |
| [`surfaceOverlay`](../../../packages/core/src/surface-overlay.ts) | `surfaceOverlay(bindings): SurfaceOverlay` | Author the `surfaces` overlay from per-surface bindings. |
| [`toBlobRefDescriptor`](../../../packages/core/src/blob-ref.ts) | `toBlobRefDescriptor(blob): BlobRefDescriptor` | Convert a runtime BlobRef into its schema-aware transport descriptor. |
| [`topo`](../../../packages/core/src/topo.ts) | `topo(nameOrIdentity, ...modulesOrOptions): Topo` | Collect trails, resources, signals and entities from modules into one queryable graph. |
| [`traceContextFromRecord`](../../../packages/core/src/tracing.ts) | `traceContextFromRecord(record): TraceContext` | Use a completed record as the current trace parent for subsequent trail execution. |
| [`trail`](../../../packages/core/src/trail.ts) | `trail(id, spec)`<br>`trail(spec)`<br>`trail(id, spec): SchemaOwnedTrail<TInputSchema, O, TComposeInputSchema>`<br>`trail(spec): SchemaOwnedTrail<TInputSchema, O, TComposeInputSchema>`<br>`trail(id, spec): Trail<I, O, CI>`<br>`trail(spec): Trail<I, O, CI>` | Create a trail definition. |
| [`trailDeclaresInputField`](../../../packages/core/src/input-field.ts) | `trailDeclaresInputField(trail, field, reference?): boolean` | Whether the version of a trail that a call selects declares a top-level input field. |
| [`unbrand`](../../../packages/core/src/branded.ts) | `unbrand(value): T` | Strip the brand and recover the underlying value. |
| [`uuid`](../../../packages/core/src/branded.ts) | `uuid(value): Result<UUID, ValidationError>` | Check that a string is a UUID of version 1 to 7 and brand it. |
| [`validateDraftFreeTopo`](../../../packages/core/src/draft.ts) | `validateDraftFreeTopo(topo): Result<void, ValidationError>` | Reject a topo that has draft IDs or anything that depends on one. |
| [`validateEstablishedTopo`](../../../packages/core/src/validate-established-topo.ts) | `validateEstablishedTopo(topo)` | Validate that a topo is ready for established outputs. |
| [`validateInput`](../../../packages/core/src/validation.ts) | `validateInput(schema, data): Result<T, ValidationError>` | Parse unknown data against a Zod schema, returning a Result. |
| [`validateOutput`](../../../packages/core/src/validation.ts) | `validateOutput(schema, data): Result<T, ValidationError>` | Parse unknown data against a Zod schema, returning a Result suitable for output validation. |
| [`validateQueueSource`](../../../packages/core/src/queue.ts) | `validateQueueSource(source): readonly QueueValidationIssue[]` | Check the queue name and parse settings of a queue source. |
| [`validateScheduleSource`](../../../packages/core/src/schedule.ts) | `validateScheduleSource(source): readonly ScheduleValidationIssue[]` | Check the cron, timezone and input of a schedule source. |
| [`validateSurfaceTopo`](../../../packages/core/src/surface-derivation.ts) | `validateSurfaceTopo(graph, options?): Result<void, Error>` | Validate the topo before a surface renders it, unless the options turn validation off. |
| [`validateTopo`](../../../packages/core/src/validate-topo.ts) | `validateTopo(topo): Result<void, ValidationError>` | Validate the structural integrity of a Topo graph. |
| [`validateWebhookSource`](../../../packages/core/src/webhook.ts) | `validateWebhookSource(source): readonly WebhookValidationIssue[]` | Check the method, path, parse and verify settings of a webhook source. |
| [`verifyWebhookRequest`](../../../packages/core/src/webhook.ts) | `verifyWebhookRequest(source, request, ctx?): Promise<Result<void, Error>>` | Run a webhook source's `verify` hook, or succeed when it has none. |
| [`webhook`](../../../packages/core/src/webhook.ts) | `webhook(id, spec): WebhookSource<TOutput>`<br>`webhook(spec): WebhookSource<TOutput>` | Define an inert HTTP webhook activation source. |
| [`webhookPathPatternsOverlap`](../../../packages/core/src/webhook.ts) | `webhookPathPatternsOverlap(left, right): boolean` | True when two webhook path patterns can both match one concrete path. |
| [`withActivationProvenance`](../../../packages/core/src/activation-provenance.ts) | `withActivationProvenance(ctx, activation): TCtx & { readonly activation: ActivationProvenance }` | Return a copy of a context with activation provenance attached. |
| [`withContextTraceSink`](../../../packages/core/src/tracing.ts) | `withContextTraceSink(ctx, sink): Context` | Give one execution a second sink, for a host that keeps its own copy of what it ran. |
| [`withSurfaceLayerNames`](../../../packages/core/src/surface-derivation.ts) | `withSurfaceLayerNames(surface, layers, ctx?): SurfaceMarkedContext` | Add the surface name and the names of its layers to the context extensions. |
| [`withSurfaceMarker`](../../../packages/core/src/surface-derivation.ts) | `withSurfaceMarker(surface, ctx?): SurfaceMarkedContext` | Add the surface name to the context extensions. |
| [`withTimeout`](../../../packages/core/src/resilience.ts) | `withTimeout(fn, ms, signal?): Promise<Result<T, Error>>` | Run an async Result-returning function with a timeout. |
| [`withTraceCapture`](../../../packages/core/src/tracing.ts) | `withTraceCapture(sink, action): Promise<T>` | Observe records from a single asynchronous operation, alongside host sinks. |
| [`writeActivationTraceRecord`](../../../packages/core/src/tracing.ts) | `writeActivationTraceRecord(name, attrs, status?, errorCategory?, parent?, sink?): Promise<TraceRecord \| undefined>` | Best-effort write for activation boundary records, no-op when tracing is disabled. |
| [`writeSignalTraceRecord`](../../../packages/core/src/tracing.ts) | `writeSignalTraceRecord(ctx, name, attrs, status?, errorCategory?, sink?): Promise<void>` | Best-effort write for signal lifecycle records, no-op when tracing is disabled. |
| [`zodToJsonSchema`](../../../packages/core/src/validation.ts) | `zodToJsonSchema(schema, options?): JsonSchema` | Convert common Zod types to a JSON Schema object. |

### `@ontrails/core` classes

| Name | Description |
| --- | --- |
| [`AlreadyExistsError`](../../../packages/core/src/errors.ts) | Error for creating something that already exists. |
| [`AmbiguousError`](../../../packages/core/src/errors.ts) | Error for a request that matches more than one candidate. |
| [`AssertionError`](../../../packages/core/src/errors.ts) | Error for a broken invariant: a state the code expects never to reach. |
| [`AuthError`](../../../packages/core/src/errors.ts) | Error for a missing, malformed or rejected credential. |
| [`CancelledError`](../../../packages/core/src/errors.ts) | Error for work that was cancelled before it finished. |
| [`ConflictError`](../../../packages/core/src/errors.ts) | Error for a request that the current state does not allow. |
| [`DerivationError`](../../../packages/core/src/errors.ts) | Error for facts that cannot be derived from a contract, file or artifact. |
| [`InternalError`](../../../packages/core/src/errors.ts) | Error for a bug or an unexpected state. |
| [`NetworkError`](../../../packages/core/src/errors.ts) | Error for a connection or upstream service that failed. |
| [`NotFoundError`](../../../packages/core/src/errors.ts) | Error for something that does not exist. |
| [`PermissionError`](../../../packages/core/src/errors.ts) | Error for an action that is not allowed. |
| [`PermitError`](../../../packages/core/src/errors.ts) | Error for a missing scope or a failed credential storage or login step. |
| [`RateLimitError`](../../../packages/core/src/errors.ts) | Error for a caller that has sent too many requests. |
| [`RecoverableCompletionError`](../../../packages/core/src/errors.ts) | Error for a failed shell completion lookup that the caller may suppress. |
| [`RetryExhaustedError`](../../../packages/core/src/errors.ts) | Returned when a detour exhausts all recovery attempts. |
| [`TimeoutError`](../../../packages/core/src/errors.ts) | Error for work that ran past its time limit. |
| [`TrailsError`](../../../packages/core/src/errors.ts) | Base class for Trails errors, with a category and a retry flag. |
| [`ValidationError`](../../../packages/core/src/errors.ts) | Error for input or configuration that breaks its rules. |
| [`VersionNotSupportedError`](../../../packages/core/src/errors.ts) | Error for a version that a trail does not support. |
| [`WorkspaceShiftError`](../../../packages/core/src/errors.ts) | Raised when the observed workspace substrate moves during one run. |

### `@ontrails/core` values

| Name | Kind | Description |
| --- | --- | --- |
| [`ACTIVATION_PROVENANCE_KEY`](../../../packages/core/src/activation-provenance.ts) | `'__trails_activation_provenance'` | Context extension key that holds the current activation provenance. |
| [`AUTH_LOGIN_META_KEY`](../../../packages/core/src/derive.ts) | `'authLogin'` | Metadata key marking trails contributed by the static remote-login factory. |
| [`BLOB_REF_SCHEMA_META_KEY`](../../../packages/core/src/blob-ref.ts) | `'ontrails/blob-ref'` | Metadata key used to recognize BlobRef schemas during JSON Schema derivation. |
| [`DETOUR_MAX_ATTEMPTS_CAP`](../../../packages/core/src/detours.ts) | `5` | Hard upper bound for detour recovery attempts. |
| [`DRAFT_ID_PREFIX`](../../../packages/core/src/draft.ts) | `'_draft.'` | Prefix that marks an ID as draft. |
| [`ENTITY_ID_METADATA`](../../../packages/core/src/entity.ts) | constant | Symbol used to tag branded entity reference schemas at runtime. |
| [`INTERNAL_ERROR_PUBLIC_MESSAGE`](../../../packages/core/src/error-rendering.ts) | `'Internal server error'` | Message callers see in place of an internal error's own message. |
| [`LAYER_FIELD_RESERVED_NAMES`](../../../packages/core/src/layer-field-rendering.ts) | constant | Names that Trails reserves, so a layer field using one is renamed. |
| [`LAYER_FIELD_RESERVED_NAMES_KEBAB`](../../../packages/core/src/layer-field-rendering.ts) | constant | Reserved layer field names in kebab case, for CLI flags. |
| [`LAYER_INPUTS_KEY`](../../../packages/core/src/types.ts) | `'__trails_layer_inputs'` | Context extension key carrying per-layer runtime input. |
| [`NOOP_SINK`](../../../packages/core/src/tracing.ts) | constant | No-op sink installed by default so core never crashes without configuration. |
| [`Result`](../../../packages/core/src/result.ts) | constant | Outcome of an operation, either a success value or an error. |
| [`SIGNAL_DIAGNOSTICS_SINK_KEY`](../../../packages/core/src/signal-diagnostics.ts) | `'__trails_signal_diagnostics_sink'` | Context extension key for the function that receives signal diagnostics. |
| [`SIGNAL_DIAGNOSTICS_STRICT_MODE_KEY`](../../../packages/core/src/signal-diagnostics.ts) | `'__trails_signal_diagnostics_strict_mode'` | Context extension key for the `SignalDiagnosticStrictMode` setting. |
| [`SURFACES_OVERLAY_NAMESPACE`](../../../packages/core/src/surface-overlay.ts) | `'surfaces'` | The well-known lock overlay namespace owned by app-authored surface bindings. |
| [`SURFACE_KEY`](../../../packages/core/src/types.ts) | `'__trails_surface'` | Context extension key for the invoking surface name. |
| [`SURFACE_LAYER_NAMES_KEY`](../../../packages/core/src/types.ts) | `'__trails_surface_layer_names'` | Context extension key for the layer names attached by the invoking surface. |
| [`TRACE_CONTEXT_KEY`](../../../packages/core/src/tracing.ts) | `'__trace_context'` | Key used to store trace context in `ctx.extensions`. |
| [`TRAIL_VERSION_MARKER_LENGTH`](../../../packages/core/src/version-marker.ts) | `16` | Number of hexadecimal characters in a full trail version marker. |
| [`TRAIL_VERSION_MARKER_MIN_PREFIX_LENGTH`](../../../packages/core/src/version-marker.ts) | `4` | Fewest characters accepted when a version is requested by marker prefix. |
| [`WORKSPACE_GITIGNORE_CONTENT`](../../../packages/core/src/trails-db.ts) | `''` | Legacy no-op compatibility export. |
| [`WORKSPACE_GITIGNORE_LINES`](../../../packages/core/src/trails-db.ts) | constant | Legacy no-op compatibility export. |
| [`activationSourceKinds`](../../../packages/core/src/activation-source.ts) | constant | Activation source kinds that Trails supports. |
| [`basePermitSchema`](../../../packages/core/src/permits.ts) | Zod schema | Schema that checks the shape of a `BasePermit`. |
| [`blobRefDescriptorSchema`](../../../packages/core/src/blob-ref.ts) | Zod schema | Public descriptor schema emitted to transport clients instead of raw bytes. |
| [`blobRefJsonSchema`](../../../packages/core/src/blob-ref.ts) | constant | Canonical JSON Schema for BlobRef descriptors across derived surfaces. |
| [`blobRefSchema`](../../../packages/core/src/blob-ref.ts) | Zod schema | Zod schema for runtime BlobRef values with metadata for descriptor derivation. |
| [`codesByCategory`](../../../packages/core/src/errors.ts) | constant | Exit code, HTTP status and JSON-RPC code for every error category. |
| [`errorCategories`](../../../packages/core/src/errors.ts) | constant | Every error category, in the order the taxonomy lists them. |
| [`errorClasses`](../../../packages/core/src/errors.ts) | constant | Authored registry of concrete TrailsError classes. |
| [`exitCodeMap`](../../../packages/core/src/errors.ts) | constant | Deprecated: Prefer `codesByCategory[category].exit`. |
| [`intentValues`](../../../packages/core/src/trail.ts) | constant | Intent describes what a trail does to the world. |
| [`jsonRpcCodeMap`](../../../packages/core/src/errors.ts) | constant | Deprecated: Prefer `codesByCategory[category].jsonRpc`. |
| [`pathScopeSchema`](../../../packages/core/src/path-scope.ts) | Zod schema | Schema for a `PathScope`, which rejects unknown keys. |
| [`permitActorSchema`](../../../packages/core/src/permits.ts) | Zod schema | Validate actor shape without inferring its namespace or provenance. |
| [`permitAdmissionSchema`](../../../packages/core/src/permits.ts) | Zod schema | Validate admission evidence without inferring it from other permit facts. |
| [`resultAccessorNames`](../../../packages/core/src/result.ts) | constant | Names of the accessors found on `Ok` or `Err`. |
| [`retryableMap`](../../../packages/core/src/errors.ts) | constant | Whether errors in each category can be retried by default. |
| [`signalDiagnosticDefinitions`](../../../packages/core/src/signal-diagnostics.ts) | constant | Category, level and description for each signal diagnostic code. |
| [`statusCodeMap`](../../../packages/core/src/errors.ts) | constant | Deprecated: Prefer `codesByCategory[category].http`. |
| [`surfaceErrorCodeOverrides`](../../../packages/core/src/errors.ts) | constant | Protocol-mandated codes override the category default only for that method. |
| [`surfaceErrorMap`](../../../packages/core/src/transport-error-map.ts) | constant | Error codes for each surface, keyed by error category. |
| [`surfaceErrorRegistry`](../../../packages/core/src/transport-error-map.ts) | constant | Error codes and a lookup function for each surface. |
| [`surfaceNames`](../../../packages/core/src/transport-error-map.ts) | constant | Names of the surfaces that map error categories to codes. |
| [`surfaceOverlayBindingsSchema`](../../../packages/core/src/surface-overlay.ts) | Zod schema | Schema for the `surfaces` overlay payload. |
| [`tracePermitSchema`](../../../packages/core/src/tracing.ts) | Zod schema | Stored trace identity, including retained records with unknown actor evidence. |
| [`webhookMethods`](../../../packages/core/src/webhook.ts) | constant | HTTP methods that a webhook source can listen for. |

### `@ontrails/core` types

| Name | Description |
| --- | --- |
| [`ActivationEntry`](../../../packages/core/src/activation-source.ts) | An `on` entry after `trail()` has resolved its source to an object. |
| [`ActivationEntrySpec`](../../../packages/core/src/activation-source.ts) | An `on` entry that adds metadata or a `where` filter to a source. |
| [`ActivationProvenance`](../../../packages/core/src/activation-provenance.ts) | Record of which source activated a trail run and the fire it belongs to. |
| [`ActivationProvenanceCarrier`](../../../packages/core/src/activation-provenance.ts) | Context fields that `getActivationProvenance` reads. |
| [`ActivationProvenanceSource`](../../../packages/core/src/activation-provenance.ts) | The source that activated a trail run, as recorded in its provenance. |
| [`ActivationSource`](../../../packages/core/src/activation-source.ts) | Declaration of something that can activate a trail, such as a schedule. |
| [`ActivationSourceFacts`](../../../packages/core/src/activation-source-derivation.ts) | Serializable facts about an activation source, including its key. |
| [`ActivationSourceId`](../../../packages/core/src/activation-source.ts) | ID of a source that delivers work, such as a schedule, webhook or queue. |
| [`ActivationSourceKind`](../../../packages/core/src/activation-source.ts) | Kind name on an activation source. |
| [`ActivationSourceMeta`](../../../packages/core/src/activation-source.ts) | Metadata an author attaches to an activation source or an `on` entry. |
| [`ActivationSourceRef`](../../../packages/core/src/activation-source.ts) | Reference to a source in `on`: a signal ID, a signal or a source object. |
| [`ActivationTraceRecordName`](../../../packages/core/src/tracing.ts) | Activation boundary records emitted by runtime materializers. |
| [`ActivationWhere`](../../../packages/core/src/activation-source.ts) | Object form of a `where` filter, with a predicate and optional examples. |
| [`ActivationWhereExample`](../../../packages/core/src/activation-source.ts) | Sample payload or input for a `where` filter, and whether it should pass. |
| [`ActivationWherePredicate`](../../../packages/core/src/activation-source.ts) | Function that decides from the source payload whether to run the trail. |
| [`ActivationWhereSpec`](../../../packages/core/src/activation-source.ts) | A `where` filter, written as a predicate or as an object that holds one. |
| [`AnyEntity`](../../../packages/core/src/entity.ts) | Existential type for heterogeneous entity collections. |
| [`AnyResource`](../../../packages/core/src/resource.ts) | Existential type for heterogeneous resource collections. |
| [`AnySignal`](../../../packages/core/src/signal.ts) | Existential type for heterogeneous signal collections |
| [`AnyTrail`](../../../packages/core/src/trail.ts) | A trail with any input and output types, for collections that mix trails. |
| [`AtLeastOne`](../../../packages/core/src/collections.ts) | Require at least one property from T. |
| [`AttachedLayerScope`](../../../packages/core/src/layer-field-rendering.ts) | Source of a typed layer attached to a trail. |
| [`AttachedTypedLayer`](../../../packages/core/src/layer-field-rendering.ts) | Layer with an `input` schema and the scope where it is attached. |
| [`BasePermit`](../../../packages/core/src/permits.ts) | Permit evidence available on TrailContext; absence of issuer/expiry is unknown. |
| [`BaseSurfaceOptions`](../../../packages/core/src/surface-derivation.ts) | Options shared by surfaces: trail selection, topo validation and resource config values. |
| [`BlobRef`](../../../packages/core/src/blob-ref.ts) | Immutable reference to a blob of binary data. |
| [`BlobRefDescriptor`](../../../packages/core/src/blob-ref.ts) | Schema-derived metadata for a BlobRef value. |
| [`Branded`](../../../packages/core/src/branded.ts) | Attach a phantom tag to a base type. |
| [`BuiltinActivationSourceKind`](../../../packages/core/src/activation-source.ts) | One of the activation source kinds that Trails supports. |
| [`CliCommandAliasInput`](../../../packages/core/src/derive.ts) | Authored CLI command alias shape. |
| [`CliCommandPathInput`](../../../packages/core/src/derive.ts) | Authored CLI command path shape. |
| [`CliCommandRoute`](../../../packages/core/src/derive.ts) | A resolved command path accepted by a CLI surface for one trail. |
| [`CliCommandRouteKind`](../../../packages/core/src/derive.ts) | Whether a resolved CLI command route is canonical or an alias. |
| [`CliCommandRouteSource`](../../../packages/core/src/derive.ts) | Source that produced a resolved CLI command route. |
| [`CliSurfaceBindingAliases`](../../../packages/core/src/surface-overlay.ts) | Per-trail CLI alias inputs expanded from the `surfaces` overlay's `cli` bindings: trail id to the absolute command paths that alias it. |
| [`ComposeBatchOptions`](../../../packages/core/src/types.ts) | Runtime options for batch `ctx.compose([...])` calls. |
| [`ComposeFn`](../../../packages/core/src/types.ts) | Invoke another trail — used for trail composition. |
| [`ComposeInput`](../../../packages/core/src/type-utils.ts) | Extract the compose-callable input type from a trail. |
| [`ComposeOptions`](../../../packages/core/src/types.ts) | Runtime options for a single `ctx.compose(trail, input, options)` call. |
| [`CreateSignalFireSuppressedDiagnosticInput`](../../../packages/core/src/signal-diagnostics.ts) | Input for `createSignalFireSuppressedDiagnostic`. |
| [`CreateSignalHandlerDiagnosticInput`](../../../packages/core/src/signal-diagnostics.ts) | Input for diagnostics about a consumer trail or its `where` predicate. |
| [`CreateSignalInvalidDiagnosticInput`](../../../packages/core/src/signal-diagnostics.ts) | Input for `createSignalInvalidDiagnostic`. |
| [`DeepPartial`](../../../packages/core/src/collections.ts) | Recursively make every property optional. |
| [`DeriveTrailCliCommandOptions`](../../../packages/core/src/derive.ts) | Extra aliases and shortcut settings for `deriveTrailCliCommandRendering`. |
| [`DeriveTrailDeleteOutput`](../../../packages/core/src/trails/derive-trail.ts) | What a derived `delete` answers. |
| [`DeriveTrailInput`](../../../packages/core/src/trails/derive-trail.ts) | Input shape derived for one operation against one entity. |
| [`DeriveTrailOperation`](../../../packages/core/src/trails/derive-trail.ts) | CRUD-shaped operations the base trail derivation helper understands. |
| [`DeriveTrailOutput`](../../../packages/core/src/trails/derive-trail.ts) | Output shape derived for one operation against one entity. |
| [`DeriveTrailSpec`](../../../packages/core/src/trails/derive-trail.ts) | Extra authored data accepted by `deriveTrail()` in addition to the operation-derived contract pieces. |
| [`Detour`](../../../packages/core/src/types.ts) | A recovery path that activates when a trail's implementation fails with a matching error. |
| [`DetourAttempt`](../../../packages/core/src/types.ts) | Context passed to a detour's recover function on each attempt. |
| [`DiagnosticBase`](../../../packages/core/src/diagnostics.ts) | Fields shared by diagnostics that report a failed check. |
| [`DiagnosticSeverity`](../../../packages/core/src/diagnostics.ts) | Whether a diagnostic fails the check or only warns. |
| [`DraftDependency`](../../../packages/core/src/draft.ts) | Reference from one topo node to another that can carry draft state. |
| [`DraftDependencyKind`](../../../packages/core/src/draft.ts) | How one topo node refers to another in a `DraftDependency`. |
| [`DraftDiagnostic`](../../../packages/core/src/draft.ts) | Finding that a topo node is draft or depends on draft state. |
| [`DraftFinding`](../../../packages/core/src/draft.ts) | Deprecated: Use `DraftDiagnostic`. |
| [`DraftReport`](../../../packages/core/src/draft.ts) | Draft IDs in a topo, the nodes they affect and the resulting findings. |
| [`DryRunBlocker`](../../../packages/core/src/dry-run.ts) | One reason a trail does not support dry run. |
| [`DryRunInstance`](../../../packages/core/src/resource.ts) | A stand-in instance used for one dry run. |
| [`DryRunSupport`](../../../packages/core/src/dry-run.ts) | Whether a trail supports dry run, and where the answer came from. |
| [`DynamicErrorClassRegistryEntry`](../../../packages/core/src/errors.ts) | Entry in `errorClasses` for a class that copies a wrapped error's category. |
| [`Email`](../../../packages/core/src/branded.ts) | String that `email()` has checked. |
| [`EnsureSubsystemSchemaOptions`](../../../packages/core/src/trails-db.ts) | Schema version and migration for one subsystem's tables in the Trails database. |
| [`Entity`](../../../packages/core/src/entity.ts) | A first-class domain object with schema, identity metadata, and examples. |
| [`EntityIdBrand`](../../../packages/core/src/entity.ts) | Type-level brand name applied to an entity's identity schema. |
| [`EntityIdMetadata`](../../../packages/core/src/entity.ts) | Runtime metadata attached to schemas returned from `entity.id()`. |
| [`EntityIdSchema`](../../../packages/core/src/entity.ts) | An entity identity schema branded for one entity and tagged with runtime metadata so the topo layer can recognize declared references later on. |
| [`EntityIdValue`](../../../packages/core/src/entity.ts) | Output value of a branded entity identity schema. |
| [`EntityOptions`](../../../packages/core/src/entity.ts) | Runtime options for an entity declaration. |
| [`EntityReference`](../../../packages/core/src/entity.ts) | A structural entity reference declared by another entity field schema. |
| [`ErrorCategory`](../../../packages/core/src/errors.ts) | Category that decides an error's exit code, HTTP status and JSON-RPC code. |
| [`ErrorCategoryCodes`](../../../packages/core/src/errors.ts) | Exit code, HTTP status and JSON-RPC code for one error category. |
| [`ErrorClassConstructor`](../../../packages/core/src/errors.ts) | Constructor of a `TrailsError` subclass. |
| [`ErrorClassRegistryEntry`](../../../packages/core/src/errors.ts) | Entry in `errorClasses`, with a class and its category and retry flag. |
| [`ErrorClassSurfaceRendering`](../../../packages/core/src/transport-error-map.ts) | Code, category and retry advice that a surface reports for a known error class. |
| [`ErrorDiagnosticsRendering`](../../../packages/core/src/error-rendering.ts) | Redacted error details for logs, including the stack and context. |
| [`ExecuteTrailOptions`](../../../packages/core/src/execute.ts) | Options for executeTrail. |
| [`Field`](../../../packages/core/src/derive.ts) | A runtime-agnostic field descriptor derived from a Zod schema. |
| [`FieldOverride`](../../../packages/core/src/derive.ts) | Per-field overrides supplied by trail authors. |
| [`FireFn`](../../../packages/core/src/types.ts) | Emit a signal — used for signal-driven activation. |
| [`FixedErrorClassRegistryEntry`](../../../packages/core/src/errors.ts) | Entry in `errorClasses` for a class whose category is always the same. |
| [`GlobConfig`](../../../packages/core/src/glob.ts) | Separator that `*` and `?` do not cross when matching a glob. |
| [`Implementation`](../../../packages/core/src/types.ts) | Trail implementation — sync or async. |
| [`ImplementationInput`](../../../packages/core/src/trail.ts) | The input type received by a trail's implementation function. |
| [`IngestOptions`](../../../packages/core/src/trails/ingest.ts) | Options for `ingest`, including the payload schema, the signal to fire and an optional transform. |
| [`IngestTransform`](../../../packages/core/src/trails/ingest.ts) | Converts a validated external payload into the payload of the signal to fire. |
| [`Intent`](../../../packages/core/src/trail.ts) | What a trail does to the world: `read`, `write` or `destroy`. |
| [`JsonRpcErrorData`](../../../packages/core/src/transport-error-map.ts) | The taxonomy data carried inside a JSON-RPC error response. |
| [`JsonRpcErrorRendering`](../../../packages/core/src/transport-error-map.ts) | A public JSON-RPC error body, without the request's id or envelope. |
| [`LateBoundSignalMarker`](../../../packages/core/src/signal-ref.ts) | Token and display ID read back from a late-bound signal marker string. |
| [`LateBoundSignalRef`](../../../packages/core/src/signal-ref.ts) | Token that links a store-derived signal to its final ID, known once a resource binds the store. |
| [`Layer`](../../../packages/core/src/layer.ts) | Wraps a trail implementation with behavior that runs around it. |
| [`LayerFieldRenameReason`](../../../packages/core/src/layer-field-rendering.ts) | Reason a layer field was renamed during rendering. |
| [`LayerFieldRendering`](../../../packages/core/src/layer-field-rendering.ts) | Outcome of rendering a single layer field's name. |
| [`LayerInputSchema`](../../../packages/core/src/layer.ts) | A composable, named layer that wraps implementations. |
| [`LogFormatter`](../../../packages/core/src/types.ts) | Turns a log record into the text a sink writes. |
| [`LogLevel`](../../../packages/core/src/types.ts) | Severity of a log record, or `silent` for records that should not be written. |
| [`LogRecord`](../../../packages/core/src/types.ts) | One log entry, with its level, category, message, metadata and time. |
| [`LogSink`](../../../packages/core/src/types.ts) | Destination that receives log records, with an optional `flush`. |
| [`Logger`](../../../packages/core/src/types.ts) | Minimal logger interface — implementations can bridge to any logging library |
| [`McpSurfaceBindingExpansion`](../../../packages/core/src/surface-overlay.ts) | The expanded shape of the `surfaces` overlay's `mcp` bindings. |
| [`NonEmptyArray`](../../../packages/core/src/collections.ts) | A tuple with at least one element. |
| [`NonEmptyString`](../../../packages/core/src/branded.ts) | String that `nonEmptyString()` has checked. |
| [`ObserveCapabilities`](../../../packages/core/src/observe.ts) | Which records a sink says it accepts: logs, traces or both. |
| [`ObserveConfig`](../../../packages/core/src/observe.ts) | Targets that receive an app's logs and traces. |
| [`ObserveInput`](../../../packages/core/src/observe.ts) | Forms accepted by the `observe` option of `topo()`. |
| [`Overlay`](../../../packages/core/src/overlay.ts) | One adapter-owned or app-authored namespaced fact overlay for `trails.lock`. |
| [`OverlayEnvelopeLike`](../../../packages/core/src/surface-overlay.ts) | The minimal structural shape of an overlay envelope the surface-overlay consumption helpers can inspect. |
| [`OverlayProvenance`](../../../packages/core/src/surface-overlay.ts) | Who authored an overlay envelope. |
| [`ParsedTrailVersionReference`](../../../packages/core/src/version-resolution.ts) | A trail ID and the version requested with it, if any. |
| [`PathScope`](../../../packages/core/src/path-scope.ts) | Path globs to include and exclude, and the file extensions to keep. |
| [`PermitActor`](../../../packages/core/src/permits.ts) | Identity and provenance of an acting party, current actor first in a chain. |
| [`PermitAdmission`](../../../packages/core/src/permits.ts) | Admission evidence: which door a permit came through and who vouched. |
| [`PermitAdmissionKind`](../../../packages/core/src/permits.ts) | How a permit was admitted to the pipeline; stamped by the shared reconciliation. |
| [`PermitRequirement`](../../../packages/core/src/types.ts) | Permit requirement declared on a trail spec. |
| [`PositiveInt`](../../../packages/core/src/branded.ts) | Number that `positiveInt()` has checked. |
| [`Prettify`](../../../packages/core/src/collections.ts) | Flatten an intersection into a single object type for better IDE display. |
| [`ProgressCallback`](../../../packages/core/src/types.ts) | Callback for reporting progress from long-running trails |
| [`ProgressEvent`](../../../packages/core/src/types.ts) | Structured progress event emitted during trail execution |
| [`PublicErrorRendering`](../../../packages/core/src/error-rendering.ts) | Error fields for callers, without the context or stack. |
| [`QueueSource`](../../../packages/core/src/queue.ts) | Activation source that runs a trail for messages on a queue. |
| [`QueueSpec`](../../../packages/core/src/queue.ts) | Settings for an activation source made with `queue()`. |
| [`QueueValidationIssue`](../../../packages/core/src/queue.ts) | Problem with the queue name or `parse` setting of a queue source. |
| [`RenamedLayerFieldRendering`](../../../packages/core/src/layer-field-rendering.ts) | Layer field that was renamed because its name was reserved or taken. |
| [`RenderedLayerField`](../../../packages/core/src/layer-field-rendering.ts) | Name a surface publishes for a layer field, and the field it sets. |
| [`ResolvedResourceMap`](../../../packages/core/src/resource.ts) | Map a declared `resources` dependency record to its resolved runtime instances. |
| [`ResolvedResourceScope`](../../../packages/core/src/resource-config.ts) | Resolved trail context plus lease release for resources used by the run. |
| [`ResolvedTrailVersion`](../../../packages/core/src/version-resolution.ts) | The trail version that a request selects: the current one, a fork or a revision. |
| [`Resource`](../../../packages/core/src/resource.ts) | A typed resource definition. |
| [`ResourceAccess`](../../../packages/core/src/resource.ts) | What an instance can do to the world behind a resource. |
| [`ResourceConfigValues`](../../../packages/core/src/resource-config.ts) | Config values for resources, keyed by resource ID. |
| [`ResourceContext`](../../../packages/core/src/resource.ts) | Stable process-scoped fields available when constructing a resource. |
| [`ResourceDependencyMap`](../../../packages/core/src/resource.ts) | Map of upstream resource dependencies declared on a resource. |
| [`ResourceDrainReport`](../../../packages/core/src/resource-config.ts) | Outcome from draining cached resource singletons. |
| [`ResourceLookup`](../../../packages/core/src/types.ts) | Resolve a resource instance from the current trail context. |
| [`ResourceOutput`](../../../packages/core/src/resource.ts) | Extract the resolved runtime instance type from a `Resource` definition. |
| [`ResourceOverrideMap`](../../../packages/core/src/resource.ts) | Explicit runtime overrides keyed by resource ID. |
| [`ResourceSpec`](../../../packages/core/src/resource.ts) | Everything needed to describe a resource before a factory is introduced. |
| [`ResourceUnmockable`](../../../packages/core/src/resource.ts) | Explicit marker for resources that intentionally cannot provide a mock. |
| [`Result`](../../../packages/core/src/result.ts) | Outcome of an operation, either a success value or an error. |
| [`ResultAccessorName`](../../../packages/core/src/result.ts) | Name of a property or method found on a `Result`. |
| [`RetryOptions`](../../../packages/core/src/resilience.ts) | Attempt limit, backoff and cancellation settings for `retry`. |
| [`RuleDiagnosticBase`](../../../packages/core/src/diagnostics.ts) | Fields shared by diagnostics that name the rule they came from. |
| [`RunOptions`](../../../packages/core/src/run.ts) | Options forwarded to `executeTrail` from `run`. |
| [`ScanTargets`](../../../packages/core/src/path-scope.ts) | Path globs to exclude from a scan and the file extensions to keep. |
| [`ScheduleCronFactory`](../../../packages/core/src/schedule-runtime.ts) | Function that registers a callback for a cron expression, like `Bun.cron`. |
| [`ScheduleCronHandler`](../../../packages/core/src/schedule-runtime.ts) | Callback that a cron factory runs on each tick. |
| [`ScheduleCronJob`](../../../packages/core/src/schedule-runtime.ts) | Registered cron job that the schedule runtime can stop. |
| [`ScheduleCronOptions`](../../../packages/core/src/schedule-runtime.ts) | Schedule settings that a cron factory applies to one job. |
| [`ScheduleRuntime`](../../../packages/core/src/schedule-runtime.ts) | Controls for starting, stopping and checking a topo's schedules. |
| [`ScheduleRuntimeLogger`](../../../packages/core/src/schedule-runtime.ts) | Logger methods that a schedule runtime uses to report problems. |
| [`ScheduleRuntimeOptions`](../../../packages/core/src/schedule-runtime.ts) | Cron, logging and execution options for `createScheduleRuntime`. |
| [`ScheduleRuntimeRegistrationReport`](../../../packages/core/src/schedule-runtime.ts) | Schedule source and the trail it runs, as reported at start and stop. |
| [`ScheduleRuntimeRunRecord`](../../../packages/core/src/schedule-runtime.ts) | Outcome of one tick for one trail, as passed to `onRun`. |
| [`ScheduleRuntimeRunStatus`](../../../packages/core/src/schedule-runtime.ts) | Whether a scheduled run failed, succeeded or was skipped. |
| [`ScheduleRuntimeSkipReason`](../../../packages/core/src/schedule-runtime.ts) | Why a tick did not run its trail. |
| [`ScheduleRuntimeStartReport`](../../../packages/core/src/schedule-runtime.ts) | Schedules registered by `start()`, with any warnings. |
| [`ScheduleRuntimeState`](../../../packages/core/src/schedule-runtime.ts) | Current state of a schedule runtime. |
| [`ScheduleRuntimeStopReport`](../../../packages/core/src/schedule-runtime.ts) | Schedules stopped, runs awaited and resources drained by `stop()`. |
| [`ScheduleRuntimeWarning`](../../../packages/core/src/schedule-runtime.ts) | Warning about a schedule that was registered but may not run as authored. |
| [`ScheduleRuntimeWarningCode`](../../../packages/core/src/schedule-runtime.ts) | Code that identifies a schedule runtime warning. |
| [`ScheduleSource`](../../../packages/core/src/schedule.ts) | Activation source that runs a trail on a cron schedule. |
| [`ScheduleSpec`](../../../packages/core/src/schedule.ts) | Settings for an activation source made with `schedule()`. |
| [`ScheduleValidationIssue`](../../../packages/core/src/schedule.ts) | Problem with the cron, input or timezone of a schedule source. |
| [`SerializedError`](../../../packages/core/src/serialization.ts) | Plain-object form of an error, as returned by `serializeError`. |
| [`Signal`](../../../packages/core/src/signal.ts) | A named event payload schema that trails can fire and activate on. |
| [`SignalDiagnostic`](../../../packages/core/src/signal-diagnostics.ts) | Any diagnostic that firing a signal can produce. |
| [`SignalDiagnosticCategory`](../../../packages/core/src/signal-diagnostics.ts) | Broad area that a signal diagnostic code belongs to. |
| [`SignalDiagnosticCause`](../../../packages/core/src/signal-diagnostics.ts) | Name and message of the error behind a signal diagnostic. |
| [`SignalDiagnosticCode`](../../../packages/core/src/signal-diagnostics.ts) | Code that identifies what went wrong with a signal. |
| [`SignalDiagnosticCommonInput`](../../../packages/core/src/signal-diagnostics.ts) | Input fields shared by the signal diagnostic creators. |
| [`SignalDiagnosticContext`](../../../packages/core/src/signal-diagnostics.ts) | Context fields that `recordSignalDiagnostic` reads. |
| [`SignalDiagnosticLevel`](../../../packages/core/src/signal-diagnostics.ts) | Severity of a signal diagnostic. |
| [`SignalDiagnosticOrigin`](../../../packages/core/src/signal-diagnostics.ts) | Stage of signal delivery where a diagnostic was created. |
| [`SignalDiagnosticPathSegment`](../../../packages/core/src/signal-diagnostics.ts) | Object key or array index in the path of a schema issue. |
| [`SignalDiagnosticRecordResult`](../../../packages/core/src/signal-diagnostics.ts) | Whether a signal diagnostic reached its sink and whether it was promoted. |
| [`SignalDiagnosticSchemaIssue`](../../../packages/core/src/signal-diagnostics.ts) | Schema problem found in a signal payload. |
| [`SignalDiagnosticSink`](../../../packages/core/src/signal-diagnostics.ts) | Function that receives each signal diagnostic. |
| [`SignalDiagnosticSourceLocation`](../../../packages/core/src/signal-diagnostics.ts) | File position that a signal diagnostic can point to. |
| [`SignalDiagnosticStrictMode`](../../../packages/core/src/signal-diagnostics.ts) | Setting that chooses which signal diagnostics are promoted to log warnings. |
| [`SignalFireSuppressedDiagnostic`](../../../packages/core/src/signal-diagnostics.ts) | Diagnostic for a fire stopped by the cycle check or the depth limit. |
| [`SignalHandlerFailedDiagnostic`](../../../packages/core/src/signal-diagnostics.ts) | Diagnostic for a consumer trail that returned an error. |
| [`SignalHandlerRejectedDiagnostic`](../../../packages/core/src/signal-diagnostics.ts) | Diagnostic for a consumer trail run that threw instead of returning a `Result`. |
| [`SignalInvalidDiagnostic`](../../../packages/core/src/signal-diagnostics.ts) | Diagnostic for a signal payload that failed its schema. |
| [`SignalPayloadShape`](../../../packages/core/src/signal-diagnostics.ts) | Type of a signal payload, with arrays and null kept distinct. |
| [`SignalPayloadSummary`](../../../packages/core/src/signal-diagnostics.ts) | Size, digest and shape of a signal payload, without its values. |
| [`SignalPredicateFailedDiagnostic`](../../../packages/core/src/signal-diagnostics.ts) | Diagnostic for a consumer trail's `where` predicate that threw an error. |
| [`SignalSpec`](../../../packages/core/src/signal.ts) | Payload schema and descriptive fields passed to `signal()`. |
| [`SignalTraceRecordName`](../../../packages/core/src/tracing.ts) | Signal lifecycle records emitted by the typed signal runtime. |
| [`SignalUnknownDiagnostic`](../../../packages/core/src/signal-diagnostics.ts) | Diagnostic for a fired signal that is not in the topo. |
| [`StructuredSignalExample`](../../../packages/core/src/structured-examples.ts) | A signal example payload in JSON form, tagged with its source. |
| [`StructuredSignalExampleProvenance`](../../../packages/core/src/structured-examples.ts) | Where a structured signal example was authored. |
| [`StructuredTrailExample`](../../../packages/core/src/structured-examples.ts) | A trail example in JSON form, for lock files, tools and clients to read. |
| [`StructuredTrailExampleKind`](../../../packages/core/src/structured-examples.ts) | Whether a trail example shows a successful result or an expected error. |
| [`StructuredTrailExampleProvenance`](../../../packages/core/src/structured-examples.ts) | Whether a trail example came from the trail itself or from a version entry. |
| [`StructuredTrailExampleSignalAssertion`](../../../packages/core/src/structured-examples.ts) | A signal that a trail example expects to fire, in JSON form. |
| [`SurfaceBindingRef`](../../../packages/core/src/surface-overlay.ts) | One trail selector inside a surface binding: an exact trail id (`'gear.list'`) or a dotted trail-id glob (`'snippet.*'`). |
| [`SurfaceBindingShape`](../../../packages/core/src/surface-overlay.ts) | The classified shape of one surface binding value. |
| [`SurfaceBindingValue`](../../../packages/core/src/surface-overlay.ts) | The authored value of one surface binding. |
| [`SurfaceBindings`](../../../packages/core/src/surface-overlay.ts) | Named bindings for one surface: binding name to trail selector(s). |
| [`SurfaceConfigValues`](../../../packages/core/src/surface-derivation.ts) | Config values for resources, keyed by resource ID. |
| [`SurfaceErrorCode`](../../../packages/core/src/transport-error-map.ts) | Union of every surface-specific error code emitted by `surfaceErrorMap`. |
| [`SurfaceErrorMapper`](../../../packages/core/src/transport-error-map.ts) | Returns the surface-specific value for a `TrailsError`. |
| [`SurfaceErrorMappings`](../../../packages/core/src/transport-error-map.ts) | One surface-specific value for every error category. |
| [`SurfaceErrorMethod`](../../../packages/core/src/transport-error-map.ts) | Protocol methods with a core-owned surface code override. |
| [`SurfaceErrorRendering`](../../../packages/core/src/transport-error-map.ts) | An error as a surface reports it, with its code, message, category and retry advice. |
| [`SurfaceFilterOptions`](../../../packages/core/src/surface-filter.ts) | Trail selection filters plus the surface they apply to. |
| [`SurfaceMarkedContext`](../../../packages/core/src/surface-derivation.ts) | Partial trail context whose `extensions` record the invoking surface. |
| [`SurfaceName`](../../../packages/core/src/transport-error-map.ts) | Name of a surface that maps error categories to codes. |
| [`SurfaceOverlay`](../../../packages/core/src/surface-overlay.ts) | The app-authored `surfaces` overlay envelope. |
| [`SurfaceOverlayBindings`](../../../packages/core/src/surface-overlay.ts) | The full `surfaces` overlay payload: named bindings for CLI and MCP, and exact renderer-neutral presentation metadata for TUI trails. |
| [`SurfaceSelectionOptions`](../../../packages/core/src/surface-derivation.ts) | Filters that choose which trails a surface exposes, by ID pattern and intent. |
| [`SurfaceTrailVersionDeprecation`](../../../packages/core/src/surface-versioning.ts) | What a surface tells a caller that ran a deprecated trail version: which version ran, and the guidance its author recorded. |
| [`SurfaceTrailVersionRendering`](../../../packages/core/src/surface-versioning.ts) | A supported trail version as a surface lists it, with its marker and lifecycle status. |
| [`SurfaceValidationOptions`](../../../packages/core/src/surface-derivation.ts) | Option that turns topo validation on or off for a surface. |
| [`Topo`](../../../packages/core/src/topo.ts) | An assembled app: `get`, `has`, `list`, `ids` and `count` cover its trails, entities and resources have forms such as `getResource`, and `listSignals` lists its signals. |
| [`TopoDiagnostic`](../../../packages/core/src/validate-topo.ts) | A problem found while validating a topo, with the rule it breaks. |
| [`TopoDiagnosticCode`](../../../packages/core/src/validate-topo.ts) | Stable codes that automation can match on instead of message text. |
| [`TopoIdentity`](../../../packages/core/src/topo.ts) | Name, version and description of an app, accepted by `topo()` in place of a plain name. |
| [`TopoIssue`](../../../packages/core/src/validate-topo.ts) | Deprecated: Use `TopoDiagnostic`. |
| [`TopoMissingReference`](../../../packages/core/src/validate-topo.ts) | Stable machine-readable payload for dangling topo references. |
| [`TopoOptions`](../../../packages/core/src/observe.ts) | Observability and layer options for `topo()`. |
| [`TopoReferenceKind`](../../../packages/core/src/validate-topo.ts) | Kind of reference that points to something missing from the topo. |
| [`TopoReferenceOwnerKind`](../../../packages/core/src/validate-topo.ts) | Kind of topo member that declares a missing reference. |
| [`TraceContext`](../../../packages/core/src/tracing.ts) | Trace context carried through trail execution via `ctx.extensions`. |
| [`TraceFn`](../../../packages/core/src/types.ts) | Wrap the execution of `fn` in a child trace span. |
| [`TraceRecord`](../../../packages/core/src/tracing.ts) | Evidence of a single trail execution, manual span, activation boundary, or signal lifecycle point. |
| [`TraceSink`](../../../packages/core/src/tracing.ts) | Minimal shape a tracing sink must satisfy. |
| [`Trail`](../../../packages/core/src/trail.ts) | A fully-defined trail — the unit of work in the Trails system |
| [`TrailCliCommandRendering`](../../../packages/core/src/derive.ts) | Resolved CLI rendering for one trail. |
| [`TrailCliRendering`](../../../packages/core/src/derive.ts) | Trail-authored CLI rendering metadata. |
| [`TrailContext`](../../../packages/core/src/types.ts) | Runtime context threaded through every trail execution |
| [`TrailContextInit`](../../../packages/core/src/types.ts) | Input shape used to seed a runtime TrailContext before resolution. |
| [`TrailExample`](../../../packages/core/src/trail.ts) | A named example for documentation and testing. |
| [`TrailExampleSignalAssertion`](../../../packages/core/src/trail.ts) | A signal that a trail example expects to fire, with optional payload checks. |
| [`TrailInput`](../../../packages/core/src/type-utils.ts) | Extract the input type from a Trail. |
| [`TrailOutput`](../../../packages/core/src/type-utils.ts) | Extract the output type from a Trail. |
| [`TrailResult`](../../../packages/core/src/type-utils.ts) | Extracts the full `Result<Output, Error>` type from a trail definition. |
| [`TrailSpec`](../../../packages/core/src/trail.ts) | Everything needed to define a trail with `trail()`, apart from its ID. |
| [`TrailSurfaceName`](../../../packages/core/src/trail.ts) | Name of a surface that a trail can be restricted to through `allowedSurfaces`. |
| [`TrailVersionArchivedStatus`](../../../packages/core/src/trail.ts) | Status of a trail version that can no longer be called. |
| [`TrailVersionDeprecatedStatus`](../../../packages/core/src/trail.ts) | Status of a trail version that still runs but should be replaced, with guidance for callers. |
| [`TrailVersionEntry`](../../../packages/core/src/trail.ts) | A historical trail version, authored as either a revision or a fork. |
| [`TrailVersionEntryKind`](../../../packages/core/src/trail.ts) | Whether a version entry runs the current implementation or its own. |
| [`TrailVersionForkEntry`](../../../packages/core/src/trail.ts) | A historical trail version that keeps its own implementation. |
| [`TrailVersionForkSpec`](../../../packages/core/src/trail.ts) | Spec for `forkVersion`: a fork entry whose implementation signature is owned by the entry's own schemas instead of falling back to `unknown`. |
| [`TrailVersionMarkerBinding`](../../../packages/core/src/version-marker.ts) | A trail version number paired with its marker. |
| [`TrailVersionMarkerRecord`](../../../packages/core/src/version-marker.ts) | A version marker with its version's kind and whether callers can still request it. |
| [`TrailVersionMarkerResolution`](../../../packages/core/src/version-marker.ts) | The version that a marker prefix matched, with the normalized prefix. |
| [`TrailVersionReference`](../../../packages/core/src/version-resolution.ts) | A requested trail version, given as a version number or a marker prefix. |
| [`TrailVersionRevisionEntry`](../../../packages/core/src/trail.ts) | A historical trail version that runs through the current implementation. |
| [`TrailVersionStatus`](../../../packages/core/src/trail.ts) | Shared lifecycle metadata for historical version entries. |
| [`TrailVersionTranspose`](../../../packages/core/src/trail.ts) | Conversions between a historical version's input and output and the current ones. |
| [`TrailVersionTransposeInput`](../../../packages/core/src/trail.ts) | Converts a historical version's input to the current input. |
| [`TrailVersionTransposeOutput`](../../../packages/core/src/trail.ts) | Converts the current output to a historical version's output. |
| [`TrailVersions`](../../../packages/core/src/trail.ts) | Historical versions of a trail, keyed by version number. |
| [`TrailVisibility`](../../../packages/core/src/trail.ts) | Whether surfaces expose a trail by default. |
| [`TrailsDbLocationOptions`](../../../packages/core/src/trails-db.ts) | Options that decide where Trails keeps its database and state. |
| [`TuiSurfaceBindings`](../../../packages/core/src/surface-overlay.ts) | Exact trail IDs mapped to renderer-neutral TUI presentation metadata. |
| [`TuiSurfaceMetadata`](../../../packages/core/src/surface-overlay.ts) | Renderer-neutral presentation metadata for one trail on a TUI surface. |
| [`UUID`](../../../packages/core/src/branded.ts) | String that `uuid()` has checked. |
| [`VersionContract`](../../../packages/core/src/trail.ts) | Contract pair represented by a version entry. |
| [`VersionEntry`](../../../packages/core/src/trail.ts) | Shared base for version entries. |
| [`WebhookMethod`](../../../packages/core/src/webhook.ts) | HTTP method that a webhook source can listen for. |
| [`WebhookMethodInput`](../../../packages/core/src/webhook.ts) | HTTP method accepted by `webhook()`, in upper or lower case. |
| [`WebhookSource`](../../../packages/core/src/webhook.ts) | An activation source that runs trails when an HTTP request arrives at its path. |
| [`WebhookSpec`](../../../packages/core/src/webhook.ts) | Options for `webhook()`, such as the path, payload parsing and verification. |
| [`WebhookValidationIssue`](../../../packages/core/src/webhook.ts) | A problem with one setting of a webhook source. |
| [`WebhookVerify`](../../../packages/core/src/webhook.ts) | Verification callback for inbound webhook requests. |
| [`WebhookVerifyHeaders`](../../../packages/core/src/webhook.ts) | Request headers passed to webhook verification, each with one or more values. |
| [`WebhookVerifyRequest`](../../../packages/core/src/webhook.ts) | The raw request that a webhook's `verify` callback checks. |
| [`WorkspacePackage`](../../../packages/core/src/workspace.ts) | A package found in a workspace, with its manifest and location. |
| [`WorkspaceRootManifest`](../../../packages/core/src/workspace.ts) | The part of a root `package.json` that lists workspace packages. |

## `@ontrails/core/patterns`

### `@ontrails/core/patterns` functions

| Name | Call | Description |
| --- | --- | --- |
| [`bulkOutput`](../../../packages/core/src/patterns/bulk.ts) | `bulkOutput(itemSchema)` | Bulk operation output wrapper for a given item schema. |
| [`changeOutput`](../../../packages/core/src/patterns/change.ts) | `changeOutput(schema)` | Before/after change output for a given schema. |
| [`dateRangeFields`](../../../packages/core/src/patterns/date-range.ts) | `dateRangeFields()` | Optional since/until date-range fields. |
| [`paginatedOutput`](../../../packages/core/src/patterns/pagination.ts) | `paginatedOutput(itemSchema)` | Paginated output wrapper for a given item schema. |
| [`paginationFields`](../../../packages/core/src/patterns/pagination.ts) | `paginationFields()` | Common pagination input fields. |
| [`progressFields`](../../../packages/core/src/patterns/progress.ts) | `progressFields()` | Progress tracking fields. |
| [`sortFields`](../../../packages/core/src/patterns/sorting.ts) | `sortFields(allowedFields)` | Sort fields constrained to a set of allowed column names. |
| [`statusFields`](../../../packages/core/src/patterns/status.ts) | `statusFields()` | Standard workflow status field. |
| [`timestampFields`](../../../packages/core/src/patterns/timestamps.ts) | `timestampFields()` | Standard createdAt / updatedAt fields. |

## `@ontrails/core/redaction`

### `@ontrails/core/redaction` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createRedactor`](../../../packages/core/src/redaction/redactor.ts) | `createRedactor(config?): Redactor` | Create a redactor for strings and objects. |

### `@ontrails/core/redaction` values

| Name | Kind | Description |
| --- | --- | --- |
| [`DEFAULT_PATTERNS`](../../../packages/core/src/redaction/patterns.ts) | constant | Patterns `createRedactor` applies to strings unless given others. |
| [`DEFAULT_SENSITIVE_KEYS`](../../../packages/core/src/redaction/patterns.ts) | constant | Object keys whose values `createRedactor` replaces unless given others. |

### `@ontrails/core/redaction` types

| Name | Description |
| --- | --- |
| [`Redactor`](../../../packages/core/src/redaction/redactor.ts) | Methods that replace sensitive values in strings and objects. |
| [`RedactorConfig`](../../../packages/core/src/redaction/redactor.ts) | Patterns, sensitive keys and replacement text for `createRedactor`. |

## `@ontrails/core/store`

### `@ontrails/core/store` types

| Name | Description |
| --- | --- |
| [`StoreAccessorProtocol`](../../../packages/core/src/store/accessor-protocol.ts) | Structural accessor protocol used by `deriveTrail()` to synthesize default implementations for standard CRUD operations without depending on `@ontrails/store`. |
| [`StoreAccessorRecord`](../../../packages/core/src/store/accessor-protocol.ts) | Record shape returned by a resource's `from(ctx)` call, keyed by accessor name. |

## `@ontrails/core/trails`

### `@ontrails/core/trails` functions

| Name | Call | Description |
| --- | --- | --- |
| [`deriveTrail`](../../../packages/core/src/trails/derive-trail.ts) | `deriveTrail(entity, operation, spec)` | Mechanically derive one CRUD-shaped trail from a entity declaration. |
| [`ingest`](../../../packages/core/src/trails/ingest.ts) | `ingest(options): Trail<SchemaValue<TSchema>, void>` | Derive a trail that validates an external payload and fires a signal with it. |

### `@ontrails/core/trails` types

| Name | Description |
| --- | --- |
| [`DeriveTrailDeleteOutput`](../../../packages/core/src/trails/derive-trail.ts) | What a derived `delete` answers. |
| [`DeriveTrailInput`](../../../packages/core/src/trails/derive-trail.ts) | Input shape derived for one operation against one entity. |
| [`DeriveTrailOperation`](../../../packages/core/src/trails/derive-trail.ts) | CRUD-shaped operations the base trail derivation helper understands. |
| [`DeriveTrailOutput`](../../../packages/core/src/trails/derive-trail.ts) | Output shape derived for one operation against one entity. |
| [`DeriveTrailSpec`](../../../packages/core/src/trails/derive-trail.ts) | Extra authored data accepted by `deriveTrail()` in addition to the operation-derived contract pieces. |
| [`IngestOptions`](../../../packages/core/src/trails/ingest.ts) | Options for `ingest`, including the payload schema, the signal to fire and an optional transform. |
| [`IngestTransform`](../../../packages/core/src/trails/ingest.ts) | Converts a validated external payload into the payload of the signal to fire. |
