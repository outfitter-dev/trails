---
'@ontrails/rpc': minor
---

Breaking: one connection may have at most 100 trail calls running at once by default, counting requests and notifications across every frame. A call past the limit does not run: a request answers a `RateLimitError` (`-32603` with `data.category: 'rate_limit'` and `data.retryable: true`) and a notification is dropped. `trails.discover` and `trails.cancel` are not counted. Set `maxConcurrentCalls` on `createRpcHandler`, `createRpcWebSocketHost` or `surface` to raise or lower the limit; when it is unset the limit is 100, or `maxBatchSize` when that is larger. A client that keeps more calls in flight on one connection should retry the refused ones or open another connection.
