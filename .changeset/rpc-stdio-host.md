---
'@ontrails/rpc': minor
---

Serve the RPC surface over standard input and output with the new `@ontrails/rpc/stdio`. `surface(graph)` reads one JSON-RPC message or batch per line and answers with the same methods, limits and errors as the WebSocket host, so editors and local agents can call trails without a socket. The permit comes from `launchCredentials`, as on MCP over stdio. The conformance suite in `@ontrails/rpc/testing` takes two optional host facts, `posture` and `framing`.
