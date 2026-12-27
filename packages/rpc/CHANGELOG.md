# @ontrails/rpc

## 0.10.0

### Minor Changes

- [`4b1f641`](https://github.com/outfitter-dev/trails/commit/4b1f6413e9813363df76fcdf1b530b4f595c06df): Breaking: a JSON-RPC batch may hold at most 100 entries by default. A larger batch answers one `-32600` error with a null id and none of its entries run. Raise or lower the limit with `maxBatchSize` on `createRpcHandler`, `createRpcWebSocketHost` or `surface`; `parseJsonRpcFrame` takes the same option.
- [`4b1f641`](https://github.com/outfitter-dev/trails/commit/4b1f6413e9813363df76fcdf1b530b4f595c06df): A closed WebSocket now aborts the trails still running for it. The kernel adds `disconnect(state)`, which aborts every request and notification in progress for a connection through `ctx.abortSignal`; the Bun WebSocket host calls it on every socket close, including a client hangup and a drain. A custom host calls it from its own close handler.
- [`4b1f641`](https://github.com/outfitter-dev/trails/commit/4b1f6413e9813363df76fcdf1b530b4f595c06df): Breaking: a connection's permit is good until its `expiresAt`. The first frame after that which asks for anything but `trails.cancel` starts no trail: its requests answer an `AuthError` (`data.category: 'auth'`), its notifications are dropped, and the socket closes with 1008. A long-lived client whose credential expires should reconnect with a current one. `run` and `handle` return the close as an effect, so a custom host must apply effects. A permit with no `expiresAt` lasts as long as the connection, as before.
- [`4b1f641`](https://github.com/outfitter-dev/trails/commit/4b1f6413e9813363df76fcdf1b530b4f595c06df): Breaking: one connection may have at most 100 trail calls running at once by default, counting requests and notifications across every frame. A call past the limit does not run: a request answers a `RateLimitError` (`-32603` with `data.category: 'rate_limit'` and `data.retryable: true`) and a notification is dropped. `trails.discover` and `trails.cancel` are not counted. Set `maxConcurrentCalls` on `createRpcHandler`, `createRpcWebSocketHost` or `surface` to raise or lower the limit; when it is unset the limit is 100, or `maxBatchSize` when that is larger. A client that keeps more calls in flight on one connection should retry the refused ones or open another connection.
- [`ef9e52a`](https://github.com/outfitter-dev/trails/commit/ef9e52ab042208a5316bbefbae1529be1cb2ef9e): Serve the RPC surface over standard input and output with the new `@ontrails/rpc/stdio`. `surface(graph)` reads one JSON-RPC message or batch per line and answers with the same methods, limits and errors as the WebSocket host, so editors and local agents can call trails without a socket. The permit comes from `launchCredentials`, as on MCP over stdio. The conformance suite in `@ontrails/rpc/testing` takes two optional host facts, `posture` and `framing`.
- [`4b1f641`](https://github.com/outfitter-dev/trails/commit/4b1f6413e9813363df76fcdf1b530b4f595c06df): Breaking: the RPC WebSocket host follows the network posture that HTTP and MCP over HTTP already use. `resolvePermit` is the only identity source for a connection, and the permit it admits carries `verified` admission. A permit returned by `createContext` is discarded with one warning; the rest of the context still applies. A topo that exposes protected trails needs a resolver: without one `createRpcWebSocketHost` returns a `ValidationError` (`network_surface_missing_verifier`) and `surface` throws it. An upgrade that presents a credential when no resolver is configured closes with 1008 instead of connecting as anonymous. The conformance suite in `@ontrails/rpc/testing` adds cases for both rules, and `@ontrails/rpc` now depends on `@ontrails/permits`. See `docs/migration/permit-identity.md`.
- [`4b1f641`](https://github.com/outfitter-dev/trails/commit/4b1f6413e9813363df76fcdf1b530b4f595c06df): Breaking: the RPC WebSocket host checks where each upgrade request comes from before it reads credentials. `allowedOrigins` lists the origins that may connect and defaults to none, so a browser page must have its origin listed, including a page served from the same host as the endpoint. An `http` or `https` origin compares by scheme, hostname and effective port. An origin with another scheme, such as `tauri://localhost`, `capacitor://localhost` or `chrome-extension://<id>`, is listed exactly as the client sends it. A request without an `Origin` header connects as before, which covers command-line clients, servers and agents. `allowedHosts` optionally limits the request hostnames that accept upgrades; when it is unset any hostname is accepted. A refused request answers `403`. Invalid entries make `createRpcWebSocketHost` return a `ValidationError`. The address `surface` listens on is unchanged; the `url` it returns uses the first `allowedHosts` entry when the list leaves out that address.

### Patch Changes

- [`124bd99`](https://github.com/outfitter-dev/trails/commit/124bd991fa97d3463106abe7f2e830fd82315e22): Add doc comments to exports that had none, including `topo`, `executeTrail`, `Layer`, `schedule` and `webhook`. Editors now show a description for them.
- [`3e39999`](https://github.com/outfitter-dev/trails/commit/3e39999d4ae07f5b8c315a1c6d3afdf77626ac68): Add doc comments to the exports of the remaining packages that had none, and to `AssertionError` in `@ontrails/core`, so editors and the API reference describe them.
- [`84ab2b2`](https://github.com/outfitter-dev/trails/commit/84ab2b2808addab2d312d792a12add7c40fedbd2): Correct the package READMEs against the code: examples that no longer compiled, commands missing their required permit, and stale lists of options, exports and dependencies. New apps from `trails create` now name RPC as a surface that ships, and show the full `trails add trail` command instead of a script that only printed help.
- [`3b7e7fc`](https://github.com/outfitter-dev/trails/commit/3b7e7fc6b965a03ebeef3f1a637a09b27b4e3de8): New apps from `trails create` pin Oxlint 1.93.0. The other packages change only in formatting and in code that the newer lint rules asked to tidy, with no change in behavior.
- [`d4e07c0`](https://github.com/outfitter-dev/trails/commit/d4e07c032d3418cd643be65db48edaee56560b63): Say what each package is for in its npm description, and name the family it belongs to.

## 0.9.0

### Minor Changes

- [`1d61f3e`](https://github.com/outfitter-dev/trails/commit/1d61f3ec2372f64824956daf5768c0a9b68749b6): Generate a typed client from a committed app lock with `trails client generate`. Use the same contract for HTTP and WebSocket calls, compare manifests before sending, and handle typed errors and cancellation. Share request field naming and route derivation with the serving surfaces.

## 0.8.0

No changes in this release.

## 0.7.0

### Patch Changes

- [`eeee154`](https://github.com/outfitter-dev/trails/commit/eeee154362b2c46700704fcfd457b728a91ae7b9): Contribute a canonical `auth.login` trail from static app auth configuration, with an injectable local interaction port and safe receipt output. Carry explicit `allowedSurfaces` availability through shared derivation and stored facts so CLI-only trails stay unavailable through HTTP, MCP, RPC and library exports, including expanded app bindings. Preserve historical `surfaces` hints and make survey, parity and governance readers honor effective availability.

  Resolve CLI aliases against the same available trails in runtime and stored facts. Cloudflare Worker resource selection respects HTTP and MCP availability while retaining resources reached through composition.

## 0.6.0

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.1

No changes in this release.

## 0.4.0

No changes in this release.

## 0.3.0

### Minor Changes

- [`c2d7b13`](https://github.com/outfitter-dev/trails/commit/c2d7b1357b1ebad71c206b62ad6b4832db035832): Add `trails.cancel` and `trails.progress` to the RPC kernel. `trails.cancel` aborts an in-flight request on the same connection through `ctx.abortSignal`; `trails.progress` bridges `ctx.progress` to a server-to-client notification when the host declares the `progress` capability and passes a `send` seam to `run` or `handle`. Connection state now carries a `connectionId`.
- [`b7abe65`](https://github.com/outfitter-dev/trails/commit/b7abe65fad49857e86b363df5bbf9ca6fc4eaab3): Add `@ontrails/rpc/testing` with `createRpcConformanceCases` and `runRpcConformance`: one case set every RPC host runs (trail invocation with HTTP-identical error facts, batches and the reserved `rpc.` prefix, permit-scoped `trails.discover`, identity before upgrade, `trails.cancel`, `trails.progress`, the close-code map, reserved-prefix rejection, and in-flight recovery). The Bun WebSocket host runs it.
- [`639b5a2`](https://github.com/outfitter-dev/trails/commit/639b5a2b04be4739713a91ffe9f610f50ed43d1f): Add `@ontrails/rpc`, the host-agnostic JSON-RPC 2.0 surface kernel: `deriveRpcMethods(graph)` renders trail ids as methods with schemas, examples and layer inputs, and `createRpcHandler(graph, options)` maps serializable connection state plus one inbound frame to outbound frames and effects. Trails run through the shared pipeline; failures carry core's JSON-RPC codes and `data.category`, `data.retryable`, `data.name`. `trails.discover` is the first `trails.*` method; subscription, progress, input and auth methods wait for their host and ADR gates.
- [`374f18d`](https://github.com/outfitter-dev/trails/commit/374f18da952beca3a5967780dc848cd9dafb579f): Add `@ontrails/rpc/websocket`, the Bun WebSocket host for the RPC kernel: `surface(graph, options)` starts `Bun.serve` with the upgrade on `/rpc`, and `createRpcWebSocketHost` returns the `upgrade` and `websocket` pieces to attach to an existing server. Identity resolves before upgrade from `Authorization`, the socket negotiates exactly `trails.v1`, one JSON-RPC message or batch rides per text frame, and connection failures use the documented close codes (1001 draining after `trails.draining`, 1002 protocol, 1008 policy, 1009 size, 1011 internal, 1013 backpressure).

### Patch Changes

- [`dffba59`](https://github.com/outfitter-dev/trails/commit/dffba590dc569d1af8e93fe449ee8be8aa6d689e): Require explicitly authored actor evidence on execution permits, retain optional issuer and finite millisecond expiry, and derive collision-free issuer-qualified subject keys. This is a breaking 0.x shape migration: custom adapters, contexts and inline CLI permits must supply `actors`, including `[]` when no acting party is known.

  Retain validated JWT attester, expiry and current-first actor chains without inventing actor namespaces or trusting caller provenance. Preserve full permits at existing authentication boundaries and update test factories and generated permit commands.

  Carry identity evidence through traces, queries and OTel output. Upgrade version-2 developer trace stores without deleting records; preserve unknown historical actors separately from known empty chains. See the permit identity migration guide for compatibility details.

  The RPC conformance suite's shared writer permit now carries `actors: []`, so hosts running `createRpcConformanceCases` need no change.
