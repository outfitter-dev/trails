---
'@ontrails/cli': minor
'@ontrails/commander': minor
'@ontrails/core': minor
'@ontrails/mcp': patch
'@ontrails/topography': minor
'@ontrails/trails': minor
'@ontrails/warden': patch
---

Name the file, field or ID at fault in command errors that used to be vague, wrong or hidden behind `Internal error`.

- `trails run peak.show '{"id":"rainier"}'` passes `id` to `peak.show`. When a payload field named `app`, `module`, `rootDir` or `input` could belong to either trail, the command stops and shows the `{"input":{…}}` form. Hosts can do the same for their own commands with the new `adaptStructuredInput` option of `deriveCliCommands()` and `createProgram()`.
- `Topo validation failed with 2 issue(s)` and `Established topo validation failed with 1 draft issue(s)` now list the issues in the message. Code that compares the whole message must change; `getTopoDiagnostics()` is unaffected.
- A missing `--input` file, a malformed `launchCredentials.permit` and a `trails.lock` with Git conflict markers are reported as a `ValidationError` that says what to do next. `launchCredentials.permit` may omit `actors`, as `--permit` can.
- Unreadable or unsupported saved graphs fail `wayfind` queries and `trails diff` with `ValidationError` (exit code 1) instead of `DerivationError` or `InternalError` (exit code 8), so the message reaches the caller.
- `trails draft promote` returns `NotFoundError` with the draft IDs that exist when `--from-id` matches none.
- Validation details name the field and no longer repeat the error message, and `--quiet` help describes what the flag does on every command.
