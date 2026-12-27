---
'@ontrails/drizzle': patch
---

A Drizzle store now says what is wrong with a table that no longer matches its schema. When an existing table lacks a column for a field, every accessor call fails with a `ValidationError` that names the column, and works again once you add it. Before, writes failed with an `InternalError`, and a read could return the column's own name as the value. An old column that must have a value, and a check constraint, also give a `ValidationError`.

A record saved without a value for an `.optional()` field can be read and listed. Before, the row was saved and every later read of it failed. A `NULL` in a field with a default reads as the default.

Removing a row that another row refers to now fails with a `ConflictError`. It was a `ValidationError` that spoke of an insert.
