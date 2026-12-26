---
'@ontrails/cloudflare': minor
---

Breaking: a Queues batch that no eligible trail consumes is returned for retry and reported with `console.warn`. Before, the handler acknowledged the whole batch without running anything, so a consumer queue name that did not match its `queue()` source lost every message. Messages now follow the queue's retry and dead-letter configuration. If you consumed a queue only to discard its messages, add a trail for it or remove the consumer from the wrangler configuration.
