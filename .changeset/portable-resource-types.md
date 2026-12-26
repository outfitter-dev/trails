---
'@ontrails/blob': patch
'@ontrails/kv': patch
'@ontrails/queue': patch
---

Fix a type error when a trail declares a `kv()`, `blob()` or `queueProducer()` resource in `resources: [...]`. `KvResource`, `BlobResource` and `QueueProducerResource` are now type aliases, so TypeScript accepts them wherever a resource is expected.
