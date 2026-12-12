---
"@ontrails/testing": minor
---

Graduate surface parity into a four-surface contract gate. `testSurfaceParity()` now keeps authored examples as its behavioral suite and separately generates bounded requests from the schemas advertised by the public CLI, MCP, HTTP, and RPC entrypoints, catching advertised shapes that runtime validation rejects. CLI probes exercise positional arguments and ordinary flags before falling back to structured JSON, non-read probes preserve a known-safe example unless disposable tests opt into generation, and strict permit checks require both advertisement and a permission-category denial. The MCP harness now negotiates the modern repository protocol baseline and exposes protocol-backed `listTools()` and `close()` methods alongside `callTool()`. Add `assertResourcesDrained()` for bounded framework-cache lifecycle checks that report teardown failures and hangs, with an optional application-owned census for handles outside the resource cache.
