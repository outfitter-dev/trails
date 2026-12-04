---
'@ontrails/mcp': minor
---

Add opt-in OAuth protected-resource discovery and HTTP 401/403 Bearer challenges to the MCP fetch entry. Shared permit admission checks the called trail’s scopes before execution, preserves anonymous public tools, and reuses one verification per request across both protocol eras.
