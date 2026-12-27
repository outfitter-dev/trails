---
"@ontrails/mcp": minor
"@ontrails/testing": patch
---

Progress reports follow the protocol. The `message` of a `ctx.progress` event now reaches the MCP client, and an unknown `total` is left out where it was sent as `0`. `start` and `complete` events use their own `current` and `total`, and an event that would repeat or lower the value is not sent, because MCP requires it to rise. Without numbers, they count up from 0, so a call that reports several phases keeps moving.

`McpExtra.sendProgress` now takes `(current, total?, message?)`. If you supply your own, accept a missing `total`.

`createMcpHarness` passes the same reports to `extra.sendProgress`, including those without a `total`.
