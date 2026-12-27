---
'@ontrails/cloudflare': patch
---

An app that cannot use `cf` yet can write its `wrangler.jsonc` from `trails.lock`. `wranglerFromTrailsLock` from `@ontrails/cloudflare/wrangler` returns the bindings, queues, crons, required secrets and assets that the lock records, with the same resource names as `fromTrailsLock`. It is temporary, and goes away once `cf` leaves beta or runs under Bun.
