---
'@ontrails/commander': patch
---

A subcommand is no longer read as its parent's argument when a flag already supplies that argument. `trails create adapter --name hono` now runs `create adapter` and reports the missing `--target`; it used to create an app named `hono`.
