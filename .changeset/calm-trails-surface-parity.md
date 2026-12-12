---
"@ontrails/testing": minor
---

Graduate surface parity into a four-surface contract gate. `testSurfaceParity()` now discovers and dispatches the public CLI, MCP, HTTP, and RPC addresses, validates each surface-shaped request against its advertised input schema, asserts authored example outcomes independently, and proves `allowedSurfaces` and strict permit restrictions through separate discovery and denial tests. The MCP harness now exposes protocol-backed `listTools()` and `close()` methods alongside `callTool()`. Add `assertResourcesDrained()` for bounded create/release/drain lifecycle checks that report teardown failures and hangs, with an application leak probe for handles outside the framework resource cache.
