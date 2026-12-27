---
'@ontrails/cloudflare': patch
---

A trail can now read a Cloudflare Secrets Store secret through a declared resource, `cloudflareSecretsStoreSecret` from `@ontrails/cloudflare/secrets`. It comes with a mock, so `testAll` needs no setup. `trails.lock` records the secret's name, `fromTrailsLock` renders the binding when you pass your store's ID as `secretsStoreId`, and `trails deploy check` reports a build that lost it or reads a different secret. Apps without such a resource need no change, and their lock stays the same.
