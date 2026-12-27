<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/client` exports

Typed HTTP and WebSocket client generated from a committed app lock, with contract drift detection.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/client) for full types.

## `@ontrails/client`

### `@ontrails/client` functions

| Name | Call | Description |
| --- | --- | --- |
| [`compareContract`](../../../packages/client/src/client.ts) | `compareContract(client, server): ContractComparison` | Compare explicit app manifests. |
| [`createClient`](../../../packages/client/src/client.ts) | `createClient(options): Client<T>` | Call the current remote contract. |
| [`fetchTransport`](../../../packages/client/src/fetch.ts) | `fetchTransport(options): ClientTransport` | Create the browser-safe transport for the Trails HTTP surface. |
| [`webSocketTransport`](../../../packages/client/src/websocket.ts) | `webSocketTransport(options): ClientTransport` | Create a one-socket-per-call client for the Trails JSON-RPC surface. |

### `@ontrails/client` types

| Name | Description |
| --- | --- |
| [`Client`](../../../packages/client/src/types.ts) | The call signature is independent of the selected wire protocol. |
| [`ClientCallOptions`](../../../packages/client/src/types.ts) | Options for one call. |
| [`ClientContract`](../../../packages/client/src/types.ts) | Generated module boundary. |
| [`ClientManifest`](../../../packages/client/src/types.ts) | Hash evidence from a single app lock. |
| [`ClientOptions`](../../../packages/client/src/client.ts) | Omit the optional server manifest to make calls without a compatibility assertion. |
| [`ClientProcedures`](../../../packages/client/src/types.ts) | Type-only correspondence between current trail IDs, requests and replies. |
| [`ClientTrail`](../../../packages/client/src/types.ts) | Public facts needed to place a request. |
| [`ClientTransport`](../../../packages/client/src/types.ts) | Surface-specific wire handling. |
| [`ClientTransportRequest`](../../../packages/client/src/types.ts) | A single flattened call, after local eligibility and input checks. |
| [`ContractComparison`](../../../packages/client/src/client.ts) | Compared from the caller's perspective. |
| [`CreateClientSocket`](../../../packages/client/src/websocket.ts) | Function that opens the WebSocket used for a client call. |
| [`FetchCredential`](../../../packages/client/src/fetch.ts) | A bearer token, `undefined` for an anonymous call, or a Result whose error is returned to the caller unchanged (for example a stored-credential source asking the user to sign in again). |
| [`FetchTransportOptions`](../../../packages/client/src/fetch.ts) | Options for `fetchTransport`: server address, credential source and fetch function. |
| [`WebSocketTransportOptions`](../../../packages/client/src/websocket.ts) | Options for `webSocketTransport`: server address and how to open the socket. |

## `@ontrails/client/cli`

### `@ontrails/client/cli` functions

| Name | Call | Description |
| --- | --- | --- |
| [`deriveRemoteCliCommands`](../../../packages/client/src/cli.ts) | `deriveRemoteCliCommands(options): Result<CliCommand[], Error>` | Derive standard CLI flags, positional arguments and locked routes for a remote host. |

### `@ontrails/client/cli` types

| Name | Description |
| --- | --- |
| [`RemoteCliOptions`](../../../packages/client/src/cli.ts) | Bind standard CLI routes to the same client and optional manifest as direct calls. |

## `@ontrails/client/generate`

### `@ontrails/client/generate` functions

| Name | Call | Description |
| --- | --- | --- |
| [`deriveClientContract`](../../../packages/client/src/generate.ts) | `deriveClientContract(lock): Result<ClientContract, TrailsError>` | Derive callable trails and comparison evidence without writing a module. |
| [`generateClient`](../../../packages/client/src/generate.ts) | `generateClient(lock): Result<string, TrailsError>` | Generate a deterministic, current-version client from a decoded app lock. |
| [`isGeneratedClient`](../../../packages/client/src/generate.ts) | `isGeneratedClient(source): boolean` | Only replace files still identical to their generated content. |
