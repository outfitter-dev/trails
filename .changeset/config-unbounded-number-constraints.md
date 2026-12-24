---
'@ontrails/config': patch
---

`deriveConfigFields()` no longer reports a `min` or `max` constraint for a number field that has none. They were infinite, which printed as `null` in JSON.
