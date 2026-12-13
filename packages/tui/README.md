# @ontrails/tui

Renderer-independent TUI derivation and lifecycle for Trails. Renderer packages implement `TuiAdapter`. This package never imports a frame, reconciler, or component-tree SDK.

## Register a starter

An adapter that supports `trails add surface tui --adapter <package>` names a root export in its public package manifest. For example, the [Vercel adapter](../../adapters/vercel-tui/README.md) declares the following entry.

```json
{
  "trails": {
    "adapter": { "target": "tui", "scaffold": "starter" }
  }
}
```

Export a function that satisfies `TuiStarter` from the package root. It receives the topo and shared options (`overlays` and optional headless `io`), supplies renderer defaults including a usable view and quit control, and returns the managed session result after cleanup. See the [implementation](../../adapters/vercel-tui/src/starter.ts).

Expose `./package.json` for discovery. The CLI checks the declared public value export without loading the renderer. It emits a typed assignment so the generated app's typecheck checks the signature. An adapter registered only for runtime use can omit `scaffold`. The CLI will decline to create an entry for that adapter.

## Derive a surface

```ts
import { deriveTuiSurface, runTui } from '@ontrails/tui';

const rendered = deriveTuiSurface(graph);
if (rendered.isErr()) throw rendered.error;

for (const item of rendered.value.palette) {
  console.log(item.label);
}

await runTui(myAdapter, graph, {
  permit: operatorPermit,
});
```

`deriveTuiSurface()` filters internal trails, `allowedSurfaces`, include/exclude globs, and intent before deriving typed actions and palette entries. An action validates its authored Zod input and runs through the shared Trails execution pipeline; views cannot replace the surface-owned permit or surface marker at invocation time.

Apps can add renderer-neutral palette metadata through the same app-authored overlay that compile, validate, and Warden inspect:

```ts
import { surfaceOverlay } from '@ontrails/core';

export const trailsOverlays = [
  surfaceOverlay({
    tui: {
      'account.read': {
        label: 'Open account',
        section: 'Accounts',
        shortcut: 'a',
        tab: 'account',
        view: 'detail',
      },
    },
  }),
];
```

Pass `trailsOverlays` as `deriveTuiSurface(graph, { overlays: trailsOverlays })` or through the TUI host. Metadata must name an existing TUI-eligible trail and cannot widen `allowedSurfaces`. `hidden: true` removes only the command-palette entry; the trail remains in `surface.actions` for renderer-owned navigation and typed invocation.

`runTui()` preflights resources used by the rendered trails and their declared compose targets, installs signal handling before mounting, and guarantees one teardown path for normal exit, `SIGINT`, and `SIGTERM`. Shutdown stops new action admission and aborts active actions. When the adapter accepts a stop request, the runtime waits for its renderer loop to finish before unmounting and reports any late loop errors. If the stop request fails, teardown proceeds without waiting for a loop that may never exit. The runtime waits for active actions to settle before draining the singleton resources it created. A supplied `createContext` factory runs once for the whole managed session.

Reactive reads use `createTuiReadController()` with a polling loader, an async event stream, or both. `stop()` aborts and invalidates without waiting for a stuck `next()` call, and values already queued by an older generation cannot update state afterward.

The pure OSC helpers format sanitized OSC 7501 program/child status and signed [OSC 7577](https://www.superlogical.com/rex/docs/build/program-resume) resume/clear records. OSC 7577 helpers enforce the portable protocol limits of 64 arguments and 2,048 total encoded bytes, reject control characters, and require positive PID and timestamp values. Pass the token supplied by the terminal. Both resume and clear return `invalid_token` without sending a record if a supplied token falls outside the protocol’s 22–64 character range or contains characters outside `[A-Za-z0-9_-]`. An empty or absent token returns `missing_token`. `writeOsc()` accepts a minimal writer for headless tests.

Adapter authors validate their implementation through the testing subpath:

```ts
import {
  createTuiAdapterConformanceCases,
  runConformance,
} from '@ontrails/tui/testing';

runConformance(myConformanceAdapter, createTuiAdapterConformanceCases());
```

`TuiAdapterConformanceAdapter<TSnapshot, TAction>` extends the runtime adapter with a testing-only driver. Every adapter supplies a headless input sentinel, a deterministic readiness step, and output verification so the shared cases can run, stop, and unmount real asynchronous sessions without timing sleeps. Adapters that expose `session.agent` also supply an optional agent fixture; its action and before/after snapshots retain their renderer-specific types, including structured actions. Adapters without agent hooks run the same required headless and lifecycle checks without inventing an agent capability.
