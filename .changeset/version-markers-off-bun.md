---
'@ontrails/core': patch
---

Trail version markers and schedule fire ids no longer need the `Bun` global. Resolving a version by marker, and firing a schedule through a custom cron factory, failed on Node and on Workers. Markers keep the same value on Bun.
