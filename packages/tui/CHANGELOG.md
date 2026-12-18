# @ontrails/tui

## 0.10.0

No changes in this release.

## 0.9.0

### Minor Changes

- [`0087137`](https://github.com/outfitter-dev/trails/commit/00871370a91839dda7a79b0b4ff19ca9495111c5): Add the renderer-independent TUI surface contract, derivation, cancellation-safe managed lifecycle, generation-safe reactive reads, executable adapter conformance, and protocol-compliant OSC 7501/7577 helpers. Core now recognizes `tui` as an allowed surface identity, Topography treats removal of implicit TUI availability as breaking, and resource scopes can drain only singleton instances they created.
- [`1182d05`](https://github.com/outfitter-dev/trails/commit/1182d05fa015adc1775b490059ed58632695d447): Scaffold a managed terminal UI with `trails add surface tui` or `trails create --surfaces tui`. Select an installed adapter with `--adapter` when adding a TUI. Each scaffoldable adapter declares its managed `TuiStarter` export in `trails.adapter.scaffold`. Explicit positional CLI arguments now accept string enums.

  Use `surfaceOverlay` to set labels, grouping, shortcut hints, view placement and palette visibility. The adapter forwards those bindings and Warden checks their targets.

## 0.8.0

### Minor Changes

- Add the renderer-independent TUI surface contract, derivation, cancellation-safe lifecycle, generation-safe reactive reads, executable adapter conformance, and protocol-compliant OSC helpers.
