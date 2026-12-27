<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/hono` exports

Hono adapter for the Trails HTTP surface.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../adapters/hono) for full types.

## `@ontrails/hono`

### `@ontrails/hono` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createApp`](../../../adapters/hono/src/surface.ts) | `createApp(graph, options?): Hono` | Build HTTP routes from a topo and register them on a Hono app. |
| [`surface`](../../../adapters/hono/src/surface.ts) | `surface(graph, options?): Promise<SurfaceHttpResult>` | Build a Hono app from a topo and start serving it with Bun. |

### `@ontrails/hono` types

| Name | Description |
| --- | --- |
| [`CreateAppOptions`](../../../adapters/hono/src/surface.ts) | Options for building a Trails HTTP app on Hono. |
| [`SurfaceHttpResult`](../../../adapters/hono/src/surface.ts) | Runtime handle returned by the Hono surface. |
