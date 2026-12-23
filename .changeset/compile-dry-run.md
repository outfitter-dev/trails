---
'@ontrails/trails': minor
---

`trails compile --dry-run` reports the lock hash and the snapshot it would save, and changes neither `trails.lock` nor the topo store. It still fails on a breaking change that needs `--force`.

`trails compile` no longer writes `trails.lock` through a symbolic link that leaves the app root.
