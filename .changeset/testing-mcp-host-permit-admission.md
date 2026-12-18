---
'@ontrails/testing': patch
---

`createMcpHarness` delivers an explicit `extra.permit` as trusted host policy instead of routing it through `resolvePermit`, so the shared reconciliation no longer stamps it with `verified` admission it never earned. The host permit keeps its precedence over a request bearer.
