---
'@ontrails/deploy': minor
'@ontrails/cloudflare': minor
'@ontrails/trails': minor
---

Add `trails deploy check`, which compares an app with a deploy provider before anything ships. It stops on a stale `trails.lock`, reports what the provider cannot run, and compares the provider's last build with the lock. The Cloudflare check names each binding, cron, queue consumer or secret the built Worker is missing. A blocking finding exits with code 1, and the command never builds or deploys.

`@ontrails/deploy` exports the `DeployProvider` contract that an adapter implements, and `resolveDeployProvider`. `@ontrails/cloudflare` exports `cloudflareDeployProvider`, and its overlays carry it.

`createCloudflareOverlay(host, { bindings })` records the Cloudflare binding of a portable resource, such as `kv('sessions')`. `@ontrails/cloudflare` now needs a stable `cf` 1.x, not a prerelease.
