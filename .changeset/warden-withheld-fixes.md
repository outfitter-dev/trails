---
'@ontrails/warden': patch
'@ontrails/trails': patch
---

Hold back every safe fix when a configured app's saved lock is invalid.

`runWarden` now checks the locks of the workspace apps it governs before it applies a fix, so `warden --fix` and any direct `runWarden` or `runWardenCommand` caller leaves the source alone when a `trails.lock` cannot be read, fails its own hash or summary, or belongs to another app. Before, only the `trails warden` command checked. The report fails, and `fixes.withheldReason` names the app and the problem. A missing or stale lock does not hold fixes back, and neither does a run that reads no locks, such as `--lock skip` or `--depth source`.
