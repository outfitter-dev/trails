---
"@ontrails/commander": minor
---

Support custom non-trail Commander commands (`commands`, `configureProgram`, and `extendProgram` on `CreateProgramOptions` and `ToCommanderOptions`), preserve their arguments untouched in `TrailsCommanderProgram.#normalizeArgv()`, and add grouped root `--help` sections (`helpGroups` and per-command `.helpGroup()`) with explicit section ordering and alphabetical commands per section while preserving existing output for purely trail-derived CLIs.
