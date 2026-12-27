---
description: Write a trail test-first from its examples, add edge-case scenarios, and check what the CLI, MCP and HTTP surfaces make of it, all in process.
---

# Testing

At the end of this guide your app has a second [trail](../lexicon.md#trail), `peak.list`, that you wrote test-first. It also has scenario tests for the edge cases, and tests that run your trails through the CLI, MCP and HTTP [surfaces](../lexicon.md#surface) without starting a server.

You need the app from [Getting Started](../start/getting-started.md), with `peak.show` in `src/trails/peak.ts`. Everything here runs with `bun test`.

## The core idea

The `examples` on a trail are its first tests. Each one is an input and the result it should produce. The test helpers run every example and check the result, `trails guide` lists them, and agents read them to learn what the trail does. You write the happy path once, on the trail.

The generated `__tests__/examples.test.ts` already does this for the whole [topo](../lexicon.md#topo). A trail you register is tested as soon as it has an example.

## Write the examples first

Add a trail to `src/trails/peak.ts` whose examples say what you want and whose [implementation](../lexicon.md#implementation) does not do it yet:

```typescript
export const list = trail('peak.list', {
  description: 'List peaks from highest to lowest',
  examples: [
    {
      expected: {
        peaks: [
          { elevationM: 4421, name: 'Mount Whitney' },
          { elevationM: 4392, name: 'Mount Rainier' },
        ],
      },
      input: {},
      name: 'Every peak, highest first',
    },
    {
      expected: { peaks: [{ elevationM: 4421, name: 'Mount Whitney' }] },
      input: { minElevationM: 4400 },
      name: 'Only peaks above 4400 metres',
    },
  ],
  implementation: () => Result.ok({ peaks: [] }),
  input: z.object({
    minElevationM: z
      .number()
      .default(0)
      .describe('Leave out peaks lower than this, in metres'),
  }),
  intent: 'read',
  output: z.object({
    peaks: z.array(z.object({ elevationM: z.number(), name: z.string() })),
  }),
});
```

`src/app.ts` already registers everything `peak.ts` exports, so there is nothing to wire up. Run `bun test`. It prints a diff for each example and ends with:

```text
(fail) contract > peak.list > example: Only peaks above 4400 metres

 13 pass
 2 fail
```

The two failures are the two examples. Now replace the implementation:

<!-- ropes-disable-next-line code-block-parse -->

```typescript
implementation: (input) =>
  Result.ok({
    peaks: [...peaks.values()]
      .filter((peak) => peak.elevationM >= input.minElevationM)
      .toSorted((a, b) => b.elevationM - a.elevationM),
  }),
```

```text
 15 pass
 0 fail
```

That is the loop for any trail: write the examples, watch them fail, implement until they pass, then tidy up while they stay green.

## Choose how strictly an example checks

What an example declares decides what is checked. The first of these that is present wins.

| The example has | The test passes when |
| --- | --- |
| `expected` | The trail succeeds and the value is deeply equal to `expected` |
| `expectedMatch` | The trail succeeds and the value contains everything in `expectedMatch` |
| `error` | The trail fails with that error class, given by name, such as `'NotFoundError'` |
| None of them | The trail succeeds and the value matches the `output` schema |

Use `expectedMatch` when part of the output is generated, such as an ID or a timestamp. Extra object keys are ignored at every level, and an array matches when it contains the listed items in any order. Maps and sets match the same way, and a date must be equal.

An example can also list the [signals](signals.md) the trail should fire. See [Assert that a trail fires](signals.md#assert-that-a-trail-fires).

## Add the cases that do not belong in examples

Examples are for readers as well as tests, so keep them few and typical. Put boundary values, bad input and regressions in a test file with `testTrail`. Create `__tests__/peak.test.ts`:

```typescript
import { NotFoundError, ValidationError } from '@ontrails/core';
import { testTrail } from '@ontrails/testing';

import { list, show } from '../src/trails/peak.js';

testTrail(list, [
  {
    description: 'a floor above every peak gives an empty list',
    expectValue: { peaks: [] },
    input: { minElevationM: 9000 },
  },
  {
    description: 'a floor that is not a number is rejected',
    expectErr: ValidationError,
    input: { minElevationM: 'high' },
  },
]);

testTrail(show, [
  {
    description: 'the error names the peak that was asked for',
    expectErr: NotFoundError,
    expectErrMessage: '"olympus"',
    input: { id: 'olympus' },
  },
]);
```

`expectErrMessage` checks that the message contains the text. When any success will do, use `expectOk: true`.

`testTrail` validates the input and then runs only the implementation. It does not resolve [resources](resources.md) or provide `ctx.compose()`. Its third argument is a partial context, and the [Resources guide](resources.md#test-without-the-real-thing) shows how to pass a resource through it.

## Check what the surfaces do

A harness runs a surface in the test process. There is no subprocess, port or network. Create `__tests__/surfaces.test.ts`:

```typescript
import { expect, test } from 'bun:test';

import { createCliHarness } from '@ontrails/testing/cli';
import { createHttpHarness } from '@ontrails/testing/http';
import { createMcpHarness } from '@ontrails/testing/mcp';

import { app } from '../src/app.js';

test('the CLI derives a flag from minElevationM', async () => {
  const cli = createCliHarness({ graph: app });
  const result = await cli.run('peak list --min-elevation-m 4400');

  expect(result.exitCode).toBe(0);
  expect(result.json).toEqual({
    peaks: [{ elevationM: 4421, name: 'Mount Whitney' }],
  });
});

test('an unknown peak is reported by name on the CLI', async () => {
  const cli = createCliHarness({ graph: app });
  const result = await cli.run('peak show olympus');

  expect(result.error?.code).toBe('NotFoundError');
  expect(result.stderr).toContain('No peak named "olympus"');
});

test('an unknown peak is an error result over MCP', async () => {
  const mcp = createMcpHarness({ graph: app });
  const result = await mcp.callTool('my_app_peak_show', { id: 'olympus' });

  expect(result.isError).toBe(true);
  await mcp.close();
});

test('an unknown peak is 404 over HTTP', async () => {
  const http = createHttpHarness({ graph: app });
  const result = await http.get('/peak/show', { id: 'olympus' });

  expect(result.status).toBe(404);
});
```

Each harness is a separate import, because it needs the package of the surface it drives. The [`@ontrails/testing` README](../../packages/testing/README.md#surface-harnesses) lists them all, including the RPC harness and one that compares surfaces with each other.

A few things to know about them:

- On a failure, `result.exitCode` is the code the real CLI returns for that error, such as `2` for `NotFoundError`. The [CLI page](../surfaces/cli.md) lists the codes.
- Give the CLI harness the same `presets` as `bin/cli.ts` when a test uses the flags they add. For example, `--output json` is an unknown flag without `outputModePreset()`.
- The MCP harness goes through the public `tools/list` and `tools/call` handlers over an in-memory transport. It does not check that your server conforms to the protocol.
- To test a [dry run](resources.md#dry-run) over HTTP, add `dryRun=true` to the path, as in `http.post('/peak/add?dryRun=true', input)`.

## Test a trail that composes others

A trail that calls other trails is tested by its examples like any other: the composed trails run for real. This section uses `peak.compare`, which calls `peak.show` twice. You build it in [Composing trails](composing-trails.md), so come back here after that guide, or skip to [Test several trails in a row](#test-several-trails-in-a-row).

Use `testComposes` to check which trails ran, or what happens when one of them fails. Create `__tests__/compare.test.ts`:

```typescript
import { NotFoundError } from '@ontrails/core';
import { testComposes } from '@ontrails/testing';

import { compare } from '../src/trails/compare.js';
import { show } from '../src/trails/peak.js';

testComposes(
  compare,
  [
    {
      description: 'looks both peaks up, in the order they were given',
      expectComposed: ['peak.show', 'peak.show'],
      expectOk: true,
      input: { first: 'rainier', second: 'whitney' },
    },
    {
      description: 'stops at the first peak it cannot find',
      expectComposedCount: { 'peak.show': 1 },
      expectErr: NotFoundError,
      injectFromExample: { 'peak.show': 'Unknown peak' },
      input: { first: 'rainier', second: 'whitney' },
    },
  ],
  { trails: new Map([[show.id, show]]) }
);
```

`injectFromExample` makes a composed trail fail with the error from one of its own examples, found by part of the example's name or description. The input does not have to cause the failure.

List every composed trail in `trails`. A call to a trail that is missing from the map returns an empty `Result.ok()`, which can look like a bug in the trail you are testing.

### `createComposeContext(options)`

To test the composing trail alone, replace the composed results. `createComposeContext` returns a stand-in for `ctx.compose()`:

```typescript
import { Result } from '@ontrails/core';
import { createComposeContext, testTrail } from '@ontrails/testing';

import { compare } from '../src/trails/compare.js';

testTrail(
  compare,
  [
    {
      description: 'gives a difference of zero for two peaks of one height',
      expectValue: { differenceM: 0, higher: 'Twin', lower: 'Twin' },
      input: { first: 'east', second: 'west' },
    },
  ],
  {
    compose: createComposeContext({
      responses: {
        'peak.show': Result.ok({ elevationM: 3000, name: 'Twin' }),
      },
    }),
  }
);
```

Here a trail you did not list returns an error that names it, so a missing response fails loudly.

## Test several trails in a row

`scenario` runs a list of steps against the topo, with one shared set of mock resources. A step can use the output of an earlier one:

```typescript
import { ref, scenario } from '@ontrails/testing';

import { app } from '../src/app.js';
import { hello } from '../src/trails/hello.js';
import { show } from '../src/trails/peak.js';

scenario('Greet a peak', app, [
  { as: 'peak', compose: show, input: { id: 'rainier' } },
  {
    compose: hello,
    expected: { message: 'Hello, Mount Rainier!' },
    input: { name: ref('peak.name') },
  },
]);
```

Every step goes through the full pipeline, and a failure names the step. Steps accept `expected` and `expectedMatch`, with the same meaning as on an example. The [Stores guide](stores.md) uses a scenario to create a record, find it again and list it.

A step that needs scopes gets a fixture permit with exactly those scopes, as an example does. To run the steps as one caller, pass a permit after the steps. A `permit` on a step replaces it for that step:

```typescript
import { createTestPermit } from '@ontrails/permits/testing';
import { scenario } from '@ontrails/testing';

import { app } from '../src/app.js';
import { add, show } from '../src/trails/peak.js';

const muir = createTestPermit({ id: 'muir', scopes: ['peak:write'] });

scenario(
  'Add a peak and look it up',
  app,
  [
    {
      compose: add,
      input: { elevationM: 4322, id: 'shasta', name: 'Mount Shasta' },
    },
    {
      compose: show,
      expectedMatch: { name: 'Mount Shasta' },
      input: { id: 'shasta' },
    },
  ],
  { permit: muir }
);
```

A composed trail runs with the step's permit, so a scope that the composing trail does not declare is refused here too. Every step must succeed. To check a refusal, call `run()`, as [Test both paths](permits.md#test-both-paths) does.

## Know what the generated test covers

`__tests__/examples.test.ts` calls `testAllEstablished(app)`. That is `testAll` plus one check each that the CLI, MCP and HTTP surfaces can be built from the topo. `testAll` is four helpers you can also call alone:

- `validateTopo` from `@ontrails/core` checks the structure: that every composed trail, resource and signal exists, and that examples match their schemas.
- `testExamples(graph)` runs the examples. For a trail with `composes`, it also checks that the examples between them call every declared trail.
- `testContracts(graph)` runs the success examples again and checks each value against the `output` schema. TypeScript cannot see data that arrives untyped, and this can.
- `testDetours(graph)` checks the error recovery you declared, as described next.

### `testDetours(graph)`

A [detour](../lexicon.md) recovers from one class of error. `testDetours` checks that each one names a real error class and has a `recover` function, and that no detour is hidden behind an earlier one for a broader class. It does not run anything.

## Supply permits, mocks and a logger

The helpers fill in what a trail needs so that examples run without setup.

**Permits.** A trail that requires scopes gets a fixture [permit](../lexicon.md#permit) with exactly those scopes. Pass your own in `ctx.permit`, or set `strictPermits: true` to turn the fixture off and test a refusal. [Test both paths](permits.md#test-both-paths) shows a refusal test and the helpers that build a permit.

**Resources.** Every resource in the topo that has a `mock` is replaced by it. See [Test without the real thing](resources.md#test-without-the-real-thing) for overrides, and [Check that the mock tells the truth](resources.md#check-that-the-mock-tells-the-truth) for a test that keeps a mock in step with the real resource.

**Config.** Set `TRAILS_ENV=test` to select a `test` profile. The [config README](../../packages/config/README.md) explains profiles.

**Context.** `createTestContext(overrides)` builds a context with a fixed request ID and a logger that keeps its entries. Use it when you call something that wants a context yourself.

**Logs.** `createTestLogger()` keeps every entry in `entries`. `logger.assertLogged('info', 'Peak added')` fails unless an entry matches, and `logger.clear()` starts again.

**Traces.** Tracing always runs, but records go nowhere until a sink is registered. To assert on them, add `@ontrails/observability` and register a memory sink:

```typescript
import { expect, test } from 'bun:test';

import { clearTraceSink, registerTraceSink, run } from '@ontrails/core';
import { createMemorySink } from '@ontrails/observability';

import { app } from '../src/app.js';

test('one run leaves one trace record', async () => {
  const sink = createMemorySink({ maxRecords: 100 });
  registerTraceSink(sink);
  try {
    await run(app, 'hello', { name: 'Trails' });
    expect(sink.records().map((record) => record.name)).toEqual(['hello']);
  } finally {
    clearTraceSink();
  }
});
```

The sink drops its oldest records beyond `maxRecords` and counts them in `droppedCount`. Clear it in `finally`, because it is shared by the whole test process.

## When a test fails

- **`Expected Result.ok(), received Result.err(): …`** A success example failed. The text after the colon is the error the trail returned, and the line under the diff names the trail and the example.
- **`Topo validation failed with 1 issue(s):`** The topo refers to something it does not contain, most often a resource, signal or composed trail you did not register in `src/app.ts`. The lines after it name each one and the trail that refers to it.
- **`PermitError: No permit provided`** You turned the fixture permit off, or called a helper that does not supply one. Pass `ctx.permit`.
- **`composing coverage`** A trail declares a composed trail that none of its examples reach. Add an example that does, or remove the declaration.

For anything else, see [Troubleshooting](troubleshooting.md).

## Where to go next

- [Resources](resources.md) moves the peaks out of the source file and into storage, with a mock that keeps these tests fast.
- [Results and errors](../concepts/results-and-errors.md) lists the error classes an example can name.
- [Warden](warden.md) checks rules that running a trail cannot.

Where this comes from: `packages/testing/src/` (`all.ts`, `examples.ts`, `trail.ts`, `composes.ts`, `scenario.ts` and the `harness-*.ts` files) and the tests beside them.
