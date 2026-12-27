---
'@ontrails/cli': patch
'@ontrails/commander': patch
'@ontrails/mcp': patch
'@ontrails/permits': patch
'@ontrails/testing': patch
'@ontrails/warden': patch
---

Test protected trails with `scenario()`, and suggest only permits the host accepts.

- `scenario()` gives each step a fixture permit with the scopes its trail declares, as `testExamples` does. Pass `{ permit }` after the steps to run them as one caller, or set `permit` on a step. Composed trails run with the step's permit, or with what a layer changed it to.
- A CLI refusal suggests `--permit` only when the command has the flag and the host's policy allows it, and `--token` when only a token works. `CliCommand.grantFlags` reports this to other CLI adapters.
- A refused or malformed `launchCredentials` value on an MCP server is named by its option instead of by a CLI flag. `reconcilePermit` takes `tokenLabel`, so that a refusal suggests a token only where the host takes one.
- `permit.orphanScopeDetection` reports a scope that looks like a misspelling, such as `peak:wirte`, and no longer reports every scope that one trail uses.
- `permit.destroyWithoutPermit` says so when a trail declares `permit: 'public'`.
