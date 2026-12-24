---
'@ontrails/drizzle': patch
'@ontrails/store': patch
---

A Drizzle `upsert` that leaves out a field with a schema default keeps the stored value, as the JSON file and D1 stores already do. Before, updating a row reset every omitted defaulted field. Defaults still apply when `upsert` creates the row.

`createStoreAccessorContractCases` accepts `partialInput`, which adds a case for this behavior.
