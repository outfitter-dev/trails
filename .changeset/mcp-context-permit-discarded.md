---
'@ontrails/mcp': minor
'@ontrails/testing': minor
---

Breaking: an MCP surface no longer takes a permit from `createContext` on any posture. The permit is discarded with one warning, and the rest of the context still applies. A stdio host passes its permit or token in `launchCredentials` instead. `createMcpHarness` and the surface parity runner deliver fixture permits the same way, so those permits now carry `asserted` admission. See `docs/migration/permit-identity.md`.
