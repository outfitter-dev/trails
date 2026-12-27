---
'@ontrails/mcp': patch
'@ontrails/permits': minor
'@ontrails/warden': patch
---

Add `readLaunchCredentials`, `reconcileLaunchPermit`, `hasLaunchCredentials` and the `LaunchCredentials` type to `@ontrails/permits`, so that every stdio host reads its permit and token the same way. The MCP names `readMcpLaunchCredentials` and `McpLaunchCredentials` stay and now refer to them. The Warden rule `asserted-permit-beside-network-surface` also recognizes `readLaunchCredentials`.
