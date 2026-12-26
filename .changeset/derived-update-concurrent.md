---
'@ontrails/core': minor
'@ontrails/store': patch
---

A derived `update` trail no longer undoes a concurrent edit on a store without its own `update`, such as Cloudflare D1 or a JSON file. On a versioned table it writes only if the row is still the one it read, and otherwise starts over from the new row, up to five times. The retry is a detour on `ConflictError`, so it shows in `trails.lock`; run `trails compile` after you upgrade. A detour that you author for `ConflictError` comes first. A row that was deleted in between stays deleted, and the trail returns `NotFoundError`. An update that names no field now returns `ValidationError` there, as it does on Drizzle. An `update` implementation you pass to `crud()` is never retried with the derived one.
