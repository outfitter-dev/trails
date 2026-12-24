---
'@ontrails/warden': patch
---

Warden now reports every project rule it cannot load, even when the same module exports valid ones. Each error names the export, the rule, and the reason, such as a `severity` of `'warning'` or a topo rule placed in `rules`.
