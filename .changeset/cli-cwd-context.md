---
'@ontrails/cli': patch
---

Make the `--cwd` flag from `cwdPreset()` set `ctx.cwd` for the command. Before, the trail never saw the value. A relative path resolves against the directory the command would otherwise run in. An empty path is an error. A trail or trail version that declares its own `cwd` field keeps the flag for that field. A layer's `cwd` field gets its own flag beside the preset, such as `--audit-cwd` for a layer named `audit`.
