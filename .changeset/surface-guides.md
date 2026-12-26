---
'@ontrails/cli': patch
'@ontrails/cloudflare': patch
'@ontrails/commander': patch
'@ontrails/hono': patch
'@ontrails/http': patch
'@ontrails/mcp': patch
'@ontrails/permits': patch
'@ontrails/trails': patch
---

Package READMEs link to the surface guides for naming, flags, output and resource rules instead of repeating them. The permits README now holds the rules for credentials on network surfaces, and the CLI examples that build commands by hand pass `onResult`, so they print output and exit with the right code.
