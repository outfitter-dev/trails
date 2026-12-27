---
'@ontrails/trails': minor
---

**Breaking:** `verifyTrailsCliArchive()` in `@ontrails/trails/release` now returns a promise. Add `await` to each call, or a failed check goes unnoticed.

Release checks read and extract archives with Bun instead of the system `tar`. They refuse an archive with links or with paths outside its root.
