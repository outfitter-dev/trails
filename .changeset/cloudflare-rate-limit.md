---
'@ontrails/cloudflare': patch
---

A trail can now limit how often each caller runs it on Workers. Declare a limit with `cloudflareRateLimit` from `@ontrails/cloudflare/rate-limit`, add it to the trail's `resources`, and add `rateLimitLayer(limiter)` to its `layers`. A caller over the limit gets a `RateLimitError`, which HTTP reports as status 429. Cloudflare's limits are approximate and apply to each of its locations separately. `trails.lock` records the limit, `fromTrailsLock` renders the binding, and `trails deploy check` reports a build that changed it. Apps without a limit need no change.
