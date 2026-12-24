---
'@ontrails/warden': patch
---

Warden now checks `.tsx`, `.mts`, and `.cts` files as well as `.ts`. A project that has such files can report findings it did not report before. `.d.mts` and `.d.cts` files are left out, like `.d.ts`.
