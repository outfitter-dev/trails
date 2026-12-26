---
'@ontrails/core': minor
---

Send the default logger's output to stderr in a Bun or Node process. Before, `ctx.logger.info()` wrote to stdout, which broke stdio MCP servers and `--json` output. Cloudflare Workers still log each record at its own level. If something reads these log lines from stdout, read stderr instead, or pass `observe: { log: createConsoleSink() }` from `@ontrails/observability`.
