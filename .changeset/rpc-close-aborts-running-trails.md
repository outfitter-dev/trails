---
'@ontrails/rpc': minor
---

A closed WebSocket now aborts the trails still running for it. The kernel adds `disconnect(state)`, which aborts every request and notification in progress for a connection through `ctx.abortSignal`; the Bun WebSocket host calls it on every socket close, including a client hangup and a drain. A custom host calls it from its own close handler.
