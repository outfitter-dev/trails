---
'@ontrails/warden': patch
---

`--format github` now escapes messages and file paths for GitHub Actions, so a finding with a multi-line message, a `%`, or a comma in its file path shows as one complete annotation on the right file.
