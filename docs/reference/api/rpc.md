<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/rpc` exports

JSON-RPC 2.0 surface for Trails, with a derived method table, `trails.*` session methods and hosts for Bun WebSocket and stdio.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/rpc) for full types.

## `@ontrails/rpc`

### `@ontrails/rpc` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createRpcHandler`](../../../packages/rpc/src/kernel.ts) | `createRpcHandler(graph, options?): Result<RpcHandler, Error>` | Create the host-agnostic JSON-RPC kernel for a topo. |
| [`deriveRpcMethods`](../../../packages/rpc/src/methods.ts) | `deriveRpcMethods(graph, options?): Result<RpcMethodTable, Error>` | Derive the JSON-RPC method and channel table from a topo without opening anything. |
| [`isReservedRpcMethod`](../../../packages/rpc/src/protocol.ts) | `isReservedRpcMethod(method): boolean` | Whether a method name is reserved by JSON-RPC itself or by Trails. |
| [`jsonRpcFailure`](../../../packages/rpc/src/protocol.ts) | `jsonRpcFailure(id, code, message, data?): JsonRpcFailure` | Build the JSON-RPC error response for a failed request. |
| [`jsonRpcSuccess`](../../../packages/rpc/src/protocol.ts) | `jsonRpcSuccess(id, result): JsonRpcSuccess` | Build the JSON-RPC success response for a completed request. |
| [`parseJsonRpcFrame`](../../../packages/rpc/src/protocol.ts) | `parseJsonRpcFrame(text, options?): ParseJsonRpcFrameResult` | Parse one inbound frame into validated requests. |

### `@ontrails/rpc` values

| Name | Kind | Description |
| --- | --- | --- |
| [`DEFAULT_RPC_MAX_BATCH_SIZE`](../../../packages/rpc/src/kernel.ts) | `100` | Batch entry limit when a host does not set `maxBatchSize`. |
| [`DEFAULT_RPC_MAX_CONCURRENT_CALLS`](../../../packages/rpc/src/kernel.ts) | `100` | Running-call limit per connection when a host does not set `maxConcurrentCalls`. |
| [`JSON_RPC_INTERNAL_ERROR`](../../../packages/rpc/src/protocol.ts) | `-32603` | JSON-RPC error code for an internal failure or an unknown request outcome. |
| [`JSON_RPC_INVALID_PARAMS`](../../../packages/rpc/src/protocol.ts) | `-32602` | JSON-RPC error code for parameters a method cannot accept. |
| [`JSON_RPC_INVALID_REQUEST`](../../../packages/rpc/src/protocol.ts) | `-32600` | JSON-RPC error code for a message that is not a valid request. |
| [`JSON_RPC_METHOD_NOT_FOUND`](../../../packages/rpc/src/protocol.ts) | `-32601` | JSON-RPC error code for a method the surface does not expose. |
| [`JSON_RPC_PARSE_ERROR`](../../../packages/rpc/src/protocol.ts) | `-32700` | JSON-RPC error code for a frame that is not valid JSON. |
| [`JSON_RPC_RESERVED_PREFIX`](../../../packages/rpc/src/protocol.ts) | `'rpc.'` | JSON-RPC 2.0 reserves this prefix for protocol extensions. |
| [`RPC_FRAMEWORK_METHODS`](../../../packages/rpc/src/methods.ts) | constant | Framework methods implemented by the kernel today; never advertise ahead of implementation. |
| [`RPC_FRAMEWORK_PREFIX`](../../../packages/rpc/src/protocol.ts) | `'trails.'` | Methods under this prefix belong to the framework, never to a trail id. |
| [`RPC_META_PARAM`](../../../packages/rpc/src/methods.ts) | `'_meta'` | Reserved `params` key carrying per-request framework fields. |
| [`RPC_SUBPROTOCOL`](../../../packages/rpc/src/protocol.ts) | `'trails.v1'` | The WebSocket subprotocol every RPC host negotiates. |

### `@ontrails/rpc` types

| Name | Description |
| --- | --- |
| [`CreateRpcHandlerOptions`](../../../packages/rpc/src/kernel.ts) | Options for `createRpcHandler`: trail selection, context, resources and capabilities. |
| [`DeriveRpcMethodsOptions`](../../../packages/rpc/src/methods.ts) | Options for `deriveRpcMethods`: which trails to expose and which layers to add. |
| [`JsonRpcErrorObject`](../../../packages/rpc/src/protocol.ts) | Code, message and optional data describing why a JSON-RPC request failed. |
| [`JsonRpcFailure`](../../../packages/rpc/src/protocol.ts) | JSON-RPC response for a request that failed. |
| [`JsonRpcFrame`](../../../packages/rpc/src/protocol.ts) | One outbound frame: a single message or a batch of them. |
| [`JsonRpcId`](../../../packages/rpc/src/protocol.ts) | Identifier that matches a JSON-RPC response to its request. |
| [`JsonRpcMessage`](../../../packages/rpc/src/protocol.ts) | Anything the kernel can emit toward a client. |
| [`JsonRpcRequest`](../../../packages/rpc/src/protocol.ts) | JSON-RPC request, or a notification when it has no `id`. |
| [`JsonRpcResponse`](../../../packages/rpc/src/protocol.ts) | JSON-RPC response, either a success or a failure. |
| [`JsonRpcSuccess`](../../../packages/rpc/src/protocol.ts) | JSON-RPC response carrying the result of a successful request. |
| [`ParseJsonRpcFrameOptions`](../../../packages/rpc/src/protocol.ts) | Limits applied while parsing one inbound frame. |
| [`ParseJsonRpcFrameResult`](../../../packages/rpc/src/protocol.ts) | Result of `parseJsonRpcFrame`: a parsed frame or an error response to send. |
| [`ParsedJsonRpcFrame`](../../../packages/rpc/src/protocol.ts) | Requests found in one inbound frame, each marked valid or invalid. |
| [`ParsedJsonRpcRequest`](../../../packages/rpc/src/protocol.ts) | One entry from an inbound frame, either valid or with an error response. |
| [`RpcAdmission`](../../../packages/rpc/src/kernel.ts) | Work admitted from one inbound frame, ready to run. |
| [`RpcAdmittedWork`](../../../packages/rpc/src/kernel.ts) | Valid requests from one inbound frame, ready for the kernel to run. |
| [`RpcConnectionState`](../../../packages/rpc/src/kernel.ts) | Plain, serializable per-connection state. |
| [`RpcDiscoverResult`](../../../packages/rpc/src/kernel.ts) | Result of `trails.discover`: the methods, trails and signals a client can see. |
| [`RpcDiscoveredTrail`](../../../packages/rpc/src/kernel.ts) | One trail listed by `trails.discover`, with its schemas and examples. |
| [`RpcEffect`](../../../packages/rpc/src/kernel.ts) | Plain data describing something the host must do; the kernel never does it. |
| [`RpcFrameworkMethod`](../../../packages/rpc/src/methods.ts) | A `trails.*` method the kernel implements and advertises. |
| [`RpcFrameworkMethodName`](../../../packages/rpc/src/methods.ts) | Names of the RPC methods that Trails itself provides. |
| [`RpcHandler`](../../../packages/rpc/src/kernel.ts) | The host-independent kernel: pure data in, pure data out. |
| [`RpcHostCapabilities`](../../../packages/rpc/src/kernel.ts) | Host capabilities advertised by `trails.discover`; false until a host implements the push side. |
| [`RpcInFlightId`](../../../packages/rpc/src/kernel.ts) | Request ids the kernel tracks between admission and completion. |
| [`RpcLayerInputRendering`](../../../packages/rpc/src/methods.ts) | How one typed layer's input fields ride inside a trail method's `params`. |
| [`RpcMethodTable`](../../../packages/rpc/src/methods.ts) | The derived method and channel table a host mounts. |
| [`RpcRunHost`](../../../packages/rpc/src/kernel.ts) | What a host offers the kernel while work runs. |
| [`RpcSignalChannel`](../../../packages/rpc/src/methods.ts) | Signal from the topo, as listed in the RPC method table. |
| [`RpcStepResult`](../../../packages/rpc/src/kernel.ts) | New connection state, outbound frames and host actions from one kernel step. |
| [`RpcTrailMethod`](../../../packages/rpc/src/methods.ts) | One trail rendered as a JSON-RPC method: the trail id is the method name. |

## `@ontrails/rpc/protocol`

### `@ontrails/rpc/protocol` functions

| Name | Call | Description |
| --- | --- | --- |
| [`isReservedRpcMethod`](../../../packages/rpc/src/protocol.ts) | `isReservedRpcMethod(method): boolean` | Whether a method name is reserved by JSON-RPC itself or by Trails. |
| [`jsonRpcFailure`](../../../packages/rpc/src/protocol.ts) | `jsonRpcFailure(id, code, message, data?): JsonRpcFailure` | Build the JSON-RPC error response for a failed request. |
| [`jsonRpcSuccess`](../../../packages/rpc/src/protocol.ts) | `jsonRpcSuccess(id, result): JsonRpcSuccess` | Build the JSON-RPC success response for a completed request. |
| [`parseJsonRpcFrame`](../../../packages/rpc/src/protocol.ts) | `parseJsonRpcFrame(text, options?): ParseJsonRpcFrameResult` | Parse one inbound frame into validated requests. |

### `@ontrails/rpc/protocol` values

| Name | Kind | Description |
| --- | --- | --- |
| [`JSON_RPC_INTERNAL_ERROR`](../../../packages/rpc/src/protocol.ts) | `-32603` | JSON-RPC error code for an internal failure or an unknown request outcome. |
| [`JSON_RPC_INVALID_PARAMS`](../../../packages/rpc/src/protocol.ts) | `-32602` | JSON-RPC error code for parameters a method cannot accept. |
| [`JSON_RPC_INVALID_REQUEST`](../../../packages/rpc/src/protocol.ts) | `-32600` | JSON-RPC error code for a message that is not a valid request. |
| [`JSON_RPC_METHOD_NOT_FOUND`](../../../packages/rpc/src/protocol.ts) | `-32601` | JSON-RPC error code for a method the surface does not expose. |
| [`JSON_RPC_PARSE_ERROR`](../../../packages/rpc/src/protocol.ts) | `-32700` | JSON-RPC error code for a frame that is not valid JSON. |
| [`JSON_RPC_RESERVED_PREFIX`](../../../packages/rpc/src/protocol.ts) | `'rpc.'` | JSON-RPC 2.0 reserves this prefix for protocol extensions. |
| [`RPC_FRAMEWORK_PREFIX`](../../../packages/rpc/src/protocol.ts) | `'trails.'` | Methods under this prefix belong to the framework, never to a trail id. |
| [`RPC_SUBPROTOCOL`](../../../packages/rpc/src/protocol.ts) | `'trails.v1'` | The WebSocket subprotocol every RPC host negotiates. |

### `@ontrails/rpc/protocol` types

| Name | Description |
| --- | --- |
| [`InvalidJsonRpcRequest`](../../../packages/rpc/src/protocol.ts) | A request whose shape failed validation, with the best id we could salvage. |
| [`JsonRpcErrorObject`](../../../packages/rpc/src/protocol.ts) | Code, message and optional data describing why a JSON-RPC request failed. |
| [`JsonRpcFailure`](../../../packages/rpc/src/protocol.ts) | JSON-RPC response for a request that failed. |
| [`JsonRpcFrame`](../../../packages/rpc/src/protocol.ts) | One outbound frame: a single message or a batch of them. |
| [`JsonRpcId`](../../../packages/rpc/src/protocol.ts) | Identifier that matches a JSON-RPC response to its request. |
| [`JsonRpcMessage`](../../../packages/rpc/src/protocol.ts) | Anything the kernel can emit toward a client. |
| [`JsonRpcRequest`](../../../packages/rpc/src/protocol.ts) | JSON-RPC request, or a notification when it has no `id`. |
| [`JsonRpcResponse`](../../../packages/rpc/src/protocol.ts) | JSON-RPC response, either a success or a failure. |
| [`JsonRpcSuccess`](../../../packages/rpc/src/protocol.ts) | JSON-RPC response carrying the result of a successful request. |
| [`ParseJsonRpcFrameOptions`](../../../packages/rpc/src/protocol.ts) | Limits applied while parsing one inbound frame. |
| [`ParseJsonRpcFrameResult`](../../../packages/rpc/src/protocol.ts) | Result of `parseJsonRpcFrame`: a parsed frame or an error response to send. |
| [`ParsedJsonRpcFrame`](../../../packages/rpc/src/protocol.ts) | Requests found in one inbound frame, each marked valid or invalid. |
| [`ParsedJsonRpcRequest`](../../../packages/rpc/src/protocol.ts) | One entry from an inbound frame, either valid or with an error response. |
| [`ValidJsonRpcRequest`](../../../packages/rpc/src/protocol.ts) | Entry from an inbound frame that passed request validation. |

## `@ontrails/rpc/stdio`

### `@ontrails/rpc/stdio` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createRpcStdioHost`](../../../packages/rpc/src/stdio.ts) | `createRpcStdioHost(graph, options?): Result<RpcStdioHost, Error>` | Build the newline-delimited host for the RPC kernel without touching this process's standard streams. |
| [`surface`](../../../packages/rpc/src/stdio.ts) | `surface(graph, options?): Promise<RpcStdioConnection>` | Serve the RPC surface on this process's standard input and output. |

### `@ontrails/rpc/stdio` values

| Name | Kind | Description |
| --- | --- | --- |
| [`RPC_CLOSE_CODES`](../../../packages/rpc/src/connection.ts) | constant | Close codes for connection-level failures, shared by every host. |

### `@ontrails/rpc/stdio` types

| Name | Description |
| --- | --- |
| [`ResolveRpcPermit`](../../../packages/rpc/src/connection.ts) | Function that turns the credentials a host read into a connection permit. |
| [`ResolveRpcPermitInput`](../../../packages/rpc/src/connection.ts) | Credentials the host read before it opened the connection: the upgrade request's headers on WebSocket, the launch token on stdio. |
| [`RpcCloseCode`](../../../packages/rpc/src/connection.ts) | Close codes an RPC host can use. |
| [`RpcStdioClose`](../../../packages/rpc/src/stdio.ts) | Why a stdio connection ended. |
| [`RpcStdioConnection`](../../../packages/rpc/src/stdio.ts) | One client on a pair of streams. |
| [`RpcStdioHost`](../../../packages/rpc/src/stdio.ts) | Newline-delimited host for the RPC kernel. |
| [`RpcStdioOptions`](../../../packages/rpc/src/stdio.ts) | Options for `createRpcStdioHost`: trail selection, the launch's credentials, and size and call limits. |
| [`RpcStdioStreams`](../../../packages/rpc/src/stdio.ts) | The two byte streams a stdio connection runs over. |
| [`SurfaceRpcStdioOptions`](../../../packages/rpc/src/stdio.ts) | Options for the stdio `surface` function. |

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
| [`RpcConformanceCase`](../../../packages/rpc/src/testing.ts) | One named protocol check that every RPC host should pass. |
| [`RpcConformanceConnectInit`](../../../packages/rpc/src/testing.ts) | Subprotocols and headers a conformance case uses to open a connection. |
| [`RpcConformanceConnection`](../../../packages/rpc/src/testing.ts) | Client connection that conformance cases use to exchange frames. |
| [`RpcConformanceHost`](../../../packages/rpc/src/testing.ts) | Adapter that lets the conformance cases start and test an RPC host. |
| [`RpcConformanceHostOptions`](../../../packages/rpc/src/testing.ts) | Options a conformance case passes when it starts the host's server. |
| [`RpcConformanceServer`](../../../packages/rpc/src/testing.ts) | Running RPC server that conformance cases connect to, drain and close. |

## `@ontrails/rpc/websocket`

### `@ontrails/rpc/websocket` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createRpcWebSocketHost`](../../../packages/rpc/src/websocket.ts) | `createRpcWebSocketHost(graph, options?): Result<RpcWebSocketHost, Error>` | Build the Bun WebSocket host for the RPC kernel without starting a server. |
| [`surface`](../../../packages/rpc/src/websocket.ts) | `surface(graph, options?): Promise<SurfaceRpcWebSocketResult>` | Start a Bun server that hosts the RPC surface over WebSocket. |

### `@ontrails/rpc/websocket` values

| Name | Kind | Description |
| --- | --- | --- |
| [`RPC_CLOSE_CODES`](../../../packages/rpc/src/connection.ts) | constant | Close codes for connection-level failures, shared by every host. |

### `@ontrails/rpc/websocket` types

| Name | Description |
| --- | --- |
| [`ResolveRpcPermit`](../../../packages/rpc/src/connection.ts) | Function that turns the credentials a host read into a connection permit. |
| [`ResolveRpcPermitInput`](../../../packages/rpc/src/connection.ts) | Credentials the host read before it opened the connection: the upgrade request's headers on WebSocket, the launch token on stdio. |
| [`RpcCloseCode`](../../../packages/rpc/src/connection.ts) | Close codes an RPC host can use. |
| [`RpcSocketData`](../../../packages/rpc/src/websocket.ts) | Per-socket data Bun carries on `ws.data`. |
| [`RpcWebSocketHost`](../../../packages/rpc/src/websocket.ts) | Bun WebSocket host that upgrades requests, handles frames and drains sockets. |
| [`RpcWebSocketOptions`](../../../packages/rpc/src/websocket.ts) | Options for `createRpcWebSocketHost`: path, permit resolution, size and call limits, and the Host and Origin checks on an upgrade. |
| [`SurfaceRpcWebSocketOptions`](../../../packages/rpc/src/websocket.ts) | Options for the WebSocket `surface` function, including where it listens. |
| [`SurfaceRpcWebSocketResult`](../../../packages/rpc/src/websocket.ts) | Running RPC server, with its WebSocket URL and a function to close it. |
