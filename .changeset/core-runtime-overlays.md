---
"@ontrails/core": minor
"@ontrails/adapter-kit": patch
"@ontrails/trails": patch
"@ontrails/warden": patch
---

Export `Overlay`, `isOverlay`, and `resolveTrailsOverlays` from `@ontrails/core` so runtime CLI and MCP entrypoints can resolve `trailsOverlays` without pulling `@ontrails/adapter-kit`, `@ontrails/source`, or `oxc-parser` native bindings into runtime dependency graphs. Keep deprecated re-exports in `@ontrails/adapter-kit` and update `add.surface` scaffolds and internal loaders to import from `@ontrails/core`.
