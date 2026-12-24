---
'@ontrails/cloudflare': patch
---

Report a missing or malformed native binding as a server error. `createCloudflareKvBinding`, `createCloudflareBlobBinding`, and `createCloudflareQueueBinding` now throw `InternalError` instead of `ValidationError`, so an HTTP client gets a redacted 500 rather than a 400 with the internal message. The native `cloudflareKv`, `cloudflareR2`, and `cloudflareQueue` resources already behaved this way.
