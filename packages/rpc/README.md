# @ontrails/rpc

Host-agnostic JSON-RPC 2.0 surface kernel. A trail id is the method name, `params` is the trail input, and failures carry core's JSON-RPC codes with `data.category`, `data.retryable` and `data.name`. Hosts own connections; the kernel owns the protocol. This package also ships two hosts: the Bun WebSocket host in `@ontrails/rpc/websocket` for the network, and the stdio host in `@ontrails/rpc/stdio` for editors and agents on the same machine. No Durable Object host ships yet.

## Usage

```typescript
import { Result, topo, trail } from '@ontrails/core';
import { createRpcHandler } from '@ontrails/rpc';
import { z } from 'zod';

const greet = trail('greet', {
  implementation: (input) => Result.ok({ greeting: `Hello, ${input.name}!` }),
  input: z.object({ name: z.string() }),
  output: z.object({ greeting: z.string() }),
});

const handler = createRpcHandler(topo('app', { greet })).unwrap();
const state = handler.createState();
const step = await handler.handle(
  state,
  '{"jsonrpc":"2.0","id":1,"method":"greet","params":{"name":"Ada"}}'
);
// step.frames[0] → { jsonrpc: '2.0', id: 1, result: { greeting: 'Hello, Ada!' } }
```

## The derive, create ladder

- `deriveRpcMethods(graph, options)` returns the method and channel table as a `Result` without opening anything. It uses the shared surface selection grammar (`include`, `exclude`, `intent`, visibility, `_draft.` exclusion) and rejects any trail id under the reserved `trails.` or `rpc.` prefixes.
- `createRpcHandler(graph, options)` returns the kernel. `admit(state, frame)` parses and validates one inbound frame and records request ids as in flight; `run(state, work)` executes it; `handle` does both; `recover(state)` answers ids still in flight after a wake with `data.outcome: 'unknown'` and never re-runs them; `disconnect(state)` aborts every trail still running for a connection that has closed.
- `surface(graph, options)` from `@ontrails/rpc/websocket` starts `Bun.serve` with the upgrade on `/rpc` (configurable) and returns `{ url, close }`; `createRpcWebSocketHost(graph, options)` returns a `Result` holding `{ handler, upgrade, websocket, drain }` to attach to a server you already run. The package root never opens a connection.
- `surface(graph, options)` from `@ontrails/rpc/stdio` serves this process's standard input and output and returns `{ closed, close }`; `createRpcStdioHost(graph, options)` returns a `Result` holding `{ handler, connect }` to serve any other pair of byte streams.

## Protocol

Full JSON-RPC 2.0: batches, notifications, request and response correlation, and the reserved `rpc.` prefix (answered with method-not-found). One frame carries one message or one batch; parse failures and empty batches answer with a single null-id error. A batch may hold up to `maxBatchSize` entries (default 100); a larger one answers a single null-id `-32600` error and none of its entries run.

One connection may have up to `maxConcurrentCalls` trail calls running at once, counting requests and notifications across every frame it has sent. The default is 100, or `maxBatchSize` when that is larger, so a full batch always fits on an idle connection. A call past the limit does not run: a request answers a `RateLimitError` (`-32603`, `data.category: 'rate_limit'`, `data.retryable: true`) and a notification is dropped. `trails.discover` and `trails.cancel` are not counted. The limit is per connection; the number of connections is the host's to bound.

Per-request framework fields ride in `params._meta`: `version` selects a trail version, `idempotencyKey` is reserved for the retry-safe write path. Typed layer inputs ride in `params` under their rendered field names, using the same collision policy as the MCP rendering.

`trails.discover` returns the protocol version, the host capabilities the kernel was created with, the implemented `trails.*` methods, the trails the connection permit allows (schemas, examples, intent) and the topo's signal ids. Subscription, input and auth methods are not advertised until a host implements them.

`trails.cancel` (`{ id }`) aborts an in-flight request on the same connection through `ctx.abortSignal`; cancellation handles live only in the host process, so after a wake there is nothing to cancel and `recover` has already answered the id. When a connection closes, the host calls `disconnect(state)` and every trail still running for it, including notifications, sees the same abort. Both hosts here do this when a connection closes.

`trails.progress` is a server-to-client notification `{ id, event }` bridged from `ctx.progress`. It is emitted only when the host declared `capabilities.progress` and passed a `send` seam to `run` or `handle`; a host that cannot push omits both and the method is not advertised.

## State and effects

`RpcConnectionState` is plain data: protocol version, the permit the host resolved before upgrade, and in-flight request ids. Effects are plain data too (today only `close`), so a Bun host can keep state in memory while a hibernatable host persists it. Trail logic never sees RPC or WebSocket types.

## WebSocket host

Identity resolves before upgrade from the `Authorization` header through `resolvePermit`, which receives `authorization`, `bearerToken`, `headers` and `requestId`. A malformed `Authorization` header closes `1008` before the resolver runs. Cookies and admission tickets arrive with the auth lane. The host is a network surface and follows the same rules as HTTP and MCP over HTTP: `resolvePermit` is the only identity source, every permit it admits carries `verified` admission, and a permit returned by `createContext` is discarded with one warning on the seeded logger. A topo that exposes protected trails needs a resolver: without one `createRpcWebSocketHost` returns a `ValidationError` (`network_surface_missing_verifier`) and `surface` throws it. Give the host a resolver or `exclude` those trails. The 101 selects exactly `trails.v1`. One JSON-RPC message or batch rides per text frame; binary frames and a missing subprotocol close `1002`.

A permit is good until its `expiresAt`. The first frame after that which asks for anything but `trails.cancel` starts no trail, public trails included: its requests answer an `AuthError` (`data.category: 'auth'`), its notifications are dropped and the socket closes `1008`, which aborts calls still running on it. Reconnect with a current credential. A connection that sends nothing new keeps its running calls. The deadline is exact: a verifier's clock skew allowance applies at upgrade only. A permit with no `expiresAt` lasts as long as the connection. The kernel makes this check and returns the close as an effect, so a custom host gets it by applying effects.

Before it reads credentials, the host checks where an upgrade request comes from. This check grants no identity and sets no CORS headers.

| Option | Meaning | Default |
| --- | --- | --- |
| `allowedOrigins` | Exact origins a page may connect from, such as `https://app.example` or `tauri://localhost` | `[]` |
| `allowedHosts` | Exact request hostnames that accept upgrades, without ports | any hostname |

A request without an `Origin` header passes, so command-line clients, servers and agents connect as before. A request with an `Origin` that is malformed or not listed answers `403` and never upgrades. A page served from the same host as the endpoint must be listed too. An `http` or `https` origin compares scheme, hostname and effective port. An origin with any other scheme, which desktop and mobile webviews and browser extensions send (`tauri://localhost`, `capacitor://localhost`, `chrome-extension://<id>`, `file://`), must be listed exactly as the client sends it and compares as a string. The origin `null` cannot be listed. Set `allowedHosts` to limit the names the endpoint answers on; unlike MCP over HTTP it has no loopback default, because `surface` listens on every interface unless you pass `hostname`. `Bun.serve` takes the request URL from the `Host` header, so `allowedHosts` is the only hostname limit there. The `url` that `surface` returns uses the first `allowedHosts` entry when the list leaves out the address it listens on, with the port it listens on; behind a proxy, give clients the proxy's URL instead. Wildcards, ports in `allowedHosts` and paths in `allowedOrigins` are invalid: `createRpcWebSocketHost` returns a `ValidationError` and `surface` throws it.

Close codes cover connection-level failures only; trail failures stay JSON-RPC errors on the open socket:

| Code | When |
| --- | --- |
| 1000 | Normal close, including client hangup |
| 1001 | Server draining, after a `trails.draining` notification |
| 1002 | Binary frame or wrong subprotocol |
| 1008 | Authentication or policy failure at upgrade, including a credential no resolver can verify, or a request after the permit's `expiresAt` |
| 1009 | Frame over `maxFrameBytes` (default 1 MiB) |
| 1011 | Internal failure in the connection kernel |
| 1013 | Buffered outbound bytes past `backpressureHardLimitBytes` (default 16 MiB) |

`close()` on the surface result drains every socket and waits (up to one second by default) for the close handshakes before stopping the server, so clients receive `trails.draining` and 1001 rather than an abnormal close. `resolvePermit` runs for every upgrade: answer `null` for credential absence so anonymous clients keep public trails, and return an error only for a presented credential that fails verification. A host with no resolver serves public trails to anonymous clients and closes `1008` on any upgrade that presents a credential (`Authorization`, `x-api-key` or `x-auth-token`), since nothing can verify it. Progress notifications are pushed through the socket; subscriptions, `trails.auth` refresh and the soft backpressure threshold wait for the durable subscription work.

## Stdio host

```typescript
import { readLaunchCredentials } from '@ontrails/permits';
import { RPC_CLOSE_CODES, surface } from '@ontrails/rpc/stdio';

import { graph } from './app.js';

const launchCredentials = readLaunchCredentials({
  argv: process.argv.slice(2),
}).unwrap();
const connection = await surface(graph, { launchCredentials });
const { code, reason } = await connection.closed;
if (code !== RPC_CLOSE_CODES.normal) {
  console.error(`Closed with ${code}: ${reason}`);
  process.exitCode = 1;
}
```

One JSON-RPC message or batch rides per line of UTF-8 text, in both directions. Methods, errors, limits and `trails.discover` are the same as on WebSocket. Blank lines are skipped, and a line that is not valid UTF-8 or not JSON answers a parse error. Calls run at once, so answers can arrive in any order: match them by `id`. Standard output carries only JSON-RPC, so an app must write its own output to standard error. The default Trails logger already does.

One process serves one client, and that client started it. So the permit comes from the launch, through the same `launchCredentials` and `assertedKinds` options as MCP over stdio, and it lasts for the connection. A `token` goes to `resolvePermit` once, before the first call. A stated `permit` is accepted only when the app declares no `auth` resource, or when `assertedKinds` allows it. A permit from `createContext` is discarded. With no launch credentials the caller is anonymous: public trails run, and protected ones answer a permission error. `surface` throws when it refuses the launch credentials.

Stdio has no close frame, so the client sees only the end of the output. The host program gets the reason from `closed`, which resolves with a `code` from the table above, a `reason`, and the `error` if there was one:

| Code | When |
| --- | --- |
| 1000 | The client closed its input, or stopped reading. When it left before taking the last answer, `error` says so |
| 1001 | `close()` was called; the client gets `trails.draining` first |
| 1008 | Launch credentials were refused, or the permit has expired |
| 1009 | A line is longer than `maxFrameBytes` (default 1 MiB) |
| 1011 | Internal failure in the connection kernel, or the input failed |
| 1013 | Unread output passed `backpressureHardLimitBytes` (default 16 MiB) |

The client sees the end of standard output when the process exits, because Bun keeps the pipe open until then. A program that serves only this client exits by itself once `closed` resolves. If a server or a timer keeps yours running, exit when `closed` resolves, or the client keeps waiting. An `output` stream that you pass in is closed as soon as the connection ends.

When the client closes its input, calls that are still running get `inputClosedGraceMs` (default 5 seconds) to answer. After that, and on every other close, they are aborted. This lets you pipe requests in: `echo '{"jsonrpc":"2.0","id":1,"method":"trails.discover"}' | bun rpc.ts`.

## Conformance

`@ontrails/rpc/testing` exports `createRpcConformanceCases()` and `runRpcConformance(host)`, mirroring the HTTP adapter conformance precedent. A host implements `RpcConformanceHost` (start a server for a topo, open a connection, drain, close) and every host runs the same cases: trail invocation with the same error facts as HTTP, batches and the reserved `rpc.` prefix, permit-scoped discovery, identity before upgrade, the network posture (a discarded `createContext` permit, and no protected trails or presented credentials without a verifier), cancel, progress, the close-code map, reserved-prefix rejection, and in-flight recovery. The WebSocket and stdio hosts both run the suite in this package; the cases carry no Bun-specific assumptions, so a later host can import them. A host that runs in the caller's own process declares `posture: 'in-process'`: it may start without a verifier, and the cases check that protected calls are still refused. A host that sends one message per line declares `framing: 'lines'`, which skips subprotocol negotiation and expects a parse error for bytes that are not text. A host that cannot push declares `pushes: false` and the progress case asserts silence instead. The in-flight recovery case is kernel-level (wake paths are host-specific); hosts with a wake add their own test on top. Subscription cases extend the suite when durable subscriptions land.
