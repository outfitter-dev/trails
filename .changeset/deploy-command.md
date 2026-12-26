---
'@ontrails/deploy': minor
'@ontrails/cloudflare': minor
'@ontrails/trails': minor
---

Add `trails deploy`, which checks an app, builds it with the deploy provider's own tool, checks that build, and ships it. For Cloudflare it runs `cf build` and then `cf deploy --prebuilt`. A stale `trails.lock` or a fact the provider cannot run stops it before the build, and a build that lost a binding, trigger or secret is not shipped. `--dry-run` prints the commands without running them. When `cf` is not installed, the result lists the commands to run next.

A `DeployProvider` now has an `engine` that names the provider's tool and its commands.

The stale-lock error from `trails validate` and `trails deploy check` now names the contracts and overlays that changed.
