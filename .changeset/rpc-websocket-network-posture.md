---
'@ontrails/rpc': minor
---

Breaking: the RPC WebSocket host follows the network posture that HTTP and MCP over HTTP already use. `resolvePermit` is the only identity source for a connection, and the permit it admits carries `verified` admission. A permit returned by `createContext` is discarded with one warning; the rest of the context still applies. A topo that exposes protected trails needs a resolver: without one `createRpcWebSocketHost` returns a `ValidationError` (`network_surface_missing_verifier`) and `surface` throws it. An upgrade that presents a credential when no resolver is configured closes with 1008 instead of connecting as anonymous. The conformance suite in `@ontrails/rpc/testing` adds cases for both rules, and `@ontrails/rpc` now depends on `@ontrails/permits`. See `docs/migration/permit-identity.md`.
