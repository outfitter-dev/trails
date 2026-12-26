---
'@ontrails/deploy': minor
'@ontrails/cloudflare': patch
'@ontrails/drizzle': patch
'@ontrails/store': patch
'@ontrails/trails': patch
---

Add `@ontrails/deploy`, which records what an app needs from any deploy provider in `trails.lock`. Export `deployOverlay`, or `createDeployOverlay(host)` for an app that serves MCP or static assets, in `trailsOverlays`. `trails compile` then writes resources by role, triggers, host shape and secret names to `overlays.deploy`.

Cloudflare native resources and the Drizzle and JSON file stores now carry a `role` field that this overlay reads. `createCloudflareOverlay(host, { secrets })` accepts the secret names of a resource whose config schema cannot be read, such as `authResource`; before, such an app could not compile the overlay.

`overlays["deploy.cloudflare"]` now includes the resources a webhook source declares for `verify`, which it left out before. A binding's role now comes from the resource's `role` field, so an app that calls `registerEnvBinding` on its own resource can set `role` to have the binding rendered. The other facts do not change; run `trails compile` after upgrading.
