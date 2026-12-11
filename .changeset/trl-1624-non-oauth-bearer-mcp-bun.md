---
'@ontrails/permits': minor
'@ontrails/mcp': minor
---

Add `createStaticBearerAdapter` for timing-safe static Bearer token verification, non-OAuth HTTP Bearer gating (`bearerAuth`) in `@ontrails/mcp/fetch`, and `@ontrails/mcp/bun` (`createApp`, `surface`) with `/health` wiring and graceful `drainResources()` shutdown.
