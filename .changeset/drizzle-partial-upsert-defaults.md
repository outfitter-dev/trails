---
'@ontrails/drizzle': minor
---

Breaking: a Drizzle `upsert` that leaves out a field with a schema default keeps the stored value, as the JSON file and D1 stores already do for a field that is left out. Before, updating a row reset every omitted defaulted field. If you relied on that reset, pass the default value explicitly. Defaults still apply when `upsert` creates the row. An `upsert` of an existing versioned row that sets no field still raises its version.
