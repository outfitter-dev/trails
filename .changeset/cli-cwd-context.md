---
'@ontrails/cli': patch
---

Make the `--cwd` flag from `cwdPreset()` set `ctx.cwd` for the command. Before, the trail never saw the value. An empty path is an error. A trail, trail version, or layer that declares its own `cwd` field keeps the flag for that field.
