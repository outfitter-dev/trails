---
'@ontrails/cloudflare': minor
'@ontrails/topography': patch
---

Move the Cloudflare overlay namespace to `deploy.cloudflare` and derive resource roles, queue consumers, required secret names, and shared MCP/assets host settings. Recompile existing apps to refresh their locks. Wayfinder accepts `cloudflare` as a deprecated alias for one minor release.

Add a lock-reading helper for consumer-owned `cloudflare.config.ts` files, qualified through a native Node typecheck and mode-selected Cloudflare build. Preserve authored physical queue names and use the native KV provisioning shape.
