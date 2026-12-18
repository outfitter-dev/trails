---
'@ontrails/mcp': minor
---

Accept the CLI permit vocabulary on stdio MCP. `readMcpLaunchCredentials` reads `--permit`, `--dev-permit` and `--token` (plus a host-named token environment variable) from a launch, and the new `launchCredentials` and `assertedKinds` options reconcile them once through the shared `reconcilePermit` on the `in-process` posture. A token is verified through `resolvePermit`; `--permit` and `--dev-permit` are asserted kinds admitted only under the asserted-kinds policy. A request's own verified identity still wins. The `network` posture refuses launch credentials at build time.
