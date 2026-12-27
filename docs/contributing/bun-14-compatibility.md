# Bun 1.4 compatibility record

[TRL-1306](https://linear.app/outfitter/issue/TRL-1306) checks Trails against every behavior change listed under "Upgrading to 1.4" in the [Bun 1.4 release notes](https://bun.com/blog/bun-v1.4). The check ran on Bun `1.4.5+a7733435c` on 2026-12-26. It searched all tracked TypeScript, JavaScript and shell files, then read the code behind each match. No change breaks current Trails code. The review added tests for config parsing, which had no test for the stricter rules.

The measured test runs are in [Bun 1.4.4 Test Qualification](../archive/bun-144-test-qualification.md), and the HTTP, CLI, MCP and Drizzle evidence is in [Bun 1.4.4 Surface Qualification](../archive/bun-144-surface-qualification.md).

## Changes that reach Trails

| Bun 1.4 change | Where Trails meets it | Evidence |
| --- | --- | --- |
| In-process `Bun.cron()` reads local time | The [schedule runtime](../../packages/core/src/schedule-runtime.ts) uses `Bun.cron` by default | [TRL-1308](https://linear.app/outfitter/issue/TRL-1308) passes a schedule's timezone to Bun. Its tests cover real cron registrations and both daylight saving changes |
| YAML reads `yes`, `no`, `on` and `off` as strings | YAML config files, release workflow checks | [Config file tests](../../packages/config/src/__tests__/trails-config-file.test.ts) |
| TOML rejects unquoted strings, two pairs on one line and unsafe integers, and throws `SyntaxError` | TOML config files | The same tests: each becomes a `ValidationError` that names the file |
| JSONC throws `SyntaxError`, and rejects an empty file | JSONC config files | The same tests |
| `clone()` throws after a body has been read | MCP [bearer](../../packages/mcp/src/bearer-auth.ts) and [OAuth](../../packages/mcp/src/oauth.ts) admission | Both clone the request before anything reads it, and read only the copy |
| Network failures in `fetch()` are `TypeError` | [`Result.fromFetch`](../../packages/core/src/fetch.ts) | It maps `TypeError` and any other failure to `NetworkError`; [fetch tests](../../packages/core/src/__tests__/fetch.test.ts) |
| Duplicate headers are joined with a comma | HTTP requests | [HTTP tests](../../packages/http/src/__tests__/bun.test.ts) send duplicate headers to a live server |
| A client WebSocket fails when the server does not confirm the subprotocol | [RPC host](../../packages/rpc/src/websocket.ts) and [client](../../packages/client/src/websocket.ts) | The host confirms `trails.v1`; the [conformance tests](../../packages/rpc/src/websocket.conformance.test.ts) read the agreed protocol |
| `close()` rejects some codes and reasons over 123 bytes | RPC close codes | Every code in `RPC_CLOSE_CODES` is allowed, and the host's own reasons are short fixed text |
| `server.stop()` waits for open requests | HTTP, Hono, MCP and RPC servers | Each server that Trails starts closes with `server.stop(true)` |
| `Bun.spawn()` throws when its signal is already aborted | [npm registry checks](../../apps/trails/src/release/native-bun-registry.ts) | The caller checks the signal before it spawns |
| `fs.watch()` can emit `error` for a directory it cannot watch | [`trails run --watch`](../../apps/trails/src/run-watch.ts) | It watches one directory, not a tree, and handles `error` |
| New lockfiles use version 2 | Root `bun.lock` | [TRL-1307](https://linear.app/outfitter/issue/TRL-1307) moved it without changing a resolved package |
| New workspaces use the isolated linker | This repository | `bun.lock` already records `configVersion` 1, so the layout does not change |

## Changes that do not reach Trails

Each search found no use in tracked source at the reviewed commit, unless the row says otherwise.

| Bun 1.4 change | Finding |
| --- | --- |
| `bun:ffi` strings and pointers | No import |
| `bun build --compile` config loading | No standalone executables. The release archive carries bundled JavaScript |
| Bun running as `node` skips `.env` files | No script runs `node` under `bun --bun`. Repository tools start Bun through `process.execPath` |
| `res.writeHeader()`, `fs.rmdir({ recursive: true })` | No use. The three `rmdirSync` calls remove empty directories |
| `Bun.$` glob expansion | No shell templates. The matches are Warden rule text and its fixtures |
| `import "."` and `import ".."`, `.xml` and `.css` imports | No use |
| `jsx` and `useDefineForClassFields` output | Neither option is set in a tracked JSON config |
| `Temporal` defined by default | No use, and no conflicting name |
| TLS servers, `X509Certificate`, `dns.lookup()`, `dgram`, `Bun.listen()`, `setKeepAlive()`, `Bun.mmap()` | No use |
| Global WebSocket `agent`, `ping()` and `pong()` size limits, `publish()` return values | No use |
| `Bun.serve({ inspector })` | No use |
| `jest.resetAllMocks()`, `toContain(NaN)` | No use |
| `Bun.sql` MySQL and MariaDB decoding | No use. Trails uses `bun:sqlite` |

## Platforms

Trails packages ship TypeScript source and need Bun 1.4.0 or later (`engines.bun`). The Trails CLI archives target macOS and Linux on arm64 and x64, and the Linux archives use glibc builds. CI runs on Linux x64 only, so the other targets rest on the native package checks in the release archive tests rather than on a full test run. Bun 1.4 ships one x64 build that does not need AVX, so Trails makes no processor requirement beyond Bun's own.
