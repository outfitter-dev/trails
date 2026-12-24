<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/rpc` exports

Host-agnostic JSON-RPC 2.0 surface kernel for Trails: derived method table, trails.\* session methods, and serializable connection state.

Every name the package exports, by import path. See the [API reference](../../api-reference.md) for the other packages, and the [package source](../../../packages/rpc) for full types.

## `@ontrails/rpc`

### `@ontrails/rpc` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createRpcHandler`](../../../packages/rpc/src/kernel.ts) | `createRpcHandler(graph, options?): Result<RpcHandler, Error>` | Create the host-agnostic JSON-RPC kernel for a topo. |
| [`deriveRpcMethods`](../../../packages/rpc/src/methods.ts) | `deriveRpcMethods(graph, options?): Result<RpcMethodTable, Error>` | Derive the JSON-RPC method and channel table from a topo without opening anything. |
| [`isReservedRpcMethod`](../../../packages/rpc/src/protocol.ts) | `isReservedRpcMethod(method): boolean` | Whether a method name is reserved by JSON-RPC itself or by Trails. |
| [`jsonRpcFailure`](../../../packages/rpc/src/protocol.ts) | `jsonRpcFailure(id, code, message, data?): JsonRpcFailure` | |
| [`jsonRpcSuccess`](../../../packages/rpc/src/protocol.ts) | `jsonRpcSuccess(id, result): JsonRpcSuccess` | |
| [`parseJsonRpcFrame`](../../../packages/rpc/src/protocol.ts) | `parseJsonRpcFrame(text, options?): ParseJsonRpcFrameResult` | Parse one inbound frame into validated requests. |

### `@ontrails/rpc` values

| Name | Kind | Description |
| --- | --- | --- |
| [`DEFAULT_RPC_MAX_BATCH_SIZE`](../../../packages/rpc/src/kernel.ts) | `100` | Batch entry limit when a host does not set `maxBatchSize`. |
| [`DEFAULT_RPC_MAX_CONCURRENT_CALLS`](../../../packages/rpc/src/kernel.ts) | `100` | Running-call limit per connection when a host does not set `maxConcurrentCalls`. |
| [`JSON_RPC_INTERNAL_ERROR`](../../../packages/rpc/src/protocol.ts) | `-32603` | |
| [`JSON_RPC_INVALID_PARAMS`](../../../packages/rpc/src/protocol.ts) | `-32602` | |
| [`JSON_RPC_INVALID_REQUEST`](../../../packages/rpc/src/protocol.ts) | `-32600` | |
| [`JSON_RPC_METHOD_NOT_FOUND`](../../../packages/rpc/src/protocol.ts) | `-32601` | |
| [`JSON_RPC_PARSE_ERROR`](../../../packages/rpc/src/protocol.ts) | `-32700` | |
| [`JSON_RPC_RESERVED_PREFIX`](../../../packages/rpc/src/protocol.ts) | `'rpc.'` | JSON-RPC 2.0 reserves this prefix for protocol extensions. |
| [`RPC_FRAMEWORK_METHODS`](../../../packages/rpc/src/methods.ts) | constant | Framework methods implemented by the kernel today; never advertise ahead of implementation. |
| [`RPC_FRAMEWORK_PREFIX`](../../../packages/rpc/src/protocol.ts) | `'trails.'` | Methods under this prefix belong to the framework, never to a trail id. |
| [`RPC_META_PARAM`](../../../packages/rpc/src/methods.ts) | `'_meta'` | Reserved `params` key carrying per-request framework fields. |
| [`RPC_SUBPROTOCOL`](../../../packages/rpc/src/protocol.ts) | `'trails.v1'` | The WebSocket subprotocol every RPC host negotiates. |

### `@ontrails/rpc` types

| Name | Description |
| --- | --- |
| [`CreateRpcHandlerOptions`](../../../packages/rpc/src/kernel.ts) | |
| [`DeriveRpcMethodsOptions`](../../../packages/rpc/src/methods.ts) | |
| [`JsonRpcErrorObject`](../../../packages/rpc/src/protocol.ts) | |
| [`JsonRpcFailure`](../../../packages/rpc/src/protocol.ts) | |
| [`JsonRpcFrame`](../../../packages/rpc/src/protocol.ts) | One outbound frame: a single message or a batch of them. |
| [`JsonRpcId`](../../../packages/rpc/src/protocol.ts) | |
| [`JsonRpcMessage`](../../../packages/rpc/src/protocol.ts) | Anything the kernel can emit toward a client. |
| [`JsonRpcRequest`](../../../packages/rpc/src/protocol.ts) | |
| [`JsonRpcResponse`](../../../packages/rpc/src/protocol.ts) | |
| [`JsonRpcSuccess`](../../../packages/rpc/src/protocol.ts) | |
| [`ParseJsonRpcFrameOptions`](../../../packages/rpc/src/protocol.ts) | Limits applied while parsing one inbound frame. |
| [`ParseJsonRpcFrameResult`](../../../packages/rpc/src/protocol.ts) | |
| [`ParsedJsonRpcFrame`](../../../packages/rpc/src/protocol.ts) | |
| [`ParsedJsonRpcRequest`](../../../packages/rpc/src/protocol.ts) | |
| [`RpcAdmission`](../../../packages/rpc/src/kernel.ts) | Work admitted from one inbound frame, ready to run. |
| [`RpcAdmittedWork`](../../../packages/rpc/src/kernel.ts) | |
| [`RpcConnectionState`](../../../packages/rpc/src/kernel.ts) | Plain, serializable per-connection state. |
| [`RpcDiscoverResult`](../../../packages/rpc/src/kernel.ts) | |
| [`RpcDiscoveredTrail`](../../../packages/rpc/src/kernel.ts) | |
| [`RpcEffect`](../../../packages/rpc/src/kernel.ts) | Plain data describing something the host must do; the kernel never does it. |
| [`RpcFrameworkMethod`](../../../packages/rpc/src/methods.ts) | A `trails.*` method the kernel implements and advertises. |
| [`RpcFrameworkMethodName`](../../../packages/rpc/src/methods.ts) | |
| [`RpcHandler`](../../../packages/rpc/src/kernel.ts) | The host-independent kernel: pure data in, pure data out. |
| [`RpcHostCapabilities`](../../../packages/rpc/src/kernel.ts) | Host capabilities advertised by `trails.discover`; false until a host implements the push side. |
| [`RpcInFlightId`](../../../packages/rpc/src/kernel.ts) | Request ids the kernel tracks between admission and completion. |
| [`RpcLayerInputRendering`](../../../packages/rpc/src/methods.ts) | How one typed layer's input fields ride inside a trail method's `params`. |
| [`RpcMethodTable`](../../../packages/rpc/src/methods.ts) | The derived method and channel table a host mounts. |
| [`RpcRunHost`](../../../packages/rpc/src/kernel.ts) | What a host offers the kernel while work runs. |
| [`RpcSignalChannel`](../../../packages/rpc/src/methods.ts) | |
| [`RpcStepResult`](../../../packages/rpc/src/kernel.ts) | |
| [`RpcTrailMethod`](../../../packages/rpc/src/methods.ts) | One trail rendered as a JSON-RPC method: the trail id is the method name. |

## `@ontrails/rpc/protocol`

### `@ontrails/rpc/protocol` functions

| Name | Call | Description |
| --- | --- | --- |
| [`isReservedRpcMethod`](../../../packages/rpc/src/protocol.ts) | `isReservedRpcMethod(method): boolean` | Whether a method name is reserved by JSON-RPC itself or by Trails. |
| [`jsonRpcFailure`](../../../packages/rpc/src/protocol.ts) | `jsonRpcFailure(id, code, message, data?): JsonRpcFailure` | |
| [`jsonRpcSuccess`](../../../packages/rpc/src/protocol.ts) | `jsonRpcSuccess(id, result): JsonRpcSuccess` | |
| [`parseJsonRpcFrame`](../../../packages/rpc/src/protocol.ts) | `parseJsonRpcFrame(text, options?): ParseJsonRpcFrameResult` | Parse one inbound frame into validated requests. |

### `@ontrails/rpc/protocol` values

| Name | Kind | Description |
| --- | --- | --- |
| [`JSON_RPC_INTERNAL_ERROR`](../../../packages/rpc/src/protocol.ts) | `-32603` | |
| [`JSON_RPC_INVALID_PARAMS`](../../../packages/rpc/src/protocol.ts) | `-32602` | |
| [`JSON_RPC_INVALID_REQUEST`](../../../packages/rpc/src/protocol.ts) | `-32600` | |
| [`JSON_RPC_METHOD_NOT_FOUND`](../../../packages/rpc/src/protocol.ts) | `-32601` | |
| [`JSON_RPC_PARSE_ERROR`](../../../packages/rpc/src/protocol.ts) | `-32700` | |
| [`JSON_RPC_RESERVED_PREFIX`](../../../packages/rpc/src/protocol.ts) | `'rpc.'` | JSON-RPC 2.0 reserves this prefix for protocol extensions. |
| [`RPC_FRAMEWORK_PREFIX`](../../../packages/rpc/src/protocol.ts) | `'trails.'` | Methods under this prefix belong to the framework, never to a trail id. |
| [`RPC_SUBPROTOCOL`](../../../packages/rpc/src/protocol.ts) | `'trails.v1'` | The WebSocket subprotocol every RPC host negotiates. |

### `@ontrails/rpc/protocol` types

| Name | Description |
| --- | --- |
| [`InvalidJsonRpcRequest`](../../../packages/rpc/src/protocol.ts) | A request whose shape failed validation, with the best id we could salvage. |
| [`JsonRpcErrorObject`](../../../packages/rpc/src/protocol.ts) | |
| [`JsonRpcFailure`](../../../packages/rpc/src/protocol.ts) | |
| [`JsonRpcFrame`](../../../packages/rpc/src/protocol.ts) | One outbound frame: a single message or a batch of them. |
| [`JsonRpcId`](../../../packages/rpc/src/protocol.ts) | |
| [`JsonRpcMessage`](../../../packages/rpc/src/protocol.ts) | Anything the kernel can emit toward a client. |
| [`JsonRpcRequest`](../../../packages/rpc/src/protocol.ts) | |
| [`JsonRpcResponse`](../../../packages/rpc/src/protocol.ts) | |
| [`JsonRpcSuccess`](../../../packages/rpc/src/protocol.ts) | |
| [`ParseJsonRpcFrameOptions`](../../../packages/rpc/src/protocol.ts) | Limits applied while parsing one inbound frame. |
| [`ParseJsonRpcFrameResult`](../../../packages/rpc/src/protocol.ts) | |
| [`ParsedJsonRpcFrame`](../../../packages/rpc/src/protocol.ts) | |
| [`ParsedJsonRpcRequest`](../../../packages/rpc/src/protocol.ts) | |
| [`ValidJsonRpcRequest`](../../../packages/rpc/src/protocol.ts) | |

## `@ontrails/rpc/testing`

### `@ontrails/rpc/testing` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createRpcConformanceCases`](../../../packages/rpc/src/testing.ts) | `createRpcConformanceCases(): readonly RpcConformanceCase[]` | The shared RPC conformance cases. |
| [`createRpcConformanceTopo`](../../../packages/rpc/src/testing.ts) | `createRpcConformanceTopo(): Topo` | The topo every conformance case runs against. |
| [`runRpcConformance`](../../../packages/rpc/src/testing.ts) | `runRpcConformance(host, cases?): void` | Register the conformance cases as a `bun:test` suite for one host. |

### `@ontrails/rpc/testing` types

| Name | Description |
| --- | --- |
| [`RpcConformanceCase`](../../../packages/rpc/src/testing.ts) | |
| [`RpcConformanceConnectInit`](../../../packages/rpc/src/testing.ts) | |
| [`RpcConformanceConnection`](../../../packages/rpc/src/testing.ts) | |
| [`RpcConformanceHost`](../../../packages/rpc/src/testing.ts) | |
| [`RpcConformanceHostOptions`](../../../packages/rpc/src/testing.ts) | Options a conformance case passes when it starts the host's server. |
| [`RpcConformanceServer`](../../../packages/rpc/src/testing.ts) | |

## `@ontrails/rpc/websocket`

### `@ontrails/rpc/websocket` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createRpcWebSocketHost`](../../../packages/rpc/src/websocket.ts) | `createRpcWebSocketHost(graph, options?): Result<RpcWebSocketHost, Error>` | Build the Bun WebSocket host for the RPC kernel without starting a server. |
| [`surface`](../../../packages/rpc/src/websocket.ts) | `surface(graph, options?): Promise<SurfaceRpcWebSocketResult>` | Start a Bun server that hosts the RPC surface over WebSocket. |

### `@ontrails/rpc/websocket` values

| Name | Kind | Description |
| --- | --- | --- |
| [`RPC_CLOSE_CODES`](../../../packages/rpc/src/websocket.ts) | constant | WebSocket close codes for connection-level failures. |

### `@ontrails/rpc/websocket` types

| Name | Description |
| --- | --- |
| [`ResolveRpcPermit`](../../../packages/rpc/src/websocket.ts) | |
| [`ResolveRpcPermitInput`](../../../packages/rpc/src/websocket.ts) | Credentials the host read before upgrade; verification belongs to the resolver. |
| [`RpcCloseCode`](../../../packages/rpc/src/websocket.ts) | |
| [`RpcSocketData`](../../../packages/rpc/src/websocket.ts) | Per-socket data Bun carries on `ws.data`. |
| [`RpcWebSocketHost`](../../../packages/rpc/src/websocket.ts) | |
| [`RpcWebSocketOptions`](../../../packages/rpc/src/websocket.ts) | |
| [`SurfaceRpcWebSocketOptions`](../../../packages/rpc/src/websocket.ts) | |
| [`SurfaceRpcWebSocketResult`](../../../packages/rpc/src/websocket.ts) | |
