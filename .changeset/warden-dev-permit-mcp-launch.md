---
'@ontrails/warden': patch
---

Allow the MCP stdio launch reader to name the development permit flag. `no-dev-permit-in-source` now exempts `packages/mcp/src/launch-credentials.ts`, which recognizes the same flag the CLI defines.
