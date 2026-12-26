# @ontrails/deploy

Records what a Trails app needs from any deploy provider. The package reads the topo and writes the answer to `overlays.deploy` in `trails.lock`: the resources to bind, the triggers to wire, the secrets to set and how the app is hosted. Nothing in it names a provider.

It also defines what a deploy provider implements, so `trails deploy check` can compare an app with that provider and `trails deploy` can ship it. The provider's own tool does the building and the shipping.

## Record the facts

Export the overlay next to the topo, then run `trails compile`.

```ts
import { topo } from '@ontrails/core';
import { deployOverlay } from '@ontrails/deploy';
import { kv } from '@ontrails/kv';

export const flags = kv('flags');
export const app = topo('my-app', { flags });
export const trailsOverlays = [deployOverlay];
```

Read them back with `trails wayfind --overlay deploy`.

The topo cannot say how the app is hosted, so an app that serves MCP or static assets describes that once with `createDeployOverlay()`. It accepts the value a provider host already takes:

```ts
import { createCloudflareOverlay } from '@ontrails/cloudflare';
import { createDeployOverlay } from '@ontrails/deploy';

const host = { assets: { binding: 'ASSETS' }, mcp: { path: '/mcp' } };

export const trailsOverlays = [
  createDeployOverlay(host),
  createCloudflareOverlay(host),
];
```

Pass `shape: 'process'` for an app that runs as a long-lived process. The default is `fetch`, which runs per request.

## What the lock records

| Field | Contents |
| --- | --- |
| `host` | `shape` (`fetch` or `process`) and whether the app serves static `assets`. |
| `endpoints` | The MCP path, when the app serves MCP. |
| `resources` | Each `kv`, `blob`, `queue` or `store` resource by ID. `targetLocked` names the provider when only one can realize it. |
| `triggers` | The schedules, queues and webhooks that activate a trail, by trail and source ID. A schedule keeps the timezone it declares. |
| `secrets` | The environment variable names that must hold a secret, by resource. Values are never read. |

A resource with no role, such as an API client, needs no binding and is left out of `resources`. Its secrets are still listed.

Some config schemas cannot be read, such as one that picks an adapter when the app starts. `trails compile` then fails instead of recording a partial list. Name the secrets for that resource, or pass `[]` when it needs none:

```ts
import { createDeployOverlay } from '@ontrails/deploy';

export const trailsOverlays = [
  createDeployOverlay({}, { secrets: { auth: ['AUTH_SECRET'] } }),
];
```

`createCloudflareOverlay(host, options)` takes the same options.

## Check an app against a provider

Run the check with the [Trails CLI](../../apps/trails/README.md):

```bash
trails deploy check --provider cloudflare --profile staging
```

It checks three things, in this order:

1. The committed `trails.lock` matches the app. A stale lock stops the check.
2. The provider can run what the app declares. For example, Cloudflare cannot run a schedule in `Europe/Paris`.
3. The provider's last build kept every binding, trigger and secret the app needs. Settings that Trails does not know about pass. When there is no build yet, the report says so.

A blocking finding fails the command. The check reads files only: it never builds, deploys or writes. To cover the build, run the provider's own build first, such as `cf build --mode staging`.

`trails warden` also warns about a trigger that the app's provider cannot run, so you see it before you deploy.

`--provider` is optional when the app has one provider. `--profile` fails the check when there is no build, or when it was made for another profile.

## Deploy an app

```bash
trails deploy --provider cloudflare --profile staging \
  --permit '{"actors":[],"id":"local-dev","scopes":["deploy:write"]}'
```

`trails deploy` runs the check around the provider's own tool:

1. It stops on a stale `trails.lock` and names what changed. It also stops when the provider cannot run the app. Nothing has been built at this point.
2. It builds the app, for example with `cf build --mode staging`.
3. It checks that the build wrote new output, compares it with the lock, and stops if the build lost anything the app needs.
4. It ships the same build, for example with `cf deploy --prebuilt --mode staging`. If another build replaced the output during the check, it stops instead.

Add `--dry-run` to run step 1 and print the two commands without running them.

The tool must be installed in the app or its workspace root. If it is not, nothing is deployed, the command exits with code 1, and the result lists the commands to install it, sign in and deploy again. `--json` returns them as `nextCommands`.

The tool runs in your terminal, so it can ask questions and use your sign-in. Its output goes to standard error. Trails does not read or store credentials.

The check only protects deploys that go through this command. Running `cf deploy` yourself skips it. In CI, run `trails deploy check` first if you do that.

## Provider facts

Facts that any provider needs go in `deploy`. Facts that only one provider understands go in `deploy.<provider>`, which that provider's adapter owns. For example, `@ontrails/cloudflare` records Worker binding names and its UTC-only cron in `deploy.cloudflare`. `deriveDeployProviderNamespace()` builds the name.

An adapter makes an app deployable by putting a `DeployProvider` on its overlay as `deployProvider`. The provider has an `id`, two functions and an `engine`:

- `checkFacts` compares the facts with what the provider can run.
- `verifyOutput` compares the facts with the provider's build output, which it reads through a `DeployOutputReader`.
- `engine` names the provider's tool, the file every build writes, and the arguments for signing in, building and deploying. Trails runs the tool. `deploy` must ship the existing build and never build again.

Both functions return findings with a stable `code`, the `fact` they are about, a `message` and a `severity`. An `error` finding blocks a deploy and an `info` finding does not. `resolveDeployProvider()` picks the provider from an app's overlays.

An adapter can also export a `DeployScaffold`: the overlay, packages, files and tests that `trails create --deploy <provider>` adds to a new app and `trails add deploy <provider>` adds to an existing one. It can also name the config files of an older tool and the command that converts them. Trails writes the files once, and then the app owns them. The CLI lists the providers it knows, and today that is `cloudflare`.

A provider adapter marks a native resource with two fields on its definition: `role`, and `targetLocked` with the provider name. See [ADR-0058](../../docs/adr/0058-deploy-derives-from-the-topo.md) for the reasoning.
