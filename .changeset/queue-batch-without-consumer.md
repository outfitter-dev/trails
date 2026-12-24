---
'@ontrails/cloudflare': patch
---

Return a Queues batch for retry when no eligible trail consumes that queue, and report the queue name with `console.warn`. Before, the handler acknowledged the whole batch without running anything, so a consumer queue name that did not match its `queue()` source lost every message. Messages now follow the queue's retry and dead-letter configuration.
