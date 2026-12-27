---
'@ontrails/trails': patch
---

A new app made with `trails create --starter entity` passes `trails warden` without a warning. `entity.add` now fires the starter's signal, renamed from `entity.updated` to `entity.added`, and a small internal trail logs each one. The in-memory store numbers new entities, so the `entity.add` example states its whole result and `testSurfaceParity` passes on the CLI, HTTP and MCP. Existing apps are not affected.
