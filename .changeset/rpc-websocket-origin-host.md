---
'@ontrails/rpc': minor
---

Breaking: the RPC WebSocket host checks where each upgrade request comes from before it reads credentials. `allowedOrigins` lists the origins that may connect and defaults to none, so a browser page must have its origin listed, including a page served from the same host as the endpoint. An `http` or `https` origin compares by scheme, hostname and effective port. An origin with another scheme, such as `tauri://localhost`, `capacitor://localhost` or `chrome-extension://<id>`, is listed exactly as the client sends it. A request without an `Origin` header connects as before, which covers command-line clients, servers and agents. `allowedHosts` optionally limits the request hostnames that accept upgrades; when it is unset any hostname is accepted. A refused request answers `403`. Invalid entries make `createRpcWebSocketHost` return a `ValidationError`. The address `surface` listens on is unchanged.
