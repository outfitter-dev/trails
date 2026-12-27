---
'@ontrails/mcp': minor
---

Resolve the `surfaces` overlay's `mcp` bindings before the surface's filters, so a filter no longer changes what a binding means.

A server that uses `include`, `exclude` or `intent` now starts when those filters remove every trail behind a group or synonym. The entry is left out. Before, the build failed with `resolves to no trails`, although `trails compile` had accepted the same overlay.

**Breaking:** overlay mistakes are reported even when a filter hides them. A server fails to build when two groups share a trail, when a binding takes the name of another tool, or when a string binding matches more than one trail, whether or not that server exposes the trails involved. Fix the binding in the overlay. A call-site `trailheads` map still replaces the overlay's groups, and synonyms are then checked against the tools that map produces.
