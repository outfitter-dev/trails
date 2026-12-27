<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/logtape` exports

LogTape adapter for Trails log records, with categories preserved.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../adapters/logtape) for full types.

## `@ontrails/logtape`

### `@ontrails/logtape` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createLogtapeSink`](../../../adapters/logtape/src/index.ts) | `createLogtapeSink(options?): LogSink` | Create a Trails sink backed by LogTape. |

### `@ontrails/logtape` types

| Name | Description |
| --- | --- |
| [`LogtapeSinkOptions`](../../../adapters/logtape/src/index.ts) | Options for `createLogtapeSink`: the logger to write to and the sink name. |
