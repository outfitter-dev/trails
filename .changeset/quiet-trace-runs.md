---
'@ontrails/core': minor
'@ontrails/cli': minor
'@ontrails/commander': minor
'@ontrails/trails': patch
---

Use the standard trace, token and watch presets with Commander. Trace capture is scoped to each invocation and preserves host sinks. A registered auth resource verifies bearer tokens by default. The watch callback controls when to execute the parsed command again.

Progress goes to stderr in text mode. JSON traces now use the CLI's public error rendering and failure exit codes. In the Trails CLI, pass a trail ID to `run`, `run example` or `run examples` when using `--watch`.

Trace records use runtime-safe IDs on Node and Bun, recovered runs remain in JSON traces, cancelled prompts stop watch startup, and traced Warden failures preserve their failing process status.
