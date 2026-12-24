---
'@ontrails/store': patch
---

The JSON file store throws `ConflictError` when an `upsert` carries an expected `version` and the row no longer exists, as the Drizzle and D1 stores do. Before, it recreated the deleted row at version 1. `createStoreAccessorContractCases` checks this for every versioned table.
