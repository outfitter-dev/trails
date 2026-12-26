---
'@ontrails/trails': patch
---

Release checks read and extract archives with Bun instead of the system `tar`. They refuse an archive with links or with paths outside its root. `verifyTrailsCliArchive()` now returns a promise.
