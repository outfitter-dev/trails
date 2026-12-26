---
'@ontrails/observability': patch
---

An `Error` in log metadata or trace attrs is written with its name and message as well as its own fields, such as `code`, `category`, `retryable`, and `context`. Before, the message was missing, and a plain `Error` printed as `{}`. The dev trace store keeps a record whose attrs hold a BigInt or a circular reference, stored in the same readable form as log metadata. Before, that record was dropped.
