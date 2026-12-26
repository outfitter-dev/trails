---
'@ontrails/cloudflare': patch
---

`z.date()` fields work in D1 stores. The store reads such rows back instead of failing on `get`, `list`, and `remove`, matches a date filter by time, and accepts generated `createdAt` and `updatedAt` declared as dates. Dates inside objects and arrays are covered; a date inside a union or a record is not.
