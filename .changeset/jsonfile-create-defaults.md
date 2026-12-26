---
'@ontrails/store': patch
---

The JSON file store saves the schema defaults of fields left out when `upsert` or `insert` creates a row, as the Drizzle and D1 stores do. A row that `sync()` creates in a table with more fields than its source is therefore complete.
