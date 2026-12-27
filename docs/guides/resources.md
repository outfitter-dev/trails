---
description: Move a trail's data into storage by declaring a resource with a live instance, a test mock and a dry run, and learn when Trails creates and disposes it.
---

# Resources

At the end of this guide the peaks live in a file instead of a `Map` in the source, a new `peak.add` command changes them, `--dry-run` previews the change, and your tests still run without touching the file.

A [resource](../lexicon.md) is something a trail needs from outside itself: a database, an API client, a cache, or here a JSON file. You define it once. Each trail that uses it says so, and Trails creates it, passes it in and replaces it in tests.

You need the app from [Getting Started](../start/getting-started.md) with the `peak.list` trail from [Testing](testing.md).

## Define the resource

Create `src/resources/peaks.ts`. Most of it is ordinary code that reads and writes the peaks. The last statement is the resource:

```typescript
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { Result, resource } from '@ontrails/core';
import { z } from 'zod';

export const peakSchema = z.object({
  elevationM: z.number().describe('Summit elevation in metres'),
  name: z.string(),
});

const peaksFileSchema = z.record(z.string(), peakSchema);

type Peak = z.infer<typeof peakSchema>;

interface PeakStore {
  readonly all: () => ReadonlyMap<string, Peak>;
  readonly put: (id: string, peak: Peak) => void;
}

const starterPeaks: readonly (readonly [string, Peak])[] = [
  ['rainier', { elevationM: 4392, name: 'Mount Rainier' }],
  ['whitney', { elevationM: 4421, name: 'Mount Whitney' }],
];

const createMemoryStore = (
  entries: Iterable<readonly [string, Peak]>
): PeakStore => {
  const peaks = new Map(entries);
  return {
    all: () => peaks,
    put: (id, peak) => {
      peaks.set(id, peak);
    },
  };
};

const createFileStore = (path: string): PeakStore => {
  const all = (): ReadonlyMap<string, Peak> =>
    existsSync(path)
      ? new Map(
          Object.entries(
            peaksFileSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
          )
        )
      : new Map(starterPeaks);
  return {
    all,
    put: (id, peak) => {
      const next = Object.fromEntries([...all(), [id, peak]]);
      writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`);
    },
  };
};

export const peakStore = resource('peak.store', {
  create: ({ cwd }) =>
    Result.ok(createFileStore(join(cwd ?? '.', 'peaks.json'))),
  description: 'Peaks, kept in peaks.json in the working directory',
  mock: () => createMemoryStore(starterPeaks),
});
```

- `create` returns the live instance in a [`Result`](../lexicon.md#other-plain-terms). A failure here, such as a database that refuses the connection, stops the trail before its implementation starts.
- `mock` returns the instance that tests use.

`create` receives `cwd`, `env`, `workspaceRoot` and the resource's own config. It does not receive the request, because one instance serves many runs. The type of the instance is inferred from what `create` returns.

## Register it

Add the resource to the [topo](../lexicon.md#topo) in `src/app.ts` before you use it:

```typescript
import * as peaks from './resources/peaks.js';

export const app = topo('my-app', hello, peak, peaks);
```

Do this step first. Tests find mocks through the topo, so a trail that declares an unregistered resource runs its tests against the live one. With this example, that would write `peaks.json` during `bun test`.

## Use it from a trail

In `src/trails/peak.ts`, delete the `peaks` map and import the resource and its schema:

```typescript
import { peakSchema, peakStore } from '../resources/peaks.js';
```

Then change three fields of `peak.show`:

<!-- ropes-disable-next-line code-block-parse -->

```typescript
implementation: (input, ctx) => {
  const peak = peakStore.from(ctx).all().get(input.id);
  if (!peak) {
    return Result.err(new NotFoundError(`No peak named "${input.id}"`));
  }
  return Result.ok(peak);
},
output: peakSchema,
resources: [peakStore],
```

`resources` declares what the trail needs, and `peakStore.from(ctx)` returns the instance with its type. Make the same change in `peak.list`: add `resources: [peakStore]`, give its implementation a `ctx` parameter, read from `peakStore.from(ctx).all().values()`, and use `z.array(peakSchema)` in its output.

Now add a trail that writes. Import `AlreadyExistsError` from `@ontrails/core` as well:

```typescript
export const add = trail('peak.add', {
  args: ['id'],
  description: 'Add a peak',
  examples: [
    {
      expected: { elevationM: 4322, name: 'Mount Shasta' },
      input: { elevationM: 4322, id: 'shasta', name: 'Mount Shasta' },
      name: 'New peak',
    },
    {
      error: 'AlreadyExistsError',
      input: { elevationM: 4392, id: 'rainier', name: 'Mount Rainier' },
      name: 'Peak that is already listed',
    },
  ],
  implementation: ({ id, ...peak }, ctx) => {
    const peaks = peakStore.from(ctx);
    if (peaks.all().has(id)) {
      return Result.err(
        new AlreadyExistsError(`A peak named "${id}" already exists`)
      );
    }
    peaks.put(id, peak);
    return Result.ok(peak);
  },
  input: peakSchema.extend({
    id: z.string().describe('Short name for the peak, such as "shasta"'),
  }),
  intent: 'write',
  output: peakSchema,
  permit: 'public',
  resources: [peakStore],
});
```

`args: ['id']` makes the ID a positional argument on the command line. A trail that writes should say who may run it. `permit: 'public'` means anyone, which suits a tool on your own machine. Require scopes instead before you serve the trail over a network, as the [Permits guide](permits.md) describes.

If you only know the ID of a resource at run time, `ctx.resource?.<PeakStore>('peak.store')` finds the same instance. Prefer `from(ctx)`, which carries the type.

## Check that it works

```bash
bun bin/cli.ts peak add shasta --name "Mount Shasta" --elevation-m 4322
bun bin/cli.ts peak show shasta
```

Both commands print the new peak:

```text
{
  "elevationM": 4322,
  "name": "Mount Shasta"
}
```

The second command is a separate process, so the peak came from `peaks.json`. The file is data, not source, so add it to `.gitignore`. Adding it again fails with `Error: A peak named "shasta" already exists` and exit code 3.

Run `bun test` too. Two of the scenarios in `__tests__/peak.test.ts` fail until the next section, and everything else passes.

## Test without the real thing

`testAll` and the helpers inside it call `mock()` for every resource in the topo that has one. The example that adds Mount Shasta passes on every run because each test starts from a new mock.

`testTrail` runs only the implementation, so you pass the instance yourself. In `__tests__/peak.test.ts`, import `peakStore`, build a context, and give it to each `testTrail` call as the third argument:

```typescript
import { peakStore } from '../src/resources/peaks.js';

const ctx = { extensions: { [peakStore.id]: await peakStore.mock?.() } };

testTrail(list, [/* the same scenarios */], ctx);
```

The surface harnesses use live resources unless you replace them. Do that in `__tests__/surfaces.test.ts`, for each harness:

```typescript
const resources = { [peakStore.id]: await peakStore.mock?.() };

const cli = createCliHarness({ graph: app, resources });
```

The `resources` option, keyed by resource ID, works the same way on `testAll`, `testExamples`, `testContracts`, `run()` and `surface()`. When you pass one to a test helper, pass a function that returns the options, so that each test gets its own instance:

```typescript
testAll(app, () => ({
  resources: { [peakStore.id]: createSpecialTestStore() },
}));
```

Some things have no honest stand-in, such as a hardware signing key. Give those resources `unmockable: { reason: '…' }` in place of `mock`. Pass an override for every example that needs one.

With no `mock` and no override, the helpers call the resource's real `create`, so a test could reach a live database or service. `unmockable` records the reason, but it does not stop that. Warden's `resource-mock-coverage` rule warns about a resource that has neither `mock` nor `unmockable`.

## Check that the mock tells the truth

Every test above trusts the mock. If it behaves differently from the file store, those tests pass and the app still breaks. `createResourceContractCases` runs one list of calls and expected outcomes against both. It needs a Trails version newer than `0.9.0`. Create `__tests__/peak-store-contract.test.ts`:

```typescript
import { describe, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createResourceContractCases, expectOk } from '@ontrails/testing';

import { peakStore } from '../src/resources/peaks.js';

const fileStore = async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'peaks-'));
  const context = {
    config: undefined,
    cwd,
    env: {},
    workspaceRoot: undefined,
  };
  return {
    dispose: () => rmSync(cwd, { recursive: true }),
    instance: expectOk(await peakStore.create(context)),
  };
};

const shasta = { elevationM: 4322, name: 'Mount Shasta' };
const rainier = { elevationM: 4392, name: 'Mount Rainier' };
const whitney = { elevationM: 4421, name: 'Mount Whitney' };

describe.each([
  ['mock', undefined],
  ['file store', fileStore],
])('peak.store %s', (_, createSubject) => {
  const cases = createResourceContractCases(
    peakStore,
    [
      {
        expected: new Map([
          ['rainier', rainier],
          ['whitney', whitney],
        ]),
        method: 'all',
        name: 'starts with two peaks',
      },
      {
        before: [{ args: ['shasta', shasta], method: 'put' }],
        expected: new Map([
          ['rainier', rainier],
          ['whitney', whitney],
          ['shasta', shasta],
        ]),
        method: 'all',
        name: 'keeps an added peak',
      },
    ],
    { createSubject }
  );
  for (const { check, name } of cases) {
    test(name, check);
  }
});
```

Each case gets its own instance. It makes the calls in `before`, then calls `method` with `args` and checks what comes back:

- `expected` is the whole value, and `expectedMatch` is part of it. With neither, the call only has to succeed.
- `error` is the name of the error class the call must fail with. A method may throw it or return it in a `Result`.
- `ignore` lists paths to leave out of the comparison with `expected`, for values that differ on every run. `*.createdAt` skips that field on every item.

Without `createSubject`, the cases use the mock. They never fall back to `create`, so a test cannot reach a live service by accident. When the real resource is a service, run its cases only on request, for example with `describe.skipIf(process.env['PEAK_SERVICE'] === undefined)`.

The built-in key-value, blob and queue roles have ready-made cases for people who write an adapter. These cases are for the resources your app defines.

## Dry run

A dry run runs a trail for real, except that nothing it writes lasts. The resource makes that true, so the trail does not change. Add `dryRun` to `peakStore`. It needs a Trails version newer than `0.9.0`:

<!-- ropes-disable-next-line code-block-parse -->

```typescript
dryRun: (live) => Result.ok({ instance: createMemoryStore(live.all()) }),
```

It receives the live instance and returns one that reads the same data and keeps writes to itself. Now `peak add` has a `--dry-run` flag:

```bash
bun bin/cli.ts peak add adams --name "Mount Adams" --elevation-m 3743 --dry-run
```

```text
Dry run: nothing was changed.
{
  "elevationM": 3743,
  "name": "Mount Adams"
}
```

`bun bin/cli.ts peak show adams` still answers `Error: No peak named "adams"`. To check the promise in a test, create `__tests__/peak-store.test.ts`:

```typescript
import { test } from 'bun:test';

import { assertDryRunIsolated } from '@ontrails/testing';

import { peakStore } from '../src/resources/peaks.js';

test('a dry run never reaches the real peaks', async () => {
  await assertDryRunIsolated(peakStore, {
    snapshot: (peaks) => [...peaks.all()],
    write: (peaks) =>
      peaks.put('shasta', { elevationM: 4322, name: 'Mount Shasta' }),
  });
});
```

`assertDryRunIsolated` fails when a write reaches the live instance, or when the dry run cannot see its own write.

If the dry-run instance holds something that needs closing, return a `dispose` function next to `instance`. `create` still runs in a dry run, so it must not change anything a user would notice, such as creating a database file. The JSON file and Drizzle SQLite [stores](../../packages/store/README.md#dry-run) already have a `dryRun`.

### Which trails support it

Trails derives the answer:

- A trail with `intent: 'read'` always supports dry run.
- A trail that writes supports it when every resource it declares is `access: 'readonly'` or has a `dryRun`, and every trail it composes supports it too. A resource that sets no `access` counts as one that can write.
- A trail that writes and declares neither resources nor composed trails does not, because there is nothing to derive from.

You can also say so on the trail. `dryRun: true` promises that the implementation reads `ctx.dryRun` and changes nothing when it is set. Prefer a resource where one fits. `dryRun: false` turns dry run off, for example for a trail that sends email.

`deriveDryRunSupport(trail, topo)` from `@ontrails/core` returns the answer with its reasons. In `trails.lock`, a trail that writes and supports dry run has `dryRunCapable: true`. [Warden](warden.md#dry-run) reports a trail that makes changes around its resources.

### What happens during one

- A trail that does not support dry run returns a `ValidationError` that names the cause, before any resource is created.
- Every composed trail is part of the dry run. They share one dry-run instance of each resource, so a later trail reads what an earlier one staged.
- [Signals](signals.md) are held. They are recorded in the trace as `signal.held`, and no consumer runs.
- The root span of the trace has `trails.dry_run: true`.

Callers ask for one with `--dry-run` on the [CLI](../surfaces/cli.md#dry-run), `dryRun=true` over [HTTP](../surfaces/http.md#dry-run), a `dryRun` argument over [MCP](../surfaces/mcp.md#dry-run), and a call option in the [library](../../packages/library/README.md) and [typed client](../../packages/client/README.md#preview-a-write). A trail in a live run can preview one step with `ctx.compose(trail, input, { dryRun: true })`.

## Give a resource settings

A resource that needs a URL or a pool size declares a `config` schema. `create` receives the validated, typed value:

```typescript
import { Result, resource } from '@ontrails/core';
import { z } from 'zod';

export const weatherApi = resource('weather.api', {
  config: z.object({ baseUrl: z.url() }),
  create: ({ config }) =>
    Result.ok({ url: (id: string) => `${config.baseUrl}/${id}` }),
  mock: () => ({ url: (id: string) => `mock:${id}` }),
});
```

Pass the values when you open the app, keyed by resource ID:

```typescript
await surface(app, {
  configValues: { 'weather.api': { baseUrl: 'https://weather.example' } },
});
```

`run()` takes the same option. Without a value the trail fails with `Resource "weather.api" declares a config schema but no config was provided`, even when every field has a default. Trails does not read your app's config for you. To build the values from files, profiles and environment variables, use `defineConfig()` and `collectResourceConfigs()` from [`@ontrails/config`](../../packages/config/README.md).

## Build one resource on another

A resource names the resources it needs in a map, and receives them in `create`:

```typescript
export const forecastCache = resource('forecast.cache', {
  create: ({ resources }) => {
    const seen = new Map<string, string>();
    return Result.ok({
      get: (id: string) => {
        const url = seen.get(id) ?? resources.api.url(id);
        seen.set(id, url);
        return url;
      },
    });
  },
  mock: () => ({ get: (id: string) => `mock:${id}` }),
  resources: { api: weatherApi },
});
```

Trails creates them in dependency order. A trail declares only the one it uses directly, and the topo must contain them all. A cycle is a `ValidationError`.

## Know when it is created and disposed

A resource is created the first time a trail that declares it runs, after the input has been validated and the permit checked, and before any layer or the implementation. [Architecture](../concepts/architecture.md#the-shared-executetrail-pipeline) has the full order.

The instance is then kept for the life of the process and shared by later runs with the same `cwd`, `env`, `workspaceRoot` and config. If a later resource in the same run fails to start, Trails disposes the ones that run created, last first, and the next run tries again. An instance that another run is already using is left alone.

Give a resource a `dispose` function when it holds a connection or a file handle. If your process owns the app's lifetime, dispose everything at shutdown:

```typescript
import { createTrailContext, drainResources } from '@ontrails/core';

const drained = await drainResources(
  [...app.resources.values()],
  createTrailContext(),
  configValues
);
```

`drainResources` disposes a resource before the ones it depends on. If one fails to close, it carries on with the rest and then returns an error. The report, or the error's context, lists what was `disposed` and `evicted`.

Pass the same context and config the trails ran with, because they identify the instance. If they differ, nothing is disposed and the report lists the resource under `missed`. Call it again with the right values. Config that is missing for a resource nothing has used is not a problem. If config for a cached resource no longer validates, the resource is still disposed and the config error is returned.

A resource can also have a `health` function that returns a `Result`. Trails records in the topo that it exists, and your own readiness check can call it.

## Start from a scaffold

To begin with a small in-memory resource and a test for it, run this from the app root:

```bash
bunx trails add resource cache.main \
  --description 'In-memory values' \
  --permit '{"id":"local-scaffold","scopes":["project:write"]}'
```

It writes `src/resources/cache-main.ts` and `__tests__/cache-main.test.ts`, and exports `cache_mainResource`. The starter is a `Map` filled from `config.initialValues`, so a live run needs a config value such as `{ initialValues: {} }`. Register the resource yourself. The rules for IDs and files are the same as for [signal scaffolds](signals.md#start-from-a-scaffold).

## When something goes wrong

- **`Resource "peak.store" not provisioned in context`** The implementation asked for a resource it was not given. Add it to the trail's `resources`, or pass it in `extensions` if the call is a `testTrail`.
- **`Topo validation failed with …`** A trail declares a resource the topo does not contain. Register the module in `src/app.ts`.
- **`error: unknown option '--dry-run'`** The trail does not support dry run. Call `deriveDryRunSupport` to see which resource or composed trail is in the way.
- **Tests change real data.** The resource is missing from the topo, has no `mock`, or is used by a harness without a `resources` override.

For anything else, see [Troubleshooting](troubleshooting.md).

## Where to go next

- [Composing trails](composing-trails.md) builds a new trail out of the ones you have.
- [Stores](stores.md) derives a typed, SQLite-backed store and its trails from a schema, so you do not write one by hand.
- [ADR-0009](../adr/0009-first-class-resources.md) records why resources work this way.

Where this comes from: `packages/core/src/resource.ts`, `resource-config.ts` and `dry-run.ts`, `packages/testing/src/resource-dry-run.ts`, `apps/trails/src/trails/add-resource.ts`, and their tests.
