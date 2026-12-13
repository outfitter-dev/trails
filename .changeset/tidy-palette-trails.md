---
'@ontrails/cli': minor
'@ontrails/core': minor
'@ontrails/trails': minor
'@ontrails/tui': minor
'@ontrails/vercel-tui': minor
'@ontrails/warden': minor
---

Scaffold a managed terminal UI with `trails add surface tui` or `trails create --surfaces tui`. Select an installed adapter with `--adapter` when adding a TUI. Each scaffoldable adapter declares its managed `TuiStarter` export in `trails.adapter.scaffold`. Explicit positional CLI arguments now accept string enums.

Use `surfaceOverlay` to set labels, grouping, shortcut hints, view placement and palette visibility. The adapter forwards those bindings and Warden checks their targets.
