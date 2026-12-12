---
"@ontrails/testing": minor
---

Graduate surface parity into a four-surface contract gate. `testSurfaceParity()` now dispatches examples through CLI, MCP, HTTP, and RPC, checks each request against the surface's advertised input schema, asserts authored example outcomes independently, and verifies that `allowedSurfaces` restrictions are enforced. Add `assertResourcesDrained()` for bounded create/release/drain lifecycle checks that report teardown failures and hangs.
