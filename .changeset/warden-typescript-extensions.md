---
'@ontrails/warden': minor
---

Breaking: Warden now checks `.tsx`, `.mts`, and `.cts` files as well as `.ts`, so a project that has such files can report errors it did not report before. Fix the findings, or leave the files out with `--scope-exclude`. `.d.mts` and `.d.cts` files are left out, like `.d.ts`.
