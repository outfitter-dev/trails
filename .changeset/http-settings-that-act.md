---
'@ontrails/http': patch
'@ontrails/hono': patch
'@ontrails/cloudflare': patch
'@ontrails/core': minor
'@ontrails/mcp': minor
'@ontrails/topography': minor
'@ontrails/warden': minor
---

An HTTP response returns the caller's `X-Request-ID`, so a client can match the two. This covers successes, failures and unknown routes on `createFetchHandler`, the Bun host and Cloudflare Workers, and every trail route on Hono.

Two settings that never did anything are removed:

- `surfaceOverlay()` rejects `http` and `ws` bindings. No surface rendered them. Remove those keys, then run `trails compile`.
- An MCP trailhead no longer takes `descriptionStableThrough`, and Warden no longer asks for it. Nothing compared it with the trailhead's members. Remove the field.
