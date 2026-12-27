# @ontrails/deploy

## 0.10.0

### Minor Changes

- [`d8278ef`](https://github.com/outfitter-dev/trails/commit/d8278effbcb6fd8e1f5c81af429050ca58ddba58): `trails add deploy cloudflare` sets an existing app up for `trails deploy`. It adds the config, Worker entry, test, packages, overlays, `deploy` script and `.gitignore` line that are missing, and keeps what the app already has. A Wrangler project is converted with `cf migrate` first. The MCP surface offers the same command as `trails_add_deploy`.

  `DeployScaffold` now names its config file and can describe how to convert a project made for an older tool. The Worker that `cloudflareScaffold` writes lists each trail that needs a permit in `exclude`, instead of serving only trails with `read` intent.
- [`11af50d`](https://github.com/outfitter-dev/trails/commit/11af50d411ac866761745c35c24801a54ef022bf): `trails create --deploy cloudflare` creates an app that `trails deploy` can ship. It adds a Worker entry, a `cloudflare.config.ts` that reads `trails.lock`, a test that runs the Worker in Miniflare, and a `deploy` script. Trails writes these files once, and then they are yours.

  `@ontrails/deploy` exports the `DeployScaffold` contract, and `@ontrails/cloudflare/scaffold` exports `cloudflareScaffold`.

  The `entity` starter calls the global `crypto.randomUUID()` instead of importing `node:crypto`, so it also runs in a Worker.
- [`70484f8`](https://github.com/outfitter-dev/trails/commit/70484f8a1e4125a67f895e3f833a52dbaf212885): Add `trails deploy check`, which compares an app with a deploy provider before anything ships. It stops on a stale `trails.lock`, reports what the provider cannot run, and compares the provider's last build with the lock. The Cloudflare check names each binding, cron, queue consumer or secret the built Worker is missing. A blocking finding exits with code 1, and the command never builds or deploys.

  `@ontrails/deploy` exports the `DeployProvider` contract that an adapter implements, and `resolveDeployProvider`. `@ontrails/cloudflare` exports `cloudflareDeployProvider`, and its overlays carry it.

  `createCloudflareOverlay(host, { bindings })` records the Cloudflare binding of a portable resource, such as `kv('sessions')`. `@ontrails/cloudflare` now needs a stable `cf` 1.x, not a prerelease.
- [`865aa9b`](https://github.com/outfitter-dev/trails/commit/865aa9bf2e9c3920937ba1aeea8570730f6f2d70): Add `trails deploy`, which checks an app, builds it with the deploy provider's own tool, checks that build, and ships it. For Cloudflare it runs `cf build` and then `cf deploy --prebuilt`. A stale `trails.lock` or a fact the provider cannot run stops it before the build, and a build that lost a binding, trigger or secret is not shipped. `--dry-run` prints the commands without running them. When `cf` is not installed, the result lists the commands to run next.

  A `DeployProvider` now has an `engine` that names the provider's tool and its commands.

  The stale-lock error from `trails validate` and `trails deploy check` now names the contracts and overlays that changed.
- [`c2180df`](https://github.com/outfitter-dev/trails/commit/c2180dfd9f094de19de3a926b94b3aed50ba8240): Add `@ontrails/deploy`, which records what an app needs from any deploy provider in `trails.lock`. Export `deployOverlay`, or `createDeployOverlay(host)` for an app that serves MCP or static assets, in `trailsOverlays`. `trails compile` then writes resources by role, triggers, host shape and secret names to `overlays.deploy`.

  Cloudflare native resources and the Drizzle and JSON file stores now carry a `role` field that this overlay reads. `createCloudflareOverlay(host, { secrets })` accepts the secret names of a resource whose config schema cannot be read, such as `authResource`; before, such an app could not compile the overlay.

  `overlays["deploy.cloudflare"]` now includes the resources a webhook source declares for `verify`, and what those and other declared resources depend on, which it left out before. An app that calls `registerEnvBinding` on its own resource can set the `role` field to have the binding rendered; the `cloudflare.service` metadata still works. The other facts do not change; run `trails compile` after upgrading.
- [`8e554a3`](https://github.com/outfitter-dev/trails/commit/8e554a376d479f6057a74054401b556564f5164b): Warn when an app's deploy provider cannot run one of its activation sources. Warden's `unmaterialized-activation-source` rule now asks each deploy provider in the app's `trailsOverlays`. An app that deploys to Cloudflare gets a warning for a schedule outside UTC, or one that sets a day of the week. Topo-aware rules now receive the app's `overlays` in their context.

### Patch Changes

- [`8b5805e`](https://github.com/outfitter-dev/trails/commit/8b5805e0863695bac60946411b74791019458be3): A Worker can record each trail run in Cloudflare Analytics Engine. Add `analytics: { binding: 'ANALYTICS' }` to the host value: the Worker then writes the trail's ID, status, error category, surface and duration as one data point, and `fromTrailsLock` and `wranglerFromTrailsLock` declare the dataset. `trails deploy check` reports a missing binding.

  `withContextTraceSink` in `@ontrails/core` gives one execution, and what it composes or fires, a second sink beside the one the app chose.
- [`366a428`](https://github.com/outfitter-dev/trails/commit/366a42845eb31731be55f4b7e77264e654f19a5d): `trails create --deploy cloudflare` and `trails add deploy cloudflare` now also ignore `.wrangler/`, where `cf dev` keeps its local state, and `.dev.vars*` and `.env*`, where it reads local secrets. `.dev.vars.example` and `.env.example` stay tracked. Run `trails add deploy cloudflare` again to add the lines to an existing app.

  The Cloudflare docs have a new guide, Ship on Cloudflare, that takes an app from setup to a checked deploy.
- [`32fc573`](https://github.com/outfitter-dev/trails/commit/32fc573d331495d785d1ddd75bf1da5525f89a0f): `cf` can load `cloudflare.config.ts` in an app that installs `@ontrails/cloudflare` from npm. `cf` reads the config in Node, which does not run TypeScript from `node_modules`, so `@ontrails/cloudflare/deploy` now gives Node a JavaScript copy. The helper's source also typechecks in an app that does not set `allowImportingTsExtensions`.

  An app module that exports `deployOverlay` now bundles for a Worker. `@ontrails/deploy` reads secret names through the new `@ontrails/config/secret-fields` entry, which needs no Node modules.
- [`d4e07c0`](https://github.com/outfitter-dev/trails/commit/d4e07c032d3418cd643be65db48edaee56560b63): Say what each package is for in its npm description, and name the family it belongs to.
