---
'@ontrails/topography': minor
'@ontrails/trails': minor
---

`trails diff`, `wayfind.diff` and `deriveTopoGraphDiff` now report changes to the overlays in a lock, such as the facts an adapter adds. Each changed namespace gets one entry with the new kind `overlay`. The entry names every fact that was added, removed or changed, with its old and new value.

A new overlay is information. A removed or changed one is a warning, so `trails compile` does not stop on it. CLI aliases live in the `surfaces` overlay, so a removed alias now shows as a warning too.

**Breaking:** The `kind` of a `DiffEntry` can now be `overlay`, so code that handles every kind needs a case for it.

`trails validate` now also names a stale entry that shares its ID with another changed entry of a different kind.
