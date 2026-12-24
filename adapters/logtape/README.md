# @ontrails/logtape

Real LogTape adapter for Trails observability. This extracted package owns the LogTape dependency boundary, keeping `@ontrails/observability` independent of foreign logging libraries.

## Usage

```typescript
import { configure, getConsoleSink } from '@logtape/logtape';
import { createLogtapeSink } from '@ontrails/logtape';

await configure({
  loggers: [{ category: 'app', lowestLevel: 'info', sinks: ['console'] }],
  sinks: { console: getConsoleSink() },
});

const sink = createLogtapeSink();
sink.write({
  category: 'app.http',
  level: 'info',
  message: 'request received',
  metadata: { requestId: 'req_123' },
  timestamp: new Date(),
});
```

The application owns `configure()`; this library only resolves or accepts a configured LogTape logger. It forwards Trails records through LogTape's native `emit()` integration path, preserving the record timestamp, category, structured metadata, and the `warn` to `warning` level translation. Neither Trails nor this adapter redacts log messages or metadata, so redact sensitive values before logging them, for example with `@ontrails/core/redaction`. `silent` records do not reach LogTape.

## Installation

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact @ontrails/observability@0.9.0 @ontrails/logtape@0.9.0 '@logtape/logtape@^2.4.3'
```

## Migration

This package is the final LogTape adapter in the pre-v1 hard cut. No compatibility subpath remains; see the [logging migration guide](../../docs/migration/logging-to-observe.md) for the explicit historical import map.
