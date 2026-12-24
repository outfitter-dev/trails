---
'@ontrails/cloudflare': patch
'@ontrails/hono': patch
'@ontrails/logtape': patch
'@ontrails/pino': patch
'@ontrails/trails': patch
'@ontrails/adapter-kit': patch
'@ontrails/blob': patch
'@ontrails/cli': patch
'@ontrails/config': patch
'@ontrails/core': patch
'@ontrails/http': patch
'@ontrails/kv': patch
'@ontrails/library': patch
'@ontrails/mcp': patch
'@ontrails/observability': patch
'@ontrails/permits': patch
'@ontrails/queue': patch
'@ontrails/rpc': patch
'@ontrails/source': patch
'@ontrails/store': patch
'@ontrails/testing': patch
'@ontrails/topography': patch
'@ontrails/warden': patch
---

Correct the package READMEs against the code: examples that no longer compiled, commands missing their required permit, and stale lists of options, exports and dependencies. New apps from `trails create` now name RPC as a surface that ships, and show the full `trails add trail` command instead of a script that only printed help.
