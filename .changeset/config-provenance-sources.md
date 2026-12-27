---
'@ontrails/config': minor
---

Report where each config value really came from. `deriveConfigProvenance()` and `appConfig().explain()` now accept `flags` and report `flags` as a source. A value that the schema trims, converts or merges now names the layer that set it instead of `default`.
