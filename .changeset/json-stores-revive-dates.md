---
'@ontrails/store': minor
---

Breaking: the JSON file store returns `z.date()` fields as dates after a restart and for generated `createdAt` and `updatedAt`, where it returned ISO strings before, and matches a date filter by time. If you worked around the strings with `new Date(row.createdAt)`, that still works; code that calls string methods or compares with a string must use the date. Fields declared as `z.string()` stay strings. Dates inside objects and arrays are covered; a date inside a union or a record is still a string.

Adapter authors can import the same step, `reviveStoredDates`, from `@ontrails/store/adapter-support`.
