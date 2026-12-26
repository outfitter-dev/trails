---
'@ontrails/cloudflare': minor
---

Breaking: a missing or malformed native binding is reported as a server error. `createCloudflareKvBinding`, `createCloudflareBlobBinding`, and `createCloudflareQueueBinding` now throw `InternalError` instead of `ValidationError`, so an HTTP client gets a redacted 500 rather than a 400 with the internal message. If you catch `ValidationError` around these calls, catch `InternalError` instead. The native `cloudflareKv`, `cloudflareR2`, and `cloudflareQueue` resources already behaved this way.
