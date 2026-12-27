---
'@ontrails/cli': minor
'@ontrails/commander': minor
'@ontrails/testing': minor
---

Accept an older version's enum values as CLI flags. With `--trail-version 1`, a flag now takes the values that version 1 declares, one or a list, and refuses others by naming the ones it allows. Before, only the current version's values got past the parser. `CliFlag.olderChoices` holds the values only an older version takes and tells a custom adapter to leave the choice check to `execute()`.
