---
'@ontrails/topography': patch
---

`createMockTopoStore` now answers two edge cases like the stored reader. `snapshots.list({ before })` returns no snapshots when the `before` id is unknown, and resolves the id among all snapshots when `pinned` is also set. A reference that names both `pin` and `snapshotId` throws the same `ValidationError`.
