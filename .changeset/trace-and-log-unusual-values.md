---
'@ontrails/observability': patch
---

The dev trace store keeps a record whose attrs hold a BigInt or a circular reference, stored in the same readable form as log metadata. Before, that record was dropped. An `Error` in log metadata or trace attrs is written as its name and message rather than `{}`.
