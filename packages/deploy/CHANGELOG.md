# @ontrails/deploy

## 0.10.0

### Minor Changes

- [`70484f8`](https://github.com/outfitter-dev/trails/commit/70484f8a1e4125a67f895e3f833a52dbaf212885): Add `trails deploy check`, which compares an app with a deploy provider before anything ships. It stops on a stale `trails.lock`, reports what the provider cannot run, and compares the provider's last build with the lock. The Cloudflare check names each binding, cron, queue consumer or secret the built Worker is missing. A blocking finding exits with code 1, and the command never builds or deploys.

  `@ontrails/deploy` exports the `DeployProvider` contract that an adapter implements, and `resolveDeployProvider`. `@ontrails/cloudflare` exports `cloudflareDeployProvider`, and its overlays carry it.

  `createCloudflareOverlay(host, { bindings })` records the Cloudflare binding of a portable resource, such as `kv('sessions')`. `@ontrails/cloudflare` now needs a stable `cf` 1.x, not a prerelease.
- [`865aa9b`](https://github.com/outfitter-dev/trails/commit/865aa9bf2e9c3920937ba1aeea8570730f6f2d70): Add `trails deploy`, which checks an app, builds it with the deploy provider's own tool, checks that build, and ships it. For Cloudflare it runs `cf build` and then `cf deploy --prebuilt`. A stale `trails.lock` or a fact the provider cannot run stops it before the build, and a build that lost a binding, trigger or secret is not shipped. `--dry-run` prints the commands without running them. When `cf` is not installed, the result lists the commands to run next.

  A `DeployProvider` now has an `engine` that names the provider's tool and its commands.

  The stale-lock error from `trails validate` and `trails deploy check` now names the contracts and overlays that changed.
- [`c2180df`](https://github.com/outfitter-dev/trails/commit/c2180dfd9f094de19de3a926b94b3aed50ba8240): Add `@ontrails/deploy`, which records what an app needs from any deploy provider in `trails.lock`. Export `deployOverlay`, or `createDeployOverlay(host)` for an app that serves MCP or static assets, in `trailsOverlays`. `trails compile` then writes resources by role, triggers, host shape and secret names to `overlays.deploy`.

  Cloudflare native resources and the Drizzle and JSON file stores now carry a `role` field that this overlay reads. `createCloudflareOverlay(host, { secrets })` accepts the secret names of a resource whose config schema cannot be read, such as `authResource`; before, such an app could not compile the overlay.

  `overlays["deploy.cloudflare"]` now includes the resources a webhook source declares for `verify`, and what those and other declared resources depend on, which it left out before. An app that calls `registerEnvBinding` on its own resource can set the `role` field to have the binding rendered; the `cloudflare.service` metadata still works. The other facts do not change; run `trails compile` after upgrading.
