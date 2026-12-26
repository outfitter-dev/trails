---
'@ontrails/source': patch
'@ontrails/warden': minor
---

Breaking: Warden now fails on a TypeScript file it cannot parse and on any file it scans but cannot read, with one `source-parse` error for the file, instead of reporting it as clean. Fix the syntax or the file permissions, or leave the file out with `--scope-exclude`. Files left out with `--scope-exclude` or `--drafts` are not reported.
