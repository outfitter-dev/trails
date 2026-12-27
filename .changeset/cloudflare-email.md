---
'@ontrails/cloudflare': patch
---

A trail can now send email from Workers through Cloudflare Email Service. Declare a sender with `cloudflareEmail` from `@ontrails/cloudflare/email` and call `send`, which returns a `Result` whose error fits Cloudflare's error code. You can limit the addresses it may send from and to. It comes with a mock, so `testAll` needs no setup, and a dry run sends nothing. `trails.lock` records the binding, `fromTrailsLock` renders it, and `trails deploy check` reports a build that changed its allowed addresses. Email Sending is in beta, and the Workers Free plan sends only to verified addresses. Apps without a sender need no change.
