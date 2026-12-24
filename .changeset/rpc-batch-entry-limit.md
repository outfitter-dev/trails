---
'@ontrails/rpc': minor
---

Breaking: a JSON-RPC batch may hold at most 100 entries by default. A larger batch answers one `-32600` error with a null id and none of its entries run. Raise or lower the limit with `maxBatchSize` on `createRpcHandler`, `createRpcWebSocketHost` or `surface`; `parseJsonRpcFrame` takes the same option.
