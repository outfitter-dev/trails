---
'@ontrails/cloudflare': minor
'@ontrails/kv': minor
---

A paginated list from `createCloudflareKvBinding` or `createCloudflareBlobBinding` can continue on another Worker instance. Pass the binding's name, as in `createCloudflareKvBinding(env['FLAGS'], { binding: 'FLAGS' })`. Without a name, a cursor still works only on the client that issued it, and the error now says how to fix that.

The KV conformance cases accept keys in any order and short or empty pages. A fixture can supply `reopen` to check that cursors outlive the client that issued them.
