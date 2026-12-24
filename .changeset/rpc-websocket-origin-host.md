---
'@ontrails/rpc': minor
---

Breaking: the RPC WebSocket host checks `Origin` and `Host` on each upgrade request before it reads credentials. `allowedOrigins` lists the browser origins that may connect and defaults to none, so a browser page must have its origin listed, including a page served from the same host as the endpoint. A request without an `Origin` header connects as before, which covers command-line clients, servers and agents. `allowedHosts` optionally limits the request hostnames that accept upgrades. A refused request answers `403`. Invalid entries make `createRpcWebSocketHost` return a `ValidationError`. The address `surface` listens on is unchanged.
