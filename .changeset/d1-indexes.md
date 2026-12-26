---
'@ontrails/cloudflare': minor
---

The D1 store now creates an index for each field in a table's `indexes`, and `list()` uses it, so a filter on that field no longer reads the whole table. `renderD1SchemaSql()` includes the `CREATE INDEX` statements after each table. Fields whose stored value can differ from the parsed value, such as dates and fields with a default, get no index.

An existing database keeps working without the indexes. To add them, copy the new `CREATE INDEX` lines into a migration. If a test compares your migration with the rendered SQL, it fails until you do.
