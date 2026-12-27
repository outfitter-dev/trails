---
'@ontrails/warden': minor
---

Breaking: Warden now reports an error for every project rule it cannot load, even when the same module exports valid ones, so a project with an ignored rule can fail. Each error names the export, the rule, and the reason, such as a `severity` of `'warning'` or a topo rule placed in `rules`. Correct the rule or stop exporting it.
