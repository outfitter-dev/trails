# @ontrails/testing

Contract-driven testing for Trails. Add examples to your trails, then `testAll(graph)` runs them as assertions, validates output schemas, checks composition graphs, and verifies structural integrity. One line of test code, full contract coverage.

## Usage

```typescript
import { testAll } from '@ontrails/testing';
import { graph } from '../app';

testAll(graph);
```

That single call covers example execution, contract validation, detour checks, and topo validation. For most apps, this is all you need.

If you want finer control:

```typescript
import { testExamples, testContracts, testDetours } from '@ontrails/testing';

testExamples(graph); // Run every trail's examples as tests
testContracts(graph); // Validate outputs against declared schemas
testDetours(graph); // Validate detour constructor, recover, and ordering semantics
```

## API

| Export | What it does |
| --- | --- |
| `testAll(topo, ctx?)` | Single-line contract suite: validation + examples + contracts + detours |
| `testExamples(topo, ctx?)` | Run trail examples as `describe`/`test` blocks |
| `testTrail(trail, scenarios, ctx?)` | Custom scenarios for edge cases and error paths; calls the implementation directly |
| `testComposes(trail, scenarios, options?)` | Scenarios for trails with `composes`; runs the composed trails you pass and records which ones ran |
| `scenario(name, topo, steps, { permit }?)` / `ref(path)` | Multi-step journeys where later steps read earlier outputs; supplies a permit to each step that needs one |
| `testContracts(topo, ctx?)` | Validate the output of every example without an `error` against declared schemas |
| `testDetours(topo)` | Validate detour constructor, recover, and shadowing semantics |
| `createComposeContext(options?)` | Mock `ComposeFn` for testing composite trails; returns preconfigured `Result` values keyed by trail ID |
| `createTestContext(overrides?)` | `TrailContext` with sensible test defaults |
| `createTestLogger(options?)` | Logger that captures entries in memory for assertions |
| `assertDryRunIsolated(...)` / `assertResourcesDrained(...)` | Resource checks for dry-run isolation and cleanup |
| `expectOk(result)` / `expectErr(result)` | Unwrap a `Result` or fail the test |

See the [API Reference](../../docs/reference/api-reference.md) for the full list.

## testTrail

For edge cases that do not belong in agent-facing examples:

```typescript
import { testTrail } from '@ontrails/testing';
import { ValidationError, NotFoundError } from '@ontrails/core';

testTrail(showTrail, [
  { description: 'empty name', input: { name: '' }, expectOk: true },
  { description: 'missing name', input: {}, expectErr: ValidationError },
  {
    description: 'not found',
    input: { name: 'missing' },
    expectErr: NotFoundError,
  },
]);
```

## Testing composition (trails with composes)

`testComposes` runs the composed trails for real and asserts which ones ran. `createComposeContext` stubs their results so you can test the composing trail alone. See [Test a trail that composes others](../../docs/guides/testing.md#test-a-trail-that-composes-others) for both.

## Surface Harnesses

Surface harnesses live on explicit subpaths so renders that only import contract helpers from `@ontrails/testing` do not need CLI, MCP, or HTTP peers. Install the peer package for the subpath you use:

- `@ontrails/testing/cli` requires `@ontrails/cli`
- `@ontrails/testing/mcp` requires `@ontrails/mcp`
- `@ontrails/testing/http` requires `@ontrails/http`
- `@ontrails/testing/rpc` requires `@ontrails/rpc`
- `@ontrails/testing/established` requires the CLI, MCP, and HTTP peers
- `@ontrails/testing/surface-parity` requires the CLI, MCP, HTTP, and RPC peers

The RPC harness drives the JSON-RPC kernel in process, with every outbound frame and pushed notification passing through the same JSON wire boundary a WebSocket client sees (a `Date` arrives as its ISO string):

```typescript
import { createRpcHarness } from '@ontrails/testing/rpc';

const rpc = createRpcHarness({
  graph,
  permit: { actors: [], id: 'u1', scopes: ['record:write'] },
});
const reply = await rpc.call('record.update', { id: 'r1' });
expect(reply.result).toEqual({ ok: true });
expect(rpc.pushed).toEqual([]); // trails.progress frames land here
```

```typescript
import { outputModePreset } from '@ontrails/cli';
import { createCliHarness } from '@ontrails/testing/cli';
import { createHttpHarness } from '@ontrails/testing/http';
import { createMcpHarness } from '@ontrails/testing/mcp';

// CLI
const cli = createCliHarness({ graph, presets: [outputModePreset()] });
const result = await cli.run('entity show --name Alpha --output json');
expect(result.exitCode).toBe(0);

// MCP
const mcp = createMcpHarness({ graph });
const tool = await mcp.callTool('myapp_entity_show', { name: 'Alpha' });
expect(tool.isError).toBe(false);
await mcp.close();

// HTTP
const http = createHttpHarness({ graph });
const response = await http.get('/entity/show', { name: 'Alpha' });
expect(response.status).toBe(200);
```

Use `testAllEstablished()` from `@ontrails/testing/established` when an established app should run the root contract suite and validate CLI, MCP, and HTTP renderings in one call.

## Surface Parity

`testSurfaceParity()` is a focused gate for established apps that want to prove their examples behave the same through every shipped surface.

```typescript
import { testSurfaceParity } from '@ontrails/testing/surface-parity';
import { graph } from '../app';

const createDeterministicTestDb = () => ({});

testSurfaceParity(graph, {
  createResources: () => ({
    'db.main': createDeterministicTestDb(),
  }),
  exclusions: [
    {
      example: 'Creates generated data',
      reason:
        'output includes generated IDs that intentionally differ per surface run',
      trailId: 'entity.add',
    },
  ],
  // Each surface invocation receives a fresh disposable database.
  generateNonReadSchemaProbes: true,
  surfaces: ['cli', 'mcp', 'http', 'rpc'],
});
```

The CLI harness accepts the same `presets` as the real CLI and rejects flags that are absent from its derived command. Configure `outputModePreset()` on both when using `--output` or `--json`; otherwise omit those flags. Object results remain available through `result.json` with default output.

The parity helper explicitly installs `outputModePreset()` on its internal CLI harness to compare JSON payloads, including scalar strings. This configuration does not add flags to your application's CLI. It omits structured input flags when an example has empty input.

For per-trail selection, pass a factory such as `testSurfaceParity(graph, (trail) => ({ surfaces: surfacesFor(trail.id) }))`. An HTTP GET query cannot carry a nested object. [Switchback](../../examples/switchback/src/__tests__/surface-parity.test.ts) checks that rejection over HTTP and compares those operations on the surfaces that can carry their input.

The helper discovers each configured CLI command, MCP tool, HTTP route, and RPC method from the public harness before dispatching the advertised address. Authored examples remain the behavioral parity suite. Separately, each allowed read surface gets a deterministic, bounded request generated from its advertised schema and submitted through its public entrypoint; a request accepted by advertising but rejected by runtime validation fails clearly. CLI probes use advertised positional arguments and ordinary flags, including kebab-cased names and arrays, with `--input-json` reserved for complex values that flags cannot represent. Independent write and destroy probes are visibly skipped by default because replaying an authored example is not an independent schema probe and generating a replacement can mutate real state. Set `generateNonReadSchemaProbes: true` only when every configured surface receives disposable fixtures; direct non-read probe calls refuse to run without that opt-in. Trails restricted with `allowedSurfaces` receive separate public discovery and denial tests for every disallowed surface. With `strictPermits: true`, protected trails retain their authored success checks with fixture permits and gain a separate public-surface denial check using the first schema-valid example without a permit. If all examples fail input validation, the denial check asks for a valid fixture. Use `createResources` when examples need deterministic fixtures for each surface invocation, and use exclusions for intentional semantic differences that should not be silently skipped.

Resource definitions can also prove their framework lifecycle closes cleanly. `assertResourcesDrained()` creates the declared graph through `createResources()`, releases its execution scope, and calls `drainResources()` under a bounded timeout. Failed or hanging teardown hooks reject the assertion instead of leaking an orphaned teardown. Without `leakProbe`, a passing assertion confirms only that the framework cache released and drained cleanly; it does not claim process-handle cleanliness. Applications that create timers, sockets, or other handles outside the resource cache should supply an application-owned `leakProbe`; any returned handle descriptions fail the assertion, and a passing probe confirms only the handles included in that census:

```typescript
import { Result, resource } from '@ontrails/core';
import { assertResourcesDrained } from '@ontrails/testing';

let heartbeat: ReturnType<typeof setInterval> | undefined;
const databaseResource = resource('db.main', {
  create: () => {
    heartbeat = setInterval(() => {}, 1000);
    return Result.ok({ connected: true });
  },
  dispose: () => {
    clearInterval(heartbeat);
    heartbeat = undefined;
  },
});

await assertResourcesDrained([databaseResource], {
  leakProbe: () => (heartbeat === undefined ? [] : ['heartbeat interval']),
  timeoutMs: 1000,
});
```

A resource with a `dryRun` promises that writes to the dry-run instance never reach the live one. `assertDryRunIsolated()` checks that promise. It makes a change through the dry-run instance, then confirms that the dry run can see the change, that the live instance cannot, and that disposing the dry run still leaves the live instance alone:

```typescript
import { Result, resource } from '@ontrails/core';
import { assertDryRunIsolated } from '@ontrails/testing';

const notesResource = resource('notes', {
  create: () => Result.ok(new Set<string>()),
  dryRun: (live) => Result.ok({ instance: new Set(live) }),
  mock: () => new Set(['existing']),
});

await assertDryRunIsolated(notesResource, {
  snapshot: (notes) => [...notes],
  write: (notes) => notes.add('hello'),
});
```

`snapshot` returns the state to compare, as plain data. The live instance comes from the resource's `mock()`. Pass `live` to check against another instance, such as a store on a temporary directory. The helper can only see what `write` and `snapshot` touch, so call it once for each kind of write the resource offers.

A mock is only useful while it behaves like the resource it stands in for. `createResourceContractCases()` turns a list of method calls and expected outcomes into cases that run unchanged against both:

```typescript
import { test } from 'bun:test';

import { Result, resource } from '@ontrails/core';
import { createResourceContractCases } from '@ontrails/testing';

const createTags = () => {
  const tags = new Set<string>();
  return {
    add: (tag: string) => void tags.add(tag),
    list: () => [...tags],
  };
};

const tagsResource = resource('tags', {
  create: () => Result.ok(createTags()),
  mock: createTags,
});

const cases = createResourceContractCases(tagsResource, [
  { expected: [], method: 'list', name: 'starts empty' },
  {
    before: [
      { args: ['alpine'], method: 'add' },
      { args: ['alpine'], method: 'add' },
    ],
    expected: ['alpine'],
    method: 'list',
    name: 'keeps one copy of a tag',
  },
]);

for (const { check, name } of cases) {
  test(name, check);
}
```

Each case gets a new `mock()`. To run the same list against the real resource, pass `createSubject`, which returns `{ instance, dispose? }`. The real `create` never runs otherwise. The [Resources guide](../../docs/guides/resources.md#check-that-the-mock-tells-the-truth) shows both side by side and lists what a case can check.

## Installation

These installation examples target Trails `0.9.0` on the normal npm release line.

```bash
bun add --exact -d @ontrails/testing@0.9.0
```
