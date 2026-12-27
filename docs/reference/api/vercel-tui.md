<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/vercel-tui` exports

Vercel Labs `tui` renderer for the Trails terminal UI surface.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../adapters/vercel-tui) for full types.

## `@ontrails/vercel-tui`

### `@ontrails/vercel-tui` functions

| Name | Call | Description |
| --- | --- | --- |
| [`agentServer`](https://www.npmjs.com/package/tui) | `agentServer(options): { serve: () => boolean; listen: (app: AgentApp) => void; }` | Lets AI agents use an app, given to `runApp` as its `agent`: `yourapp mcp` serves an MCP server whose `snapshot` and `act` drive the app running in a terminal. |
| [`createTuiApp`](../../../adapters/vercel-tui/src/surface.ts) | `createTuiApp(graph, options): VercelTuiAdapter` | Create a Vercel Labs renderer for one Trails topo without starting its managed lifecycle. |
| [`starter`](../../../adapters/vercel-tui/src/starter.ts) | `starter(graph, options): Promise<Result<void, Error>>` | Show the derived palette and quit on q for freshly scaffolded TUI apps. |
| [`surface`](../../../adapters/vercel-tui/src/surface.ts) | `surface(graph, options)` | Open a managed Vercel Labs TUI surface and await its complete teardown. |

### `@ontrails/vercel-tui` types

| Name | Description |
| --- | --- |
| [`AgentAction`](https://www.npmjs.com/package/tui) | A step resolved to its component, for `allow` to decide. |
| [`AgentResult`](https://www.npmjs.com/package/tui) | What `act` did: whether every step ran, the changes they made, and the app after. |
| [`AgentServerOptions`](https://www.npmjs.com/package/tui) | |
| [`AgentSnapshot`](https://www.npmjs.com/package/tui) | The app as an agent sees it: its components, and the screen as text. |
| [`AgentStep`](https://www.npmjs.com/package/tui) | One step for `act`: a component's ref or label, and an action with its arguments. |
| [`AppAgent`](https://www.npmjs.com/package/tui) | What lets AI agents use an app: `agentServer` from `tui/agent` makes one. |
| [`AppOptions`](https://www.npmjs.com/package/tui) | |
| [`CreateTuiAppOptions`](../../../adapters/vercel-tui/src/surface.ts) | Renderer options used to construct a Vercel Labs TUI adapter. |
| [`Frame`](https://www.npmjs.com/package/tui) | What a view draws into: the screen, its styles, and where the terminal's cursor goes. |
| [`Key`](https://www.npmjs.com/package/tui) | A key from the terminal. |
| [`MouseOptions`](https://www.npmjs.com/package/tui) | What taking the mouse asks the terminal for. |
| [`SurfaceOptions`](../../../adapters/vercel-tui/src/surface.ts) | Full options for the managed `surface()` entrypoint. |
| [`TerminalInput`](https://www.npmjs.com/package/tui) | The stream an app reads keys from: stdin by default. |
| [`TerminalOutput`](https://www.npmjs.com/package/tui) | The stream an app draws on: stdout by default. |
| [`TuiAppBindings`](../../../adapters/vercel-tui/src/surface.ts) | Trails capabilities available to every Vercel TUI view and key callback. |
| [`TuiAppKeys`](../../../adapters/vercel-tui/src/surface.ts) | Handle an otherwise unclaimed Vercel TUI key with the derived Trails surface beside it. |
| [`TuiAppView`](../../../adapters/vercel-tui/src/surface.ts) | Draw a Vercel TUI frame with the derived Trails surface beside it. |
| [`VercelTuiAdapter`](../../../adapters/vercel-tui/src/surface.ts) | A Vercel Labs renderer implementing the shared Trails TUI adapter contract. |
| [`VercelTuiAgentAction`](../../../adapters/vercel-tui/src/surface.ts) | Structured Vercel agent request accepted by a mounted session's `act` hook. |
