---
'@ontrails/topography': minor
'@ontrails/trails': patch
---

Keep short objects and arrays on one line in v5 `trails.lock` files. Large branches retain indentation. Both `trails compile` and `trails resolve` use `serializeTrailsLock` for the same canonical bytes. Regenerating an existing lock changes whitespace without changing its parsed contract or hash.
