---
'@ontrails/cli': minor
'@ontrails/commander': minor
'@ontrails/trails': patch
---

Enable `schema: true` and `completions: true` independently in Commander. Use `deriveCliCompletions` from `@ontrails/cli` to render Bash, Zsh and Fish scripts and suggest command paths, aliases, flags and choices in other adapters.

The Trails CLI now uses the shared schema command and shell installer. An explicit `completions install --shell` takes precedence over the login shell.
