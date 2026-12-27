# @ontrails/observability

Primitive observability contracts for Trails.

This package is the public home for log and trace sink shapes used by Trails apps and adapters. It includes zero-dependency sinks for local and server baselines, plus adapter composition for production observability.

## V1 package boundary

Use `@ontrails/observability` for app-facing observability contracts and sinks: `LogSink`, `TraceSink`, `combine(...)`, console/file sinks, bounded memory sinks, and trace rendering.

`@ontrails/core` owns intrinsic tracing execution: `TraceRecord`, `ctx.trace()`, trace context propagation, and the process-level trace sink registry.

`@ontrails/observability/dev` owns developer-state tooling: query/status trails, the SQLite dev store, sampling helpers, and state maintenance. Import intrinsic trace records, contexts, and the process-level sink registry from `@ontrails/core`.

OpenTelemetry trace export lives at `@ontrails/observability/otel`; there is no standalone `@ontrails/otel` package. That adapter translates Trails-native `TraceRecord` values to callback-delivered OTel-shaped spans without requiring the OpenTelemetry SDK as a runtime dependency.

```typescript
import {
  combine,
  createConsoleSink,
  createFileSink,
  createMemorySink,
} from '@ontrails/observability';

const sink = combine(
  createConsoleSink(),
  createFileSink('./logs/app.log'),
  createMemorySink({ maxRecords: 500 })
);
```

`createFileSink()` is append-only and does not rotate files. Use external log rotation or a production adapter when retention policy matters.

## Extracted logging adapters

Pino and LogTape are foreign-library boundaries, so they live in extracted adapter packages rather than observability subpaths. Use `@ontrails/pino` for the real Pino integration and `@ontrails/logtape` for the real LogTape integration. `@ontrails/observability` intentionally has no dependency on either library.

## Cloudflare Workers traces

`createWorkersTraceSink(tracing)` shows trail runs in [Cloudflare's traces](https://developers.cloudflare.com/workers/observability/traces/). Import it from `@ontrails/observability/workers` in your Worker's entry file, and pass it `tracing` from `cloudflare:workers`:

```text
import { tracing } from 'cloudflare:workers';
import { registerTraceSink } from '@ontrails/core';
import { createWorkersTraceSink } from '@ontrails/observability/workers';

registerTraceSink(createWorkersTraceSink(tracing));
```

Each trail and each `ctx.trace()` call becomes a span with its name and status. Cloudflare's own spans, such as a KV read, appear inside the trail that caused them. Signal and activation records become spans without a duration.

Spans carry the same attributes as the OTel adapter, including the ID of the permit. They leave out error messages, payloads, and attributes with names such as `token`.

The [Cloudflare guide](../../docs/guides/ship-on-cloudflare.md#see-what-ran) shows how to turn traces on, and how to export them without paying Cloudflare to store them.

To count runs and errors over time instead, the Workers host can write each trail run to [Analytics Engine](../../adapters/cloudflare/README.md#trail-runs-in-analytics-engine). That needs no sink from this package.

## Sinks that hold a span open

A sink's `write` gets each record after the work is finished. Some tracers, such as Cloudflare's, need a span to be open while the work happens. A sink for one of those can also have `enter(record, action)`. Trails calls it before a trail or a `ctx.trace()` span starts, and `action` runs the work. `write` gets the completed record before `action` settles. If `enter` fails, the trail still runs once and keeps its own result. `combine(...)` calls the `enter` of every sink that has one.

## Migration from `@ontrails/logging`

`@ontrails/logging` was retired before v1. Move sink contracts, console/file sinks, formatters, and bounded memory sinks to `@ontrails/observability`. Use `@ontrails/logtape` for LogTape forwarding, `@ontrails/pino` for Pino forwarding, `@ontrails/observability/dev` for developer-state tooling, and `@ontrails/core` for intrinsic trace contracts.

## Permit evidence

Trace storage and public trace queries retain the permit attester and the complete ordered actor chain from Core's trace contract. The developer SQLite store upgrades version 2 to version 3 by adding nullable issuer and actor columns while retaining existing records. Historical SQL `NULL` means unknown actors; JSON `[]` means a newly authored empty chain. Corrupt stored actor JSON fails validation instead of becoming an empty chain.

The OTel adapter exports `trails.permit.issuer` and `trails.permit.actors`, with the actor chain encoded as an ordered JSON string. Existing stable-attribute protection prevents arbitrary trace attributes from replacing these values. No expiry, scopes, roles, or permit metadata are added to this identity rendering. See [permit identity migration](../../docs/migration/permit-identity.md).
