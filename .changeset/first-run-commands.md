---
'@ontrails/trails': minor
'@ontrails/commander': patch
'@ontrails/warden': minor
---

The commands you run first in a new project explain themselves.

- `trails create`, `trails add surface` and `trails wayfind --overview` print readable text by default. Add `--json` to get the JSON they printed before.
- `trails add surface` tells you to run `bun install` and how to start the new surface. Its JSON output gains `guidance`.
- `--help` marks the flags a command requires. This applies to every CLI built with `@ontrails/commander`.
- When an app module opens its CLI as soon as it is imported, `trails warden` reports it and `trails survey` and other commands that load the app say what to move. They used to fail with `unknown command 'warden'`. `@ontrails/warden` exports the check as `assertAppModuleOpensNoCli`.
