---
'@ontrails/cloudflare': patch
'@ontrails/drizzle': patch
'@ontrails/store': minor
---

D1 and SQLite stores run a schema's transforms once, on the values a write supplies. Before, every read ran them again on the stored value, and so did a write that started from a stored row, so a transform that adds a prefix added it again each time. Reads still bring back dates, fill in the defaults of fields added later and check the row. An update leaves the fields it does not name as they were saved.

A row saved before its field got a transform, such as `trim()` or `toLowerCase()`, is now read as it was saved. Write the field again to transform it.

For adapter authors, `@ontrails/store/adapter-support` adds `readStoredEntity` and `mergeStoredEntity`, and `@ontrails/store/testing` adds `createSavedValueContractCases`.
