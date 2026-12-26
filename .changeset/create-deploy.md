---
'@ontrails/trails': minor
'@ontrails/cloudflare': minor
'@ontrails/deploy': minor
---

`trails create --deploy cloudflare` creates an app that `trails deploy` can ship. It adds a Worker entry, a `cloudflare.config.ts` that reads `trails.lock`, a test that runs the Worker in Miniflare, and a `deploy` script. Trails writes these files once, and then they are yours.

`@ontrails/deploy` exports the `DeployScaffold` contract, and `@ontrails/cloudflare/scaffold` exports `cloudflareScaffold`.

The `entity` starter calls the global `crypto.randomUUID()` instead of importing `node:crypto`, so it also runs in a Worker.
