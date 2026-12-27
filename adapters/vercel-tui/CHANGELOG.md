# @ontrails/vercel-tui

## 0.10.0

### Patch Changes

- [`d4e07c0`](https://github.com/outfitter-dev/trails/commit/d4e07c032d3418cd643be65db48edaee56560b63): Say what each package is for in its npm description, and name the family it belongs to.

## 0.9.0

### Minor Changes

- [`b3ffab7`](https://github.com/outfitter-dev/trails/commit/b3ffab7c64b831d848a7751a17a6eceaf00db89d): Add the Vercel Labs `tui` renderer adapter with managed Trails lifecycle integration, terminal and agent forwarding, headless conformance, and view bindings for trail actions, palette entries, reactive reads, and OSC 7501/7577 helpers. Install `@ontrails/vercel-tui` and `@ontrails/tui` at the same published Trails version.

  Ensure terminal signals await managed resource disposal, make stop idempotent across final redraws, and propagate headless input failures without unhandled rejections. Vercel `tui` 0.4.1 agent servers are documented as process-owned because their public API does not expose socket disposal.
- [`1182d05`](https://github.com/outfitter-dev/trails/commit/1182d05fa015adc1775b490059ed58632695d447): Scaffold a managed terminal UI with `trails add surface tui` or `trails create --surfaces tui`. Select an installed adapter with `--adapter` when adding a TUI. Each scaffoldable adapter declares its managed `TuiStarter` export in `trails.adapter.scaffold`. Explicit positional CLI arguments now accept string enums.

  Use `surfaceOverlay` to set labels, grouping, shortcut hints, view placement and palette visibility. The adapter forwards those bindings and Warden checks their targets.

## 0.8.0

### Minor Changes

- Add the initial Vercel Labs `tui` renderer adapter for `@ontrails/tui`.
