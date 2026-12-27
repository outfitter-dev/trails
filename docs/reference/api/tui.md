<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/tui` exports

Renderer-independent terminal UI surface for Trails: actions, adapter lifecycle, reactive reads and terminal protocol helpers.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/tui) for full types.

## `@ontrails/tui`

### `@ontrails/tui` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createTuiReadController`](../../../packages/tui/src/read-controller.ts) | `createTuiReadController(source, options): TuiReadController<T>` | Bind polling or an async event stream to view invalidation and stale/error state. |
| [`createTuiTrailReadController`](../../../packages/tui/src/read-controller.ts) | `createTuiTrailReadController(action, input, options): TuiReadController<O>` | Bind a derived read-trail action directly to reactive controller state. |
| [`deriveTuiSurface`](../../../packages/tui/src/derive.ts) | `deriveTuiSurface(graph, options?): Result<TuiSurface, Error>` | Derive visible actions and command-palette entries without binding a renderer. |
| [`deriveTuiTrailAction`](../../../packages/tui/src/derive.ts) | `deriveTuiTrailAction(graph, trail, options?): TuiTrailAction<T>` | Derive one type-preserving TUI action from an authored trail. |
| [`formatOsc7501`](../../../packages/tui/src/osc.ts) | `formatOsc7501(record): string` | Format one OSC 7501 program-status record terminated by ST. |
| [`formatOsc7501Program`](../../../packages/tui/src/osc.ts) | `formatOsc7501Program(root, children?): readonly string[]` | Format a root status followed by renderer-independent child statuses. |
| [`formatOsc7577Clear`](../../../packages/tui/src/osc.ts) | `formatOsc7577Clear(input): Osc7577Outcome` | Format a signed OSC 7577 clear sequence for clean teardown. |
| [`formatOsc7577Resume`](../../../packages/tui/src/osc.ts) | `formatOsc7577Resume(input): Osc7577Outcome` | Format a signed OSC 7577 resume argv sequence, rejecting unsafe inputs. |
| [`runTui`](../../../packages/tui/src/runtime.ts) | `runTui(adapter, graph, options?): Promise<Result<void, Error>>` | Open an adapter and own its resource, signal, run, and teardown lifecycle. |
| [`sanitizeOsc7501Id`](../../../packages/tui/src/osc.ts) | `sanitizeOsc7501Id(value): string` | Sanitize an OSC 7501 hierarchical identifier without emitting controls. |
| [`writeOsc`](../../../packages/tui/src/osc.ts) | `writeOsc(writer, sequence): Promise<void>` | Write a preformatted OSC sequence through a minimal headless-compatible port. |

### `@ontrails/tui` types

| Name | Description |
| --- | --- |
| [`DeriveTuiSurfaceOptions`](../../../packages/tui/src/derive.ts) | Runtime values owned by a TUI surface rather than an individual invocation. |
| [`Osc7501AttentionKind`](../../../packages/tui/src/osc.ts) | Why a blocked program needs the user's attention. |
| [`Osc7501Child`](../../../packages/tui/src/osc.ts) | Status of a child task to report under a program with OSC 7501. |
| [`Osc7501Record`](../../../packages/tui/src/osc.ts) | Program status to report to the terminal with OSC 7501. |
| [`Osc7501State`](../../../packages/tui/src/osc.ts) | Program state to report with OSC 7501. |
| [`Osc7577ClearInput`](../../../packages/tui/src/osc.ts) | Process and token for `formatOsc7577Clear` to sign. |
| [`Osc7577Outcome`](../../../packages/tui/src/osc.ts) | Signed OSC 7577 sequence, or the reason the input was rejected. |
| [`Osc7577ResumeInput`](../../../packages/tui/src/osc.ts) | Resume command, process and token for `formatOsc7577Resume` to sign. |
| [`OscWriter`](../../../packages/tui/src/osc.ts) | Output that `writeOsc` sends terminal sequences to. |
| [`RunTuiOptions`](../../../packages/tui/src/runtime.ts) | Options for opening a renderer adapter over a derived TUI surface. |
| [`TuiAdapter`](../../../packages/tui/src/types.ts) | Adapter contract implemented by renderer-specific TUI packages. |
| [`TuiAdapterMountOptions`](../../../packages/tui/src/types.ts) | Renderer-neutral mount options shared by frame and retained runtimes. |
| [`TuiAdapterSession`](../../../packages/tui/src/types.ts) | A mounted renderer session with explicit run, invalidation, stop, and teardown lanes. |
| [`TuiAgentHooks`](../../../packages/tui/src/types.ts) | Optional agent-facing controls exposed by an adapter session. |
| [`TuiInput`](../../../packages/tui/src/types.ts) | Minimal headless-compatible terminal input port. |
| [`TuiInvokeOptions`](../../../packages/tui/src/types.ts) | Per-invocation values a view may safely vary. |
| [`TuiOutput`](../../../packages/tui/src/types.ts) | Minimal headless-compatible terminal output port. |
| [`TuiPaletteEntry`](../../../packages/tui/src/types.ts) | A command-palette entry derived from a visible trail contract. |
| [`TuiReadController`](../../../packages/tui/src/read-controller.ts) | Starts, stops and refreshes a TUI read and returns its latest state. |
| [`TuiReadControllerOptions`](../../../packages/tui/src/read-controller.ts) | Callback a TUI read controller calls after each state change. |
| [`TuiReadSnapshot`](../../../packages/tui/src/read-controller.ts) | Observable state for a reactive TUI read. |
| [`TuiReadSource`](../../../packages/tui/src/read-controller.ts) | A transport-neutral read source: poll `load`, consume `stream`, or both. |
| [`TuiStarter`](../../../packages/tui/src/runtime.ts) | Managed entrypoint named by a TUI adapter's `trails.adapter.scaffold`. |
| [`TuiSurface`](../../../packages/tui/src/types.ts) | Renderer-independent TUI rendering of a topo. |
| [`TuiTrailAction`](../../../packages/tui/src/types.ts) | A typed, renderer-independent invocation boundary for one trail. |
| [`TuiTrailInput`](../../../packages/tui/src/types.ts) | Input accepted by a trail's authored Zod schema. |
| [`TuiTrailOutput`](../../../packages/tui/src/types.ts) | Output returned by a trail implementation. |
| [`TuiTrailReadControllerOptions`](../../../packages/tui/src/read-controller.ts) | Polling, streaming and redraw options for `createTuiTrailReadController`. |

## `@ontrails/tui/testing`

### `@ontrails/tui/testing` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createInMemoryTuiAdapter`](../../../packages/tui/src/testing.ts) | `createInMemoryTuiAdapter(): InMemoryTuiAdapter` | Create a deterministic adapter for conformance and consumer tests. |
| [`createTuiAdapterConformanceCases`](../../../packages/tui/src/testing.ts) | `createTuiAdapterConformanceCases(): readonly TuiAdapterConformanceCase<TSnapshot, TAction>[]` | Return the standard checks for a TUI adapter. |
| [`runConformance`](../../../packages/tui/src/testing.ts) | `runConformance(adapter, cases?): void` | Register tests that check a TUI adapter against shared cases. |

### `@ontrails/tui/testing` types

| Name | Description |
| --- | --- |
| [`InMemoryTuiAdapter`](../../../packages/tui/src/testing.ts) | TUI adapter for tests that records lifecycle events and the mounted surface. |
| [`TuiAdapterConformanceAdapter`](../../../packages/tui/src/testing.ts) | A TUI adapter with the driver required to exercise headless and optional agent capabilities. |
| [`TuiAdapterConformanceCase`](../../../packages/tui/src/testing.ts) | One named check that a TUI adapter must pass. |
| [`TuiAdapterConformanceDriver`](../../../packages/tui/src/testing.ts) | Adapter-owned sentinels and assertions for its renderer-neutral test lanes. |
| [`TuiAgentConformanceObservation`](../../../packages/tui/src/testing.ts) | Snapshots before and after an agent action, with the output written. |
| [`TuiHeadlessConformanceObservation`](../../../packages/tui/src/testing.ts) | Input read count and output from a headless TUI session. |
| [`TuiHeadlessConformanceReady`](../../../packages/tui/src/testing.ts) | Session and I/O promises for a test driver to wait on before checks run. |
