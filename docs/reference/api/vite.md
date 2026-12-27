<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/vite` exports

Vite adapter for opening Trails surfaces inside Vite projects.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../adapters/vite) for full types.

## `@ontrails/vite`

### `@ontrails/vite` functions

| Name | Call | Description |
| --- | --- | --- |
| [`vite`](../../../adapters/vite/src/index.ts) | `vite(app): ViteMiddleware` | Convert a fetch-based HTTP surface into Vite/Connect middleware. |

### `@ontrails/vite` types

| Name | Description |
| --- | --- |
| [`FetchSurface`](../../../adapters/vite/src/index.ts) | Fetch contract consumed by the Vite adapter when converting to middleware. |
| [`ViteMiddleware`](../../../adapters/vite/src/index.ts) | Connect-style middleware wrapper around a Trails fetch surface. |
| [`ViteMiddlewareNext`](../../../adapters/vite/src/index.ts) | Callback invoked when Connect middleware should continue execution. |
