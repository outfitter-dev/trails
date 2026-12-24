---
'@ontrails/cloudflare': patch
'@ontrails/store': patch
---

`z.date()` fields work in stores that keep entities as JSON. The JSON file store returns dates after a restart instead of ISO strings, and matches a date filter by time. The D1 store reads such rows back instead of failing on `get`, `list`, and `remove`. Dates inside objects and arrays are covered; a date inside a union or a record is still a string. Adapter authors can import the same step, `reviveStoredDates`, from `@ontrails/store/adapter-support`.
