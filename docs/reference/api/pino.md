<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/pino` exports

Pino adapter for Trails log records, with flush support.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../adapters/pino) for full types.

## `@ontrails/pino`

### `@ontrails/pino` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createPinoSink`](../../../adapters/pino/src/index.ts) | `createPinoSink(options?): PinoLogSink` | Create a Trails sink backed by a real Pino logger. |

### `@ontrails/pino` types

| Name | Description |
| --- | --- |
| [`PinoLogSink`](../../../adapters/pino/src/index.ts) | Log sink that writes Trails records to Pino and can flush buffered output. |
| [`PinoSinkOptions`](../../../adapters/pino/src/index.ts) | Options for `createPinoSink`: pass a Pino logger or settings to build one. |
