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

`runTui()` preflights resources used by the rendered trails, installs signal handling before mounting, and guarantees one teardown path for normal exit, `SIGINT`, and `SIGTERM`. Shutdown stops new action admission, aborts active actions, waits for them to settle, then releases and drains only singleton resources created by that session. A supplied `createContext` factory runs once for the whole managed session.

Reactive reads use `createTuiReadController()` with a polling loader, an async event stream, or both. `stop()` aborts and invalidates without waiting for a stuck `next()` call, and values already queued by an older generation cannot update state afterward.

The pure OSC helpers format sanitized OSC 7501 program/child status and signed [OSC 7577](https://www.superlogical.com/rex/docs/build/program-resume) resume/clear records. OSC 7577 helpers enforce the portable protocol limits of 64 arguments and 2,048 total encoded bytes, reject control characters, and require positive PID and timestamp values. `writeOsc()` accepts a minimal writer for headless tests.

Adapter authors validate their implementation through the testing subpath:

```ts
import {
  createTuiAdapterConformanceCases,
  runConformance,
} from '@ontrails/tui/testing';

runConformance(myConformanceAdapter, createTuiAdapterConformanceCases());
```

`TuiAdapterConformanceAdapter` extends the runtime adapter with renderer-owned input and action sentinels plus a verifier. The shared cases run the mounted session, prove that it reads and writes through the supplied headless ports, exercise advertised agent hooks, and then stop and unmount it. This testing-only driver keeps renderer-specific action and snapshot meaning out of the runtime contract.
