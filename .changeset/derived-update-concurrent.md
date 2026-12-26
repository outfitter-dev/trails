---
'@ontrails/core': minor
'@ontrails/store': minor
---

A derived `update` trail no longer undoes a concurrent edit on a store without its own `update`, such as Cloudflare D1 or a JSON file. On a versioned table it writes only if the row is still the one it read, and otherwise starts over from the new row, up to five times. The retry is a detour on `ConflictError`, so it shows in `trails.lock`; run `trails compile` after you upgrade. A detour that you author for `ConflictError` comes first. A row that was deleted in between stays deleted, and the trail returns `NotFoundError`. An update that names no field now returns `ValidationError` there, as it does on Drizzle.

The JSON-file store refuses an `upsert()` that expects a version of a row that no longer exists. Before, it created the row again.
