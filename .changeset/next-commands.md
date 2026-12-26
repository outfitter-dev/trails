---
'@ontrails/trails': minor
---

`trails create` now returns `nextCommands`, the commands that turn the new app into a running or deployed one: install, compile and, with `--deploy`, sign in and deploy. Each command in `nextCommands`, including those that `trails deploy` and `trails add deploy` return, now also says which directory to run it in (`cwd`) and whether a person has to do it or agree to it first (`needsPerson`). The commands no longer carry their own `--cwd` flag.

In an interactive terminal, `trails create` and `trails add deploy` offer to run those commands one at a time, and stop at the first one you decline. Without a terminal, in CI, with JSON or quiet output, and over MCP, they only return the list.
