---
"@ontrails/testing": patch
"@ontrails/http": patch
---

`createHttpHarness()` now honors `dryRun=true`, in the path or in the `query` option, as the HTTP surface does. Before, the harness ignored it on a write and made the change. `@ontrails/http` exports `readHttpDryRun()` for hosts that call `route.execute` themselves.
