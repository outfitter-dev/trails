---
description: Bind the KV, blob and queue resources your trails declare to a Worker's own bindings, test them, move from the native Cloudflare resources, and look up limits, cursors and errors.
---

# Cloudflare bindings

By the end of this page the peaks app will keep notes in Workers KV when it runs on Cloudflare, and in memory when its tests run, with no change to the trails.

The trails depend on portable [resources](../guides/resources.md) from `@ontrails/kv`, `@ontrails/blob` and `@ontrails/queue`. The Worker entry file connects each one to a binding. This page covers that connection. The [Cloudflare adapter](../../adapters/cloudflare/README.md) covers everything about hosting: the Worker entry, routes, MCP, assets, D1, cron, queue consumers and [deployment configuration](../../adapters/cloudflare/README.md#typed-cloudflare-deployment-configuration).

You need the app from [Getting Started](../start/getting-started.md), and a Cloudflare account with Wrangler if you want to deploy it. Nothing here creates a namespace, bucket or queue.

## Store notes in KV

Add `@ontrails/cloudflare`, and the role packages it has as peers: `@ontrails/kv`, `@ontrails/blob` and `@ontrails/queue`. Install all of them at the exact version of your other Trails packages. The adapter README lists [what each entry needs](../../adapters/cloudflare/README.md#what-each-entry-needs).

Create `src/trails/note.ts`. The trails name the resource and nothing about Cloudflare:

```typescript
import { Result, trail } from '@ontrails/core';
import { kv } from '@ontrails/kv';
import { z } from 'zod';

export const notes = kv('notes');

export const save = trail('note.save', {
  description: 'Save a note about a peak',
  implementation: async (input, ctx) => {
    await notes.from(ctx).put(input.id, input.note);
    return Result.ok({ id: input.id });
  },
  input: z.object({ id: z.string(), note: z.string() }),
  intent: 'write',
  output: z.object({ id: z.string() }),
  resources: [notes],
});

export const show = trail('note.show', {
  description: 'Read the note about a peak',
  implementation: async (input, ctx) =>
    Result.ok({ note: await notes.from(ctx).get(input.id) }),
  input: z.object({ id: z.string() }),
  intent: 'read',
  output: z.object({ note: z.string().nullable() }),
  resources: [notes],
});
```

Import the module in `src/app.ts` and pass it to `topo()` beside `peak`.

Then create `src/worker.ts`, the only file that knows about Cloudflare:

```typescript
import { createCloudflareKvBinding } from '@ontrails/cloudflare/kv';
import { createWorkersHandler } from '@ontrails/cloudflare/workers';

import { app } from './app.js';
import { notes } from './trails/note.js';

export default createWorkersHandler(app, {
  resources: (env) => ({
    [notes.id]: createCloudflareKvBinding(env['NOTES'], { binding: 'NOTES' }),
  }),
});
```

`NOTES` is the binding's name in your Wrangler configuration, which is also where the namespace ID belongs:

```toml
kv_namespaces = [
  { binding = "NOTES", id = "<namespace-id>" }
]
```

## Check it

You can test the trails without a Cloudflare account, because each portable resource has its own in-memory mock. The two trails only make sense together, so test them with a [scenario](../guides/testing.md#test-several-trails-in-a-row). Create `__tests__/note.test.ts`:

```typescript
import { scenario } from '@ontrails/testing';

import { app } from '../src/app.js';
import { save, show } from '../src/trails/note.js';

scenario('Save a note and read it back', app, [
  { compose: save, input: { id: 'rainier', note: 'Route closed' } },
  {
    compose: show,
    expected: { note: 'Route closed' },
    input: { id: 'rainier' },
  },
]);
```

Run `bun test`. The scenario passes only if the second step reads what the first one saved.

Outside tests there is no fallback to memory. Run the Worker locally with your usual Wrangler setup, then write and read a note at its address:

```bash
curl -X POST "$WORKER_URL/note/save" \
  -H 'Content-Type: application/json' \
  -d '{"id":"rainier","note":"Route closed"}'
curl "$WORKER_URL/note/show?id=rainier"
```

```json
{"data":{"id":"rainier"}}
{"data":{"note":"Route closed"}}
```

## Bind blobs and queues

The other two roles work the same way:

```typescript
import { blob } from '@ontrails/blob';
import { queueProducer } from '@ontrails/queue';

export const photos = blob('photos');
export const surveys = queueProducer<{ id: string }>('surveys');
```

```typescript
import { createCloudflareKvBinding } from '@ontrails/cloudflare/kv';
import { createCloudflareQueueBinding } from '@ontrails/cloudflare/queues';
import { createCloudflareBlobBinding } from '@ontrails/cloudflare/r2';
import { createWorkersHandler } from '@ontrails/cloudflare/workers';

import { app } from './app.js';
import { notes, photos, surveys } from './resources.js';

export default createWorkersHandler(app, {
  resources: (env) => ({
    [notes.id]: createCloudflareKvBinding(env['NOTES'], { binding: 'NOTES' }),
    [photos.id]: createCloudflareBlobBinding(env['PHOTOS'], {
      binding: 'PHOTOS',
      maxBufferedBytes: 1_048_576,
    }),
    [surveys.id]: createCloudflareQueueBinding(env['SURVEYS']),
  }),
});
```

Each function returns an ordinary client for that role. It does not change the resource definition or register anything globally, and explicit bindings are resolved again whenever the Worker receives a different `env`.

## Start a new app on Cloudflare

```bash
trails create my-app --deploy cloudflare \
  --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'
```

This adds a Worker entry, `cloudflare.config.ts`, a test that runs the Worker in Miniflare, and a `deploy` script. After you install and compile the app, `bunx cf auth login` signs you in and `bun run deploy` ships it. The command prints both with the permit they need.

In a terminal, the command then offers to install, compile, sign in and deploy, one step at a time. It stops at the first step you decline, and signing in and deploying default to no. In CI, with `--json`, and over MCP it runs nothing. It returns the same steps in `nextCommands`, each with the directory to run it in (`cwd`) and whether a person has to do it (`needsPerson`).

Trails writes these files once and never changes them again. Bindings, triggers and secrets come from `trails.lock`, so the config file stays short. A trail that needs a permit starts in the Worker's `exclude` list. To serve it, pass `resolvePermit` in `src/worker.ts` and take it off the list.

## Add Cloudflare to an existing app

```bash
trails add deploy cloudflare \
  --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'
```

This adds the same files, packages, overlays, script and `.gitignore` line, but only where they are missing. It keeps every file, package version and script you already have, and tells you what to change by hand. Run it again at any time: an app that is set up stays as it is. `--dry-run` shows the plan and writes nothing.

If the app has a Wrangler config and no `cloudflare.config.ts`, the command first runs `cf migrate --force`. That converts the config, and it also edits `package.json`, `tsconfig.json` and `.gitignore`. Commit your work first, so you can review the change. The old config stays until you delete it. `cf` has to be installed in the app for this. If it is not, nothing changes and the command prints how to install it.

After a migration, or when you already have a `cloudflare.config.ts`, Trails leaves that file alone. Spread `fromTrailsLock` into it, as in the [adapter README](../../adapters/cloudflare/README.md#typed-cloudflare-deployment-configuration), so your bindings, triggers and secrets come from `trails.lock`.

## Check before you deploy

`trails deploy check --provider cloudflare` compares the app's lock with what Workers can run and with your last `cf build`. It names a missing binding, cron, queue consumer or secret before anything ships. `trails warden` warns earlier about a schedule that Workers cannot run, such as one outside UTC. The check needs the binding name of each portable resource in the Cloudflare overlay. See [Check a Worker before you deploy](../../adapters/cloudflare/README.md#check-a-worker-before-you-deploy).

`trails deploy --provider cloudflare` runs the same check around `cf build` and `cf deploy --prebuilt`, so only a checked build ships. See [Deploy a Worker](../../adapters/cloudflare/README.md#deploy-a-worker).

## When a binding fails

**`Cloudflare KV binding must provide get, put, delete and list`.** The name passed to `env` does not match a binding on the Worker, or it is bound to something else. Compare it with your Wrangler configuration. The Worker builds every client before it runs a trail, so one missing binding fails every route, including routes that do not use it. The client gets a plain 500 without this message, and the Worker log has it.

**A list stops early.** A page can be short, or even empty, before the end. Keep going until `complete` is `true`.

**A cursor is rejected.** A cursor works for one binding and one prefix. If the binding function was not given a `binding` name, the cursor works only on the client that issued it, so it fails when another Worker instance answers. Pass the name, then start the list again. See [Cursors](#cursors).

**A write failed with `NetworkError`.** Cloudflare may or may not have accepted it. See [Errors](#errors) before you retry.

For other symptoms, see [Troubleshooting](../guides/troubleshooting.md).

## Rules for each role

### KV

- Pass `ttlSeconds` to expire a key. Workers KV refuses a value under 60 seconds.
- A list returns at most 1000 keys, as strings.
- There is no absolute expiry in the portable contract. Work out a relative time, or stay on the native resource.

### Blobs

- A write takes a `Uint8Array` or a stream of bytes, and `mimeType` sets the type. Encode text yourself.
- `put`, `head` and `list` return `{ key, size, mimeType }`. `get` returns a `BlobRef` or `null`, and its bytes are in `data`. Each read gives a new stream, and `head` and `list` never read a body.
- The stored type survives writes, reads and lists. Without one it is `application/octet-stream`; nothing is guessed from the file name.
- `size` is the stored size. The Workers runtime controls HTTP framing and may leave out `Content-Length` on a streamed response.

`maxBufferedBytes` is required, a positive whole number of bytes. A stream is read into memory up to that limit and then written once. There is no default, because the right number depends on your payloads and memory. A `Uint8Array` is written directly and is not limited by it.

- If the stream is too long, fails, or has an invalid chunk, nothing is written and an existing object is untouched.
- Once the write has started, a failure can leave the outcome unknown. Nothing is rolled back or retried.
- The limit counts payload bytes. It does not cap the Worker's total memory, concurrent requests or the final copy.

### Queues

- A message is plain JSON with no cycles: objects, arrays, primitives or `null`.
- A batch is copied and checked as a whole before anything is sent. An empty batch does nothing.
- `delaySeconds` is set for each message. Leaving it out keeps the queue's default, and `0` asks for no delay.
- The binding refuses more than 100 messages in a batch, a delay over 24 hours, a message over 128 KB, or a batch over 256 KB. Cloudflare also counts its own metadata, so a batch just under the limit can still be refused.
- Success means that Cloudflare accepted the message. It says nothing about processing or order.

Receiving messages is a trail with a core `queue()` source. Its `parse` schema checks each body, because the producer's type is not checked against it. The [adapter README](../../adapters/cloudflare/README.md) owns acknowledgement and retries, in its `/queues` section.

Cloudflare publishes its current [KV limits](https://developers.cloudflare.com/kv/platform/limits/) and [Queues limits](https://developers.cloudflare.com/queues/platform/limits/). KV Instant has different limits and is not the KV described here.

### Cursors

A cursor continues one list, on one binding, with one prefix. Every Worker instance builds its own clients, and so does a new `env`, so two pages of one list can come from two clients. The `binding` option, which repeats the binding's name, lets a cursor work on every client of that binding. Without it, a cursor works only on the client that issued it.

The adapter checks the name and the prefix. It cannot see which namespace or bucket is behind the name, so two Workers that use one name for different storage accept each other's cursors. Do not pass a cursor between Workers or resources, or reuse one from the native API. It is not a credential, and its format can change between deployments.

### Errors

These clients reject their promises with a `TrailsError`. Catch it in the implementation and return it with `Result.err()`:

| Cause | Error |
| --- | --- |
| An invalid argument, limit or cursor | `ValidationError` |
| An error that is already a `TrailsError` | The same error |
| Any other failure from Cloudflare | `NetworkError`, with the original as `cause` |
| A malformed answer from Cloudflare, or a fault in the adapter | An internal error |

A failed read is never reported as a missing value, and a failed list is never an empty page.

`NetworkError` counts as retryable, so a queue consumer may run the message again. That does not prove the first attempt had no effect. The binding adds no retries of its own, does not split batches, and does not promise exactly-once delivery. Make repeated writes safe.

## Move from the native resources

`cloudflareKv`, `cloudflareR2` and `cloudflareQueue` still work, and can sit beside portable resources in one app. Move one when you want the trail to run elsewhere. Keep it when you need something only Cloudflare offers.

Keep the resource ID, change the declaration, and add the binding to `resources(env)`. Changing the import alone leaves the resource with no binding.

| Native declaration | Portable declaration | Binding |
| --- | --- | --- |
| `cloudflareKv('notes', { binding: 'NOTES' })` | `kv('notes')` | `createCloudflareKvBinding(env['NOTES'], { binding: 'NOTES' })` |
| `cloudflareR2('photos', { binding: 'PHOTOS' })` | `blob('photos')` | `createCloudflareBlobBinding(env['PHOTOS'], { binding: 'PHOTOS', maxBufferedBytes })` |
| `cloudflareQueue<Body>('surveys', { binding: 'SURVEYS' })` | `queueProducer<Body>('surveys')` | `createCloudflareQueueBinding<Body>(env['SURVEYS'])` |

Then review each call:

- **KV.** `expirationTtl` becomes `ttlSeconds`, and `list_complete` becomes `complete`.
- **R2.** Conditions, ranges, checksums, versions, multipart uploads and unbuffered streaming exist only on the native resource.
- **Queues.** The `v8`, text and bytes content modes exist only on the native resource.

One thing changes in the lock. An app that exports `cloudflareOverlay` records each native resource's binding under `deploy.cloudflare`. A portable resource is recorded there only when you name its binding in the overlay's `bindings` option, as in `createCloudflareOverlay({}, { bindings: { notes: 'NOTES' } })`. Without that, write its binding in your deployment configuration yourself. The `deploy` overlay from [`@ontrails/deploy`](../../packages/deploy/README.md) lists both kinds by role, without a binding name.

## What has been tested

The same contract tests run against each role package's memory mock and against Miniflare's own KV, R2 and queues, with compatibility date `2026-12-04`. A separate test runs a bundled Worker that streams to R2 and receives a queue message again after a failure. None of this has been run against a real Cloudflare account, and it says nothing about KV consistency between regions.

## Where to go next

- [Cloudflare adapter](../../adapters/cloudflare/README.md): host the app, serve MCP, and deploy.
- [Resources](../guides/resources.md): declare, mock and override resources.
- [HTTP Surface](http.md): the routes that the Worker serves.

Where this comes from: `adapters/cloudflare/src/` (`kv/binding.ts`, `r2/binding.ts`, `queues/binding.ts`, `binding-cursor.ts`, `binding-errors.ts`, `workers/host.ts`), and the tests beside them.
