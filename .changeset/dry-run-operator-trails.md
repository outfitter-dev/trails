---
'@ontrails/trails': minor
---

Refuse `--dry-run` on commands that would have written anyway, such as `trails compile` and `trails add trail`. `trails run` and `trails run example` now pass a dry run to the trail they run, and `trails regrade --dry-run` never applies or records a plan, even with `--apply`.
