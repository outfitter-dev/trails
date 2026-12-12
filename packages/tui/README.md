# @ontrails/tui

Renderer-independent TUI derivation and lifecycle for Trails. Renderer packages implement `TuiAdapter`; this package never imports a frame, reconciler, or component-tree SDK.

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

`runTui()` preflights resources used by the rendered trails, mounts and runs the adapter, and guarantees one teardown path for normal exit, `SIGINT`, and `SIGTERM`. The session releases and drains only singleton resources created by that session.

Reactive reads use `createTuiReadController()` with a polling loader, an async event stream, or both. `stop()` aborts and invalidates without waiting for a stuck `next()` call, making it suitable for component unmount cleanup.

The pure OSC helpers format sanitized OSC 7501 program/child status and signed OSC 7577 resume/clear records. `writeOsc()` accepts a minimal writer for headless tests.

Adapter authors validate their implementation through the testing subpath:

```ts
import {
  createTuiAdapterConformanceCases,
  runConformance,
} from '@ontrails/tui/testing';

runConformance(myAdapter, createTuiAdapterConformanceCases());
```
