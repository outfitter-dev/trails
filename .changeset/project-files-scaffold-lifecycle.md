---
'@ontrails/trails': minor
---

Write every scaffold and lifecycle command through the project files resource. `trails add surface`, `trails create versions`, and `trails deprecate` gain `--dry-run`. `trails create --dry-run` now runs its surface and verification steps against the staged project, so it reports problems a real run would hit. Each command commits its files together, or none of them.

**Breaking:** `create.adapter` and `draft.promote` no longer take `dryRun` as an input. The CLI flag is unchanged. A call from code that still passes `dryRun` in its input is refused instead of writing. MCP callers keep a `dryRun` argument. In code, pass `{ dryRun: true }` to `executeTrail` or `ctx.compose`. A `create.adapter` dry run now lists the planned paths in `created`, like the other add commands.
