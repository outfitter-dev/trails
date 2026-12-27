<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/observability` exports

Log and trace sinks for Trails, with trace rendering, local trace queries (`/dev`) and OpenTelemetry export (`/otel`).

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/observability) for full types.

## `@ontrails/observability`

### `@ontrails/observability` functions

| Name | Call | Description |
| --- | --- | --- |
| [`combine`](../../../packages/observability/src/combine.ts) | `combine(...sinks): CombinedSink` | Compose multiple observability sinks into one fan-out sink. |
| [`createBoundedMemorySink`](../../../packages/observability/src/memory.ts) | `createBoundedMemorySink(options?): MemoryTraceSink` | The same function as `createMemorySink`, under an explicit name. |
| [`createConsoleSink`](../../../packages/observability/src/sinks.ts) | `createConsoleSink(options?): LogSink` | Create a log sink that writes records to console methods by level. |
| [`createFileSink`](../../../packages/observability/src/sinks.ts) | `createFileSink(path, options?): FileLogSink`<br>`createFileSink(options): FileLogSink` | Create an append-only log sink backed by `Bun.file().writer()`. |
| [`createJsonFormatter`](../../../packages/observability/src/formatters.ts) | `createJsonFormatter(): LogFormatter` | Format log records as newline-delimited JSON objects. |
| [`createMemorySink`](../../../packages/observability/src/memory.ts) | `createMemorySink(options?): MemoryTraceSink` | Bounded in-memory trace sink for tests, dogfood tooling, and local trace rendering. |
| [`createPrettyFormatter`](../../../packages/observability/src/formatters.ts) | `createPrettyFormatter(options?): LogFormatter` | Format log records for human-readable local output. |
| [`renderTraceTree`](../../../packages/observability/src/renderer.ts) | `renderTraceTree(records): string` | Render a flat array of trace records as a tree string. |

### `@ontrails/observability` values

| Name | Kind | Description |
| --- | --- | --- |
| [`DEFAULT_MEMORY_SINK_MAX_RECORDS`](../../../packages/observability/src/memory.ts) | `1000` | Trace records a memory sink keeps when `maxRecords` is not set. |

### `@ontrails/observability` types

| Name | Description |
| --- | --- |
| [`CombinedSink`](../../../packages/observability/src/combine.ts) | Sink that sends each record to every member sink that accepts its kind. |
| [`ConsoleSinkOptions`](../../../packages/observability/src/sinks.ts) | Options for `createConsoleSink`: record format and output stream. |
| [`FileLogSink`](../../../packages/observability/src/sinks.ts) | Log sink that writes to a file and must be closed when finished. |
| [`FileSinkConfig`](../../../packages/observability/src/sinks.ts) | Options for `createFileSink` with the file path included. |
| [`FileSinkOptions`](../../../packages/observability/src/sinks.ts) | Options for `createFileSink` when the path is a separate argument. |
| [`LogFormatter`](../../../packages/core/src/types.ts) | Turns a log record into the text a sink writes. |
| [`LogLevel`](../../../packages/core/src/types.ts) | Severity of a log record, or `silent` for records that should not be written. |
| [`LogRecord`](../../../packages/core/src/types.ts) | One log entry, with its level, category, message, metadata and time. |
| [`LogSink`](../../../packages/core/src/types.ts) | Destination that receives log records, with an optional `flush`. |
| [`Logger`](../../../packages/core/src/types.ts) | Minimal logger interface — implementations can bridge to any logging library |
| [`MemorySinkOptions`](../../../packages/observability/src/memory.ts) | Options for `createMemorySink`: how many trace records to keep. |
| [`MemoryTraceSink`](../../../packages/observability/src/memory.ts) | Trace sink that keeps recent records in memory so you can read them back. |
| [`ObserveCapabilities`](../../../packages/core/src/observe.ts) | Which records a sink says it accepts: logs, traces or both. |
| [`ObserveConfig`](../../../packages/core/src/observe.ts) | Targets that receive an app's logs and traces. |
| [`ObserveInput`](../../../packages/core/src/observe.ts) | Forms accepted by the `observe` option of `topo()`. |
| [`PrettyFormatterOptions`](../../../packages/observability/src/formatters.ts) | Options for `createPrettyFormatter`: timestamps and colors. |
| [`TraceContext`](../../../packages/core/src/tracing.ts) | Trace context carried through trail execution via `ctx.extensions`. |
| [`TraceRecord`](../../../packages/core/src/tracing.ts) | Evidence of a single trail execution, manual span, activation boundary, or signal lifecycle point. |
| [`TraceSink`](../../../packages/core/src/tracing.ts) | Minimal shape a tracing sink must satisfy. |

## `@ontrails/observability/dev`

### `@ontrails/observability/dev` functions

| Name | Call | Description |
| --- | --- | --- |
| [`applyTraceCleanup`](../../../packages/observability/src/dev/internal/dev-state.ts) | `applyTraceCleanup(db, options?): TraceCleanupReport` | Delete trace records that are too old or exceed the record limit. |
| [`clearTraceStore`](../../../packages/observability/src/dev/tracing-state.ts) | `clearTraceStore(): void` | Clear the registered store. |
| [`clearTracingState`](../../../packages/observability/src/dev/tracing-state.ts) | `clearTracingState(): void` | Clear registered state. |
| [`countTraceRecords`](../../../packages/observability/src/dev/internal/dev-state.ts) | `countTraceRecords(db): number` | Count the trace records in a dev store database. |
| [`createDevStore`](../../../packages/observability/src/dev/store.ts) | `createDevStore(options?): DevStore` | Create a SQLite-backed dev store for persisting track records. |
| [`ensureTraceSchema`](../../../packages/observability/src/dev/internal/dev-state.ts) | `ensureTraceSchema(db): void` | Create or upgrade the trace table in a dev store database. |
| [`getTraceStore`](../../../packages/observability/src/dev/tracing-state.ts) | `getTraceStore(): TraceStore \| undefined` | Retrieve the currently registered trace store, if any. |
| [`getTracingState`](../../../packages/observability/src/dev/tracing-state.ts) | `getTracingState(): TracingState \| undefined` | Read the registered telemetry state. |
| [`previewTraceCleanup`](../../../packages/observability/src/dev/internal/dev-state.ts) | `previewTraceCleanup(db, options?): TraceCleanupReport` | Report what `applyTraceCleanup` would remove, without deleting anything. |
| [`registerTraceStore`](../../../packages/observability/src/dev/tracing-state.ts) | `registerTraceStore(s): void` | Register a trace store instance for use by the tracing.query trail. |
| [`registerTracingState`](../../../packages/observability/src/dev/tracing-state.ts) | `registerTracingState(s): void` | Register telemetry state at bootstrap. |
| [`shouldSample`](../../../packages/observability/src/dev/sampling.ts) | `shouldSample(intent, config?): boolean` | Decide whether to sample a trace based on intent. |
| [`toTraceStore`](../../../packages/observability/src/dev/store.ts) | `toTraceStore(store): TraceStore` | Read-only view of a TraceStore. |
| [`withTraceStoreDb`](../../../packages/observability/src/dev/internal/dev-state.ts) | `withTraceStoreDb(options, run): T` | Open the dev store database, pass it to a function, then close it. |

### `@ontrails/observability/dev` values

| Name | Kind | Description |
| --- | --- | --- |
| [`DEFAULT_MAX_AGE`](../../../packages/observability/src/dev/internal/dev-state.ts) | constant | Maximum age of a stored trace record, in milliseconds, unless `maxAge` is set. |
| [`DEFAULT_MAX_RECORDS`](../../../packages/observability/src/dev/internal/dev-state.ts) | `10000` | Number of trace records the dev store keeps unless `maxRecords` is set. |
| [`DEFAULT_SAMPLING`](../../../packages/observability/src/dev/sampling.ts) | constant | Default sampling rates: 5% reads, 100% writes and destroys. |
| [`tracingQuery`](../../../packages/observability/src/dev/trails/tracing-query.ts) | trail | Query execution history from the tracing dev store. |
| [`tracingResource`](../../../packages/observability/src/dev/tracing-resource.ts) | resource | Telemetry query resource. |
| [`tracingStatus`](../../../packages/observability/src/dev/trails/tracing-status.ts) | trail | Reports the current status of the tracing telemetry subsystem. |

### `@ontrails/observability/dev` types

| Name | Description |
| --- | --- |
| [`DevStore`](../../../packages/observability/src/dev/store.ts) | SQLite-backed dev store for persisting and querying track records. |
| [`DevStoreOptions`](../../../packages/observability/src/dev/store.ts) | Configuration for the SQLite dev store. |
| [`DevStoreQueryOptions`](../../../packages/observability/src/dev/store.ts) | Query options for filtering stored track records. |
| [`SamplingConfig`](../../../packages/observability/src/dev/sampling.ts) | Intent-based sampling rate configuration. |
| [`TraceCleanupReport`](../../../packages/observability/src/dev/internal/dev-state.ts) | Trace record counts from a cleanup: removed by age, by count, and remaining. |
| [`TraceStore`](../../../packages/observability/src/dev/store.ts) | Read-only query surface over persisted track records. |
| [`TracingState`](../../../packages/observability/src/dev/tracing-state.ts) | Full telemetry subsystem state carried by tracingResource. |

## `@ontrails/observability/otel`

### `@ontrails/observability/otel` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createOtelAdapter`](../../../packages/observability/src/otel.ts) | `createOtelAdapter(options): OtelSink` | Create a TraceSink that translates Tracing to OTel spans. |

### `@ontrails/observability/otel` types

| Name | Description |
| --- | --- |
| [`OtelAdapterOptions`](../../../packages/observability/src/otel.ts) | Configuration for the OTel adapter. |
| [`OtelExporter`](../../../packages/observability/src/otel.ts) | Callback that receives translated OTel spans. |
| [`OtelSink`](../../../packages/observability/src/otel.ts) | A TraceSink extended with an explicit flush for shutdown. |
| [`OtelSpan`](../../../packages/observability/src/otel.ts) | OTel span representation produced by the adapter. |

## `@ontrails/observability/testing`

### `@ontrails/observability/testing` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createObservabilityAdapterConformanceCases`](../../../packages/observability/src/testing.ts) | `createObservabilityAdapterConformanceCases(): readonly ObservabilityAdapterConformanceCase[]` | Return the standard checks for a log sink adapter. |
| [`runConformance`](../../../packages/observability/src/testing.ts) | `runConformance(adapter, cases): void` | Register tests that check a log sink adapter against the given cases. |

### `@ontrails/observability/testing` types

| Name | Description |
| --- | --- |
| [`ObservabilityAdapterConformanceAdapter`](../../../packages/observability/src/testing.ts) | The small common shape every extracted observability adapter proves through the owner package. |
| [`ObservabilityAdapterConformanceCase`](../../../packages/observability/src/testing.ts) | One named check that a log sink adapter must pass. |

## `@ontrails/observability/workers`

### `@ontrails/observability/workers` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createWorkersTraceSink`](../../../packages/observability/src/workers.ts) | `createWorkersTraceSink(tracing): TraceSink` | Show trail runs in Cloudflare's traces. |

### `@ontrails/observability/workers` types

| Name | Description |
| --- | --- |
| [`WorkersSpan`](../../../packages/observability/src/workers.ts) | The part of a Workers `Span` that `createWorkersTraceSink` uses. |
| [`WorkersTracing`](../../../packages/observability/src/workers.ts) | The part of `tracing` from `cloudflare:workers` that the sink uses. |
