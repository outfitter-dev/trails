---
description: Deploy a Trails app to Cloudflare Workers, from the generated files to a checked deploy, with KV, a protected write, a daily schedule, MCP, static files and CI.
---

# Ship on Cloudflare

By the end of this guide the peaks app answers on Cloudflare Workers. It keeps notes in Workers KV, accepts a write only from a caller with a token, runs one trail every day and serves your files and MCP tools from the same address. One command checks, builds and ships it.

You need:

- The app from [Getting Started](../start/getting-started.md), or any app that exports a [topo](../lexicon.md#topo).
- A Trails release later than `0.9.0`. That release has no `trails deploy`.
- [Node](https://nodejs.org) 22.19 or later beside Bun, because Cloudflare's `cf` tool runs on it.
- A [Cloudflare account](https://dash.cloudflare.com/sign-up), for the deploy only. Everything before that runs on your machine.

## Add Cloudflare to the app

Run this in the app's directory:

```bash
bunx trails add deploy cloudflare \
  --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'
bun install
```

It adds what is missing and nothing else:

| File | What it holds |
| --- | --- |
| `src/worker.ts` | The Worker's entry, which serves the topo |
| `cloudflare.config.ts` | Your Worker's name and settings. Bindings, triggers and secrets are read from `trails.lock` |
| `src/app.ts` | Two overlays, which record in the lock what the app needs from a host |
| `__tests__/worker.test.ts` | A test that runs the Worker in Cloudflare's own runtime, on your machine |

It also adds the packages, a `deploy` script and lines in `.gitignore`. It keeps every file, version and script you already have, and tells you what to change by hand. Run it again at any time. `--dry-run` shows the plan and writes nothing.

After this the files are yours, and Trails does not change them. Compile the app, so the lock has the deploy facts:

```bash
bun run compile --permit '{"actors":[],"id":"local-dev","scopes":["topo:write"]}'
```

Run this command again whenever you change a resource, a trigger or an overlay. The deploy reads the lock, not your source.

### Start a new app instead

`trails create` writes the same files with the app:

```bash
trails create my-app --deploy cloudflare \
  --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'
```

In a terminal it then offers to install, compile, sign in and deploy, one step at a time. It stops at the first step you decline, and signing in and deploying default to no. In CI, with `--json` and over MCP it runs nothing, and returns the same steps in `nextCommands`.

### Move from a Wrangler config

If the app has a Wrangler config and no `cloudflare.config.ts`, `trails add deploy cloudflare` first runs `cf migrate --force`. That converts the config, and also edits `package.json`, `tsconfig.json` and `.gitignore`. Commit your work first, so you can review the change. The old config stays until you delete it.

`cf` has to be installed in the app for this. If it is not, nothing changes and the command prints how to install it.

After a migration, or if you already had a `cloudflare.config.ts`, add the facts from the lock yourself. Spread `fromTrailsLock` into it, as the [adapter README](../../adapters/cloudflare/README.md#typed-cloudflare-deployment-configuration) shows.

If the app cannot use `cf` yet, a script can write its `wrangler.jsonc` from the same lock. See [Stay on Wrangler for now](../../adapters/cloudflare/README.md#stay-on-wrangler-for-now). This is temporary, and goes away once `cf` leaves beta or runs under Bun. `trails deploy` does not cover it.

## Connect a resource

Trails that need storage declare a portable [resource](resources.md), and the Worker connects it to a Cloudflare binding. Follow [Store notes in KV](../surfaces/cloudflare.md#store-notes-in-kv) to add `note.save` and `note.show`. It takes three edits: the trails, the client in `src/worker.ts`, and the binding's name in the overlay.

If you skip the last one, the check says so:

```text
Resource "notes" (kv) has no Cloudflare binding. Name the one your Worker reads in the Cloudflare overlay options, as { bindings: { "notes": "NAME" } }. (resource-unbound)
```

The generated Worker test needs the binding too. Without it every request gets a 500. In `__tests__/worker.test.ts`, replace `env: {}`:

```text
env: { NOTES: { id: 'NOTES', type: 'kv' } },
```

You do not create the KV namespace. Cloudflare does that when you deploy, and `cf dev` uses a local one.

## Protect a write

A Worker is open to the internet, so decide who may write before you deploy. Give `note.save` a [permit](permits.md) requirement:

```typescript
export const save = trail('note.save', {
  description: 'Save a note about a peak',
  implementation: async (input, ctx) => {
    await notes.from(ctx).put(input.id, input.note);
    return Result.ok({ id: input.id });
  },
  input: z.object({ id: z.string(), note: z.string() }),
  intent: 'write',
  output: z.object({ id: z.string() }),
  permit: { scopes: ['note:write'] },
  resources: [notes],
});
```

Then tell the Worker how to recognize a caller. This accepts one token, kept in a secret called `NOTES_TOKEN`. Install `@ontrails/permits` at the version of your other Trails packages, and change `src/worker.ts`:

```typescript
import { createCloudflareKvBinding } from '@ontrails/cloudflare/kv';
import { createWorkersHandler } from '@ontrails/cloudflare/workers';
import { Result } from '@ontrails/core';
import {
  createStaticBearerAdapter,
  resolvePermitFromInput,
} from '@ontrails/permits';

import { app } from './app.js';
import { notes } from './trails/note.js';

export default createWorkersHandler(app, {
  resolvePermit: ({ authorization, bearerToken, env, requestId }) => {
    const token = env['NOTES_TOKEN'];
    if (typeof token !== 'string' || token === '') {
      return Result.ok(null);
    }
    return resolvePermitFromInput({
      authorization,
      bearerToken,
      graph: app,
      requestId: requestId ?? crypto.randomUUID(),
      resources: {
        auth: createStaticBearerAdapter({
          permit: { id: 'owner', scopes: ['note:write'] },
          token,
        }),
      },
      surface: 'http',
    });
  },
  resources: (env) => ({
    [notes.id]: createCloudflareKvBinding(env['NOTES'], { binding: 'NOTES' }),
  }),
});
```

Without the secret nobody has a permit, so writes are refused and reads still work.

Requiring a permit is a breaking change for callers. If you compiled `note.save` before you added it, `trails compile` refuses. Nobody calls the app yet, so compile once with `--force`. Warden then warns about the forced change until you resolve it.

A test that calls `note.save` now needs a permit as well. `scenario` runs its steps without one, so call the trail with `run()`:

```typescript
import { expect, test } from 'bun:test';

import { run } from '@ontrails/core';
import { createPermitForTrail } from '@ontrails/permits/testing';

import { app } from '../src/app.js';
import { notes, save } from '../src/trails/note.js';

test('a caller with the scope can save a note', async () => {
  const result = await run(
    app,
    'note.save',
    { id: 'rainier', note: 'Route closed' },
    {
      ctx: { permit: createPermitForTrail(save) },
      resources: { [notes.id]: await notes.mock?.() },
    }
  );
  expect(result.isOk()).toBe(true);
});
```

If `trails add deploy cloudflare` found trails that need a permit, the Worker lists them in `exclude` and does not serve them. Take them off that list once `resolvePermit` is in place.

For users who sign in, verify a token from an identity provider instead, as [Sign-in](sign-in.md) shows.

## Run it locally

Put a token for local use in `.env.local`, which `cf dev` reads. The setup made Git ignore the file; check that it does.

```text
NOTES_TOKEN=local-token
```

Start the Worker:

```bash
bunx cf dev -- --port 8787
```

Write a note without a token, write one with it, and read it back:

```bash
curl -X POST localhost:8787/note/save \
  -H 'Content-Type: application/json' \
  -d '{"id":"rainier","note":"Route closed"}'
curl -X POST localhost:8787/note/save \
  -H 'Authorization: Bearer local-token' \
  -H 'Content-Type: application/json' \
  -d '{"id":"rainier","note":"Route closed"}'
curl 'localhost:8787/note/show?id=rainier'
```

The first call is refused with status 403 and a `PermitError`. The others answer:

```json
{"data":{"id":"rainier"}}
{"data":{"note":"Route closed"}}
```

## Check it

```bash
bunx trails deploy check --provider cloudflare
```

```text
## Deploy Check: cloudflare

Result: PASS
Lock: matches the app
Build: not checked, because there is no build output yet
```

The check compares the lock with your source, and then with what Workers can run. It names a missing binding, a schedule Workers cannot run, or a lock that is out of date, and exits with code 1. After `bunx cf build` it also reads the built Worker, and names anything the build lost. It needs no account.

The check does not look at your Cloudflare account. It cannot tell you whether a secret has a value there.

## Deploy

Sign in once:

```bash
bunx cf auth login
```

See what a deploy would run:

```bash
bun run deploy --dry-run \
  --permit '{"actors":[],"id":"local-dev","scopes":["deploy:write"]}'
```

Then run it without `--dry-run`:

```bash
bun run deploy \
  --permit '{"actors":[],"id":"local-dev","scopes":["deploy:write"]}'
```

It checks the app, runs `cf build`, checks that build, and ships exactly that build with `cf deploy --prebuilt`. If a check fails, nothing ships.

Cloudflare finds a Worker by its name, so a deploy replaces any Worker in your account that has the name in `cloudflare.config.ts`. Databases, buckets and queues are named after it too, and a new name starts with empty ones.

### Set the secret

`trails deploy` sends no secret values. Write `NOTES_TOKEN=<your token>` to a file outside the repository that only you can read. Then ship the build you just checked again, with the file:

```bash
bunx cf deploy --prebuilt --secrets-file <path-to-the-file>
```

If you deployed with a profile, add `--mode <profile>`.

Until then the app is read-only.

`trails.lock` records the names of secrets that a resource's config schema declares, and the check looks for those in the build. It does not know about `NOTES_TOKEN`, because only `src/worker.ts` reads it.

### Keep a staging copy

Pass `--profile staging` to `trails deploy`. The profile becomes the `cf` mode, and the generated config adds it to the Worker's name, so `my-app-staging` has its own address and its own storage.

## Run a trail on a schedule

Add a trail with a core `schedule()` source, and import `schedule` from `@ontrails/core`:

```typescript
export const stamp = trail('note.stamp', {
  description: 'Record the last daily check',
  implementation: async (_input, ctx) => {
    await notes.from(ctx).put('last-check', new Date().toISOString());
    return Result.ok({ done: true });
  },
  input: z.object({}),
  intent: 'write',
  on: [schedule('schedule.daily-check', { cron: '0 3 * * *' })],
  output: z.object({ done: z.boolean() }),
  permit: 'public',
  resources: [notes],
});
```

Compile, and the cron is in the lock. You do not write it in `cloudflare.config.ts`.

- Cloudflare runs crons in UTC. A source with another timezone is refused.
- The day of the week must be `*`. Cloudflare numbers weekdays differently from Trails, so a number would run on the wrong day.
- No caller is behind a schedule, so a trail that requires scopes fails with `No permit provided`. A trail with a schedule or queue source gets no HTTP route and no MCP tool, so `permit: 'public'` does not open it to callers.

To fire it now, start the Worker with `--test-scheduled` and request the cron:

```bash
bunx cf dev -- --port 8787 --test-scheduled
```

```bash
curl 'localhost:8787/__scheduled?cron=0+3+*+*+*'
curl 'localhost:8787/note/show?id=last-check'
```

A trail that receives queue messages works the same way, with a `queue()` source. The [adapter README](../../adapters/cloudflare/README.md) covers acknowledgement and retries.

## Serve MCP and static files

Both belong to the host, not to a trail, so describe them once. Create `src/host.ts`:

```typescript
import type { WorkersHostConfig } from '@ontrails/cloudflare/workers';

export const workerHost = {
  assets: { binding: 'ASSETS' },
  mcp: { path: '/mcp' },
} satisfies WorkersHostConfig;
```

Give it to both overlays in `src/app.ts`, so the lock records it. Keep any other entry the list has:

```typescript
export const trailsOverlays = [
  createDeployOverlay(workerHost),
  createCloudflareOverlay(workerHost, { bindings: { notes: 'NOTES' } }),
];
```

Install `@ontrails/mcp`, and add two options to `createWorkersHandler` in `src/worker.ts`. `include` lists the trails that become MCP tools, and `allowedHosts` lists the addresses you serve from:

```typescript
import { createFetchHandler } from '@ontrails/mcp/fetch';

import { workerHost } from './host.js';

export default createWorkersHandler(app, {
  host: workerHost,
  mcp: (context) =>
    createFetchHandler(app, {
      ...context,
      allowedHosts: ['localhost', 'my-app.example.com'],
      include: ['peak.show', 'note.show'],
    }).fetch,
  // Keep `resolvePermit` and `resources` as they were.
});
```

Say where the files are in `wrangler.config.ts`, which `cf build` reads:

```typescript
export default { assetsDirectory: './public' };
```

Compile and run the Worker again. A path with a file in `public/` gets the file, `/mcp` always reaches the Worker, and everything else goes to your trails. A path that is neither a file nor a route is a 404.

The generated Worker test needs the files as well. Add both lines to the Worker's `config` there:

```text
assets: { directory: './public', hasUserWorker: true, runWorkerFirst: ['/mcp'] },
env: { ASSETS: { type: 'assets' }, NOTES: { id: 'NOTES', type: 'kv' } },
```

Leave out `assets` and `wrangler.config.ts` if you only want MCP. Read [MCP Over HTTP](../surfaces/mcp-http.md) before you expose a trail that writes.

## See what ran

Cloudflare can record a trace of each request. To see your trails in it, install `@ontrails/observability` at the version of your other Trails packages, and add these lines to `src/worker.ts`:

```text
import { tracing } from 'cloudflare:workers';
import { registerTraceSink } from '@ontrails/core';
import { createWorkersTraceSink } from '@ontrails/observability/workers';

registerTraceSink(createWorkersTraceSink(tracing));
```

Then turn traces on in `cloudflare.config.ts`, beside `name`:

```text
observability: { traces: { enabled: true } },
```

Each trail is now a span with its name and status, and the KV reads and other Cloudflare calls it makes appear inside it. The spans include the ID of the caller's permit.

### Count runs and errors

Traces show single requests. To ask how often a trail runs, how often it fails and how long it takes, record each run in [Analytics Engine](https://developers.cloudflare.com/analytics/analytics-engine/). Add one line to your host value:

```text
analytics: { binding: 'ANALYTICS' },
```

Pass that value to `createWorkersHandler`, `createCloudflareOverlay` and `createDeployOverlay`, as you do for MCP and static files. Then compile and deploy. You do not create the dataset yourself: Cloudflare does that when the first run is recorded.

To query it, create an API token with the **Account Analytics: Read** permission. Find the dataset's name first. It starts with `trails_`:

```bash
curl "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/analytics_engine/sql" \
  --header "Authorization: Bearer $ANALYTICS_TOKEN" \
  --data "SHOW TABLES"
```

Send this the same way, with your dataset's name after `FROM`. It counts the last day's runs for each trail and result:

```sql
SELECT
  blob1 AS trail,
  blob2 AS status,
  SUM(_sample_interval) AS runs,
  quantileExactWeighted(0.95)(double1, _sample_interval) AS p95_ms
FROM trails_my_dataset
WHERE timestamp > NOW() - INTERVAL '1' DAY
GROUP BY trail, status
ORDER BY runs DESC
```

`blob3` holds the error category and `blob4` the surface. The adapter's README lists [every column](../../adapters/cloudflare/README.md#trail-runs-in-analytics-engine).

- **Count with `SUM(_sample_interval)`, not `COUNT()`.** Cloudflare [samples](https://developers.cloudflare.com/analytics/analytics-engine/sql-api/#sampling) a busy trail's runs, and that column says how many runs a row stands for.
- **Durations leave out pure computing time.** A Worker's clock [only moves on after I/O](https://developers.cloudflare.com/workers/runtime-apis/performance/), such as a database read. A trail that only computes reports 0.
- **Cloudflare keeps the data for three months**, and accepts up to [250 data points](https://developers.cloudflare.com/analytics/analytics-engine/limits/) in one Worker invocation. A trail that composes hundreds of others in one request can pass that.
- **Nothing is stored when you develop locally.**

### Send traces somewhere else

Cloudflare can export traces and logs to any service that accepts OpenTelemetry over HTTP with JSON. [Create a destination](https://developers.cloudflare.com/observability/export/opentelemetry/#create-a-destination) for each in the Cloudflare dashboard, then name them in the config:

```text
observability: {
  logs: { enabled: true, destinations: ['my-logs'], persist: false },
  traces: { enabled: true, destinations: ['my-traces'], persist: false },
},
```

**`persist` is `true` unless you set it.** Cloudflare then also stores a copy, and since December 1, 2026 that copy counts toward [ingestion and storage charges](https://developers.cloudflare.com/observability/pricing/). Set `persist: false` for both if you only read them in the other service. To send less, set `headSamplingRate`, such as `0.05` for 5% of requests.

## Deploy from CI

Commit `trails.lock`, install Node 22.19 or later beside Bun, and run the same command:

```bash
bun install --frozen-lockfile
bun test
bun run deploy \
  --permit '{"actors":[],"id":"ci","scopes":["deploy:write"]}'
```

`cf` signs in from two environment variables, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Cloudflare's [CI guide](https://developers.cloudflare.com/cf/ci/) says which permissions the token needs. Set the account ID even if the token could find it, because `cf` cannot ask in CI when there is more than one.

The check only guards deploys that go through `trails deploy`. If you call `cf deploy` yourself, run `cf build` and `trails deploy check` first, and pass `--prebuilt`.

## When something goes wrong

**The check says the lock is out of date.** Compile, commit `trails.lock`, and run it again.

**Every route answers 500, including ones that use no storage.** A binding is missing. The Worker connects every client before it runs a trail, and its log names the one that failed. See [When a binding fails](../surfaces/cloudflare.md#when-a-binding-fails).

**Every request answers with a `ValidationError` about permits.** The topo has a protected trail and the Worker has no `resolvePermit`. Add it, or list the trail in `exclude`.

**A write answers 403 with the right token.** The secret is not set, or it has another name. Set it as in [Set the secret](#set-the-secret).

**`cf` is not found, or refuses to start.** `trails deploy` uses only the `cf` installed in the app or its workspace root. Run `bun install`, and check that `node --version` is 22.19 or later.

## What has been tested

The commands up to Deploy, the schedule, MCP and static files were run with `cf` 1.4.0 against Cloudflare's local runtime. The spans in [See what ran](#see-what-ran) were checked there too, but the export was not. The deploy commands were run with `--dry-run`. Nothing on this page has been deployed to a real account yet.

## Where to go next

Five example apps in this repository follow this path and are the reference for it: [Packlist](../../examples/packlist/README.md#run-it-on-cloudflare), with a D1 store and protected writes, [Lookout](../../examples/lookout/README.md#run-it-on-cloudflare), with a Cron Trigger and D1, [Junction](../../examples/junction/README.md#run-it-on-cloudflare), with D1 and a queue, [Stash](../../examples/stash/README.md#run-it-on-cloudflare), with D1, R2 and MCP, and [Switchback](../../examples/switchback/README.md#run-it-on-cloudflare), with KV and MCP.

- [Cloudflare bindings](../surfaces/cloudflare.md): KV, blobs and queues, their limits, and their errors.
- [Cloudflare adapter](../../adapters/cloudflare/README.md): D1 stores, native resources, and every Worker option.
- [Deploy facts](../../packages/deploy/README.md): what the lock records, and what a deploy provider implements.

Where this comes from: `adapters/cloudflare/src/` (`scaffold/`, `deploy/`, `workers/`, `schedules/`), `packages/deploy/src/`, the deploy trails in `apps/trails/src/trails/`, and the tests beside them.
