---
'@ontrails/client': patch
---

A trail whose output is `z.void()` or `z.undefined()` now returns `Result.ok(undefined)` through the client on both the HTTP and WebSocket transports. Before, the client reported the value-less success response as an invalid envelope. A response with no value for a trail whose output schema requires one is still a `ValidationError`.
