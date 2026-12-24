---
'@ontrails/source': patch
'@ontrails/warden': patch
---

Warden now fails on a TypeScript file it cannot read or parse, with one `source-parse` error for the file, instead of reporting it as clean. Files left out with `--scope-exclude` or `--drafts` are not reported.
