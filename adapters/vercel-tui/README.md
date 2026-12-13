# @ontrails/vercel-tui

Vercel Labs [`tui`](https://github.com/vercel-labs/tui) renderer adapter for the renderer-independent `@ontrails/tui` surface.

## Usage

`surface()` derives the visible trail actions and palette, mounts the real `tui` `runApp()` runtime, and lets the shared Trails TUI lifecycle own resources, active invocations, and teardown while Vercel `tui` restores the terminal on signals:

```typescript
import { surface } from '@ontrails/vercel-tui';
import { text } from 'tui';
import { graph } from './app';

await surface(graph, {
  mouse: { motion: false },
  view: (frame, { palette }) => {
    text(frame, 0, 0, palette.map((entry) => entry.label).join(' · '));
  },
});
```

The second callback argument exposes visible trail invokers, palette entries, reactive read controllers, OSC 7501/7577 helpers, and `stop()`. `keys` receives the same bindings, while renderer settings such as `mouse`, `theme`, `glyphs`, `spacing`, `input`, and `output` pass through to Vercel `tui`.

Use a palette entry's action to invoke its trail through the managed Trails execution boundary:

```typescript
await surface(graph, {
  keys: (key, _frame, { actions }) => {
    if (key.name !== 'enter') return false;
    void actions.get('notes.list')?.invoke({});
    return true;
  },
  view: (frame) => {
    // Draw the app with Vercel tui primitives.
  },
});
```

## Agents and headless terminals

Pass the real Vercel agent server directly. On unmount the adapter disconnects it from the app. Later snapshots see an empty frame and actions cannot reach the old inputs. In-process agent hooks on the adapter session reject use after unmount.

The [Vercel `tui` 0.4.1 server](https://github.com/vercel-labs/tui/blob/main/packages/tui/src/agent/serve.ts) owns its socket for the life of the process. Its public `AppAgent` contract exposes no close function. Use the socket only when the process lifetime matches the TUI. Long-lived hosts can use the in-process hooks without starting a server.

```typescript
import { agentServer, surface } from '@ontrails/vercel-tui';

await surface(graph, {
  agent: agentServer({
    name: 'myapp',
    allow: ({ action }) => action !== 'delete',
  }),
  view: (frame) => {
    // Components drawn here are visible to the agent server.
  },
});
```

Let the host process exit after the surface and any other host cleanup finish.

```typescript
const result = await surface(graph, options);
await closeOtherHostResources();
process.exit(result.isErr() ? 1 : (process.exitCode ?? 0));
```

Do not reuse an agent server name for another managed mount in the same process. A server is scoped to the host process, not to one adapter session.

`TerminalInput`, `TerminalOutput`, and `AppAgent` are re-exported for host integrations. Shared `@ontrails/tui` pull-based input and output ports are adapted when supplied through `io`, which keeps conformance and headless tests on the same real `runApp()` path. Return `null` from `io.input.read()` to end the session cleanly. Keep the read pending while waiting for another event. A rejected read fails the session.

## Scaffolded apps

The registered `starter` shows the derived palette with overlay labels. Press `q` to exit. To replace the default view, call `surface` from the generated entrypoint and pass your own `view` and `keys` alongside the existing overlays.

## Lower-level construction

`createTuiApp(graph, options)` returns the configured `TuiAdapter` without opening the managed surface. Adapter and test authors can mount it directly, but then own the session's `runLoop()`, `stop()`, and `unmount()` calls. Application entrypoints should prefer `surface()` so Trails preflights and drains resources and waits for active trail invocations before teardown.

## Installation

Keep the adapter and `@ontrails/tui` at the same version as the rest of your Trails packages. If your app predates the adapter, upgrade its Trails packages together. For a new app, look up the adapter's stable version once and pin both packages to it.

```bash
trails_version=$(npm view @ontrails/vercel-tui@latest version) &&
  bun add --exact "@ontrails/tui@$trails_version" "@ontrails/vercel-tui@$trails_version" tui@0.4.1 'zod@^4.3.5'
```
