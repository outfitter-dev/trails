---
'@ontrails/warden': minor
---

Add the `asserted-permit-beside-network-surface` rule. It warns when one file both mounts a network surface (HTTP, MCP over HTTP, Workers or WebSocket) and sets up an asserted permit: a fixed `launchCredentials` permit, the development permit, `readMcpLaunchCredentials`, or an `assertedKinds` policy that allows them. Network surfaces already refuse these at construction; the rule points at the file earlier. Give the in-process host its own entry file.
