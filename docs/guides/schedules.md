---
description: Run a trail on a cron schedule, start the process that keeps the schedule, run the trail by hand, and move the schedule to Cloudflare.
---

# Schedules

At the end of this guide, the peaks app counts its peaks every morning at six. You need the peaks app from [Resources](resources.md).

A schedule is one of the things a trail can list in `on`. Listing it declares when the trail should run. It does not start anything, so you also need a process that keeps the schedule.

## Declare the schedule

Create `src/trails/report.ts`:

```typescript
import { Result, schedule, trail } from '@ontrails/core';
import { z } from 'zod';

import { peakStore } from '../resources/peaks.js';

export const nightly = schedule('schedule.peak.report', {
  cron: '0 6 * * *',
  timezone: 'America/Los_Angeles',
});

export const report = trail('peak.report', {
  description: 'Count the peaks in the list and name the highest',
  examples: [
    {
      expected: { count: 2, highest: 'Mount Whitney' },
      input: {},
      name: 'Starter peaks',
    },
  ],
  implementation: (_input, ctx) => {
    const peaks = [...peakStore.from(ctx).all().values()];
    const [highest] = peaks.toSorted((a, b) => b.elevationM - a.elevationM);
    const output = { count: peaks.length, highest: highest?.name ?? null };
    ctx.logger?.info('peak report', output);
    return Result.ok(output);
  },
  input: z.object({}),
  intent: 'read',
  on: [nightly],
  output: z.object({ count: z.number(), highest: z.string().nullable() }),
  resources: [peakStore],
});
```

`cron` takes five fields: minute, hour, day of the month, month and day of the week, where 0 and 7 are Sunday. `timezone` takes an IANA name. Without one, the Bun runtime uses the machine's timezone and Cloudflare uses UTC. Trails `0.9.0` ignores `timezone` and logs a warning, so it needs a newer version.

A schedule ID [starts with `schedule.`](../lexicon.md#activation-source-ids). The scheduled run gets `{}` as its input. To send something else, set `input` in the schedule.

Import the module in `src/app.ts` and pass it to `topo()`. Then run `bun test`. The example runs as a test like any other, without waiting for six o'clock.

A trail that has anything in `on` is not exposed on the CLI, MCP, HTTP or RPC, so `bun bin/cli.ts peak report` is an unknown command. If people should be able to call the same work, put it in a trail without `on`, and [compose](composing-trails.md) that trail from the scheduled one.

## Start the schedule

Create `bin/schedules.ts`:

```typescript
import { createScheduleRuntime } from '@ontrails/core';

import { app } from '../src/app.js';

const runtime = createScheduleRuntime(app, {
  onRun: ({ error, result, status, trailId }) => {
    const problem = error ?? (result?.isErr() ? result.error : undefined);
    if (problem) {
      console.error(`${trailId} failed: ${problem.message}`);
      return;
    }
    console.log(trailId, status);
  },
});

const started = await runtime.start();
if (started.isErr()) {
  throw started.error;
}
for (const { cron, trailId } of started.value.registered) {
  console.log(`${trailId} runs on ${cron}`);
}

process.on('SIGTERM', async () => {
  await runtime.stop();
  process.exit(0);
});
```

`onRun` is called after each run. An error that the trail returned is in `result`, and `error` holds anything unexpected. `stop()` waits for a run that has already started, then closes the app's resources.

Run it:

```bash
bun bin/schedules.ts
```

```text
peak.report runs on 0 6 * * *
```

The process stays open. To see a run without waiting, change `cron` to `'* * * * *'` and start it again. At the next full minute it prints the trail's log line and the line from `onRun`:

```text
{"category":"peak.report","level":"info","message":"peak report","metadata":{"topo":"my-app","trailId":"peak.report","count":2,"highest":"Mount Whitney"},"timestamp":"2026-12-27T00:56:00.007Z"}
peak.report ok
```

Put the cron back when you are done. The schedule runs only while this process does. Nothing makes up for a run that was missed while it was stopped, and two copies of the process run the trail twice. If a run fails, nothing retries it, and the next one still happens on time.

### Schedule a protected trail

No caller is behind a schedule, so a trail that requires scopes fails with `No permit provided`. Give the runtime an identity of its own, with only the scopes its trails need:

```typescript
const runtime = createScheduleRuntime(app, {
  createContext: () => ({
    permit: { actors: [], id: 'schedules', scopes: ['peak:write'] },
  }),
});
```

Keep this file apart from any that serves HTTP or MCP over a network, so that the permit cannot reach a caller.

## Run it by hand

The Trails operator can run any trail by its ID, including one that no surface exposes:

```bash
bunx trails run peak.report --input-json '{"input":{}}' --permit '{"actors":[],"id":"local-dev","scopes":["trails:run"]}'
```

This is a real run, with the same resources as the scheduled one.

## Run it on Cloudflare

A Worker has no process to keep open, so you do not need `bin/schedules.ts` there. Cloudflare starts the Worker when a cron fires, and the handler runs every trail whose schedule matches. `timezone` must be `UTC` or left out, and the day of the week must be `*`. [Ship on Cloudflare](ship-on-cloudflare.md#run-a-trail-on-a-schedule) adds a scheduled trail and fires it on your machine.

## Where to go next

- [Signals](signals.md) run a trail when another trail says that something happened.
- [A scheduled trail never runs](troubleshooting.md#a-scheduled-trail-never-runs) covers the usual cause.
- [Lookout](../../examples/lookout/README.md) is a complete app that uses schedules and signals together.

Where this comes from: `packages/core/src/schedule.ts`, `schedule-runtime.ts` and `surface-filter.ts`, and their tests.
