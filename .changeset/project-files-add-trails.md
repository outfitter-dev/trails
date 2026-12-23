---
'@ontrails/trails': minor
---

Support `--dry-run` on `trails add trail`, `trails add resource`, and `trails add signal`. Each one checks its paths and returns the files it would create, without writing them. The three commands now write through one resource that stages every file, commits them together, and puts back what it changed when a write fails. A failed command also removes directories it made. Links to directories inside the app are now followed instead of refused; links that leave it are still refused.
