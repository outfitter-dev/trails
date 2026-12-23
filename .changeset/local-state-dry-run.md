---
'@ontrails/trails': minor
'@ontrails/topography': patch
---

Change local state through a `local.state` resource. `trails topo pin` gains `--dry-run`, and a dry run of `trails topo unpin`, `trails dev clean` or `trails dev reset` works on an in-memory copy of `trails.db`.

**Breaking:** `topo.unpin`, `dev.clean` and `dev.reset` no longer take `dryRun` as an input, and no longer preview by default. Pass `--yes` to perform the action or `--dry-run` to preview it. With neither, the command stops with an error that names both. Before, `--yes` alone still only previewed, so a script needed `--no-dry-run --yes`, which still performs the action. A call from code that still passes `dryRun` in its input is refused. MCP callers keep a `dryRun` argument. In a dry run, `topo.unpin` now reports `removed: true` when it would remove a pin.

`@ontrails/topography/backend-support` exports `pinStoredTopoSnapshot` and `unpinStoredTopoSnapshot`, which take an open database.
