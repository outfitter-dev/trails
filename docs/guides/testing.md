# Testing

Trails takes a contract-driven approach to testing. Write examples for agent fluency -- get test cases for free.

## The Core Idea

When you add `examples` to a trail, you are writing both agent documentation and a test suite. `testExamples(graph)` runs every example as an assertion. No separate test files for the happy path.

```typescript
const search = trail('search', {
  input: z.object({ query: z.string(), limit: z.number().default(10) }),
  output: z.array(ResultSchema),
  intent: 'read',
  examples: [
    {
      name: 'Basic search',
      input: { query: 'auth' },
      expected: [{ id: '1', content: 'JWT auth' }],
    },
    {
      name: 'Empty result',
      input: { query: 'nonexistent' },
      expected: [],
    },
  ],
  implementation: searchImplementation,
});
```

Those examples serve five consumers at once:

| Consumer               | What it does                            |
| ---------------------- | --------------------------------------- |
| `testExamples(graph)` | Runs every example as a test            |
| Agents (via MCP)       | Learns input/result shapes by example   |
| Agents (via survey)    | Sees what the trail does with real data |
| `trails guide`         | Lists each trail with its examples      |
| `testContracts(graph)` | Checks outputs against output schemas   |

Warden's `example-valid` rule validates entity examples, not trail examples. Run `testExamples(graph)` or `testAll(graph)` to validate and execute trail examples.

## TDD Workflow

Red -> Green -> Refactor, with examples as the starting point:

1. **Define the trail** with input schema, output schema, and examples
2. **Run tests** -- examples fail because the implementation does not satisfy them yet (red)
3. **Implement the trail** until examples pass (green)
4. **Refactor** while tests stay green
5. **Add edge-case tests** with `testTrail()` for scenarios that should not appear in agent-facing examples

## `testAll(graph)`

One line runs the full contract suite -- structural validation, example execution, contract checks, and detour verification:

```typescript
import { testAll } from '@ontrails/testing';
import { graph } from '../app';

testAll(graph);
```

When trails declare resources, the testing helpers respect them in three ways:

- Resources with a `mock` factory auto-resolve during `testAll`, `testExamples`, and `testContracts`.
- Resources marked `unmockable: { reason }` are intentionally skipped during auto-mock resolution; provide an explicit override for examples or contracts that need them.
- Explicit `resources` overrides let you inject a specific test double when you need one.

```typescript
import { resource, Result } from '@ontrails/core';
import { testAll } from '@ontrails/testing';
import { graph } from '../app';

const db = resource('db.main', {
  create: () => Result.ok(connectToDatabase()),
  mock: () => createInMemoryDb(),
});

// `db` must be part of `graph`'s topo for auto-resolution to work.
testAll(graph); // auto-resolves db.main from db.mock()

testAll(graph, () => ({
  resources: { 'db.main': createInMemoryDb() },
}));
```

Pass a factory when your explicit overrides contain mutable state, so each test gets a fresh instance.

Generates a `contract` describe block containing:

- **Topo validation** via `validateTopo` (composed trails exist, no recursive composition, signal origins, example schema validation, output schema presence)
- **Example execution** via `testExamples`
- **Contract checks** via `testContracts`
- **Detour contract validation** via `testDetours`

When a case expects success but receives a `Result.err()`, the test report names the trail and example and shows the redacted error name and message. For a missing resource, check the topo registration and test overrides. For `PermitError: No permit provided`, supply a test permit in the context.

For most apps, `testAll` is the only test call you need. Reach for the individual helpers below when you need finer control.

## `testExamples(graph)`

One line tests the entire app:

```typescript
import { testExamples } from '@ontrails/testing';
import { graph } from '../app';

testExamples(graph);
```

For each trail with examples, generates a `describe` block with individual `test` calls:

```text
describe("entity.show") {
  test("example: Show entity by name") { ... }
  test("example: Entity not found returns NotFoundError") { ... }
}
describe("search") {
  test("example: Basic search") { ... }
}
```

Trails with no examples produce no tests -- they simply do not participate in example-driven testing.

The implementation is always awaited at runtime, so `testExamples()` behaves the same for sync-authored and async-authored trails.

## Progressive Assertion

What `testExamples` checks depends on what the example declares:

### Full Match

Example has an `expected` field:

```typescript
examples: [
  {
    name: 'Found',
    input: { name: 'Alpha' },
    expected: { name: 'Alpha', type: 'concept' },
  },
];
```

Asserts `result.isOk()` and `result.value` deep-equals `expected`.

### Partial Match

Example has `expectedMatch` — asserts the output contains the declared fields with matching values, ignoring extra keys. Ideal for composite trails where some output fields are generated or unpredictable:

```typescript
examples: [
  {
    name: 'Fork preserves content',
    input: { id: 'g1' },
    expectedMatch: {
      content: '# Hello',
      forkedFrom: 'g1',
    },
    // id, createdAt, etc. are NOT asserted — they're generated
  },
];
```

Asserts `result.isOk()` and that `result.value` is a superset of `expectedMatch`. Scalars match strictly, objects match recursively (extra keys ignored), arrays match as order-independent subsets.

### Schema-Only Match

Example has no `expected`, no `expectedMatch`, and no `error`:

```typescript
examples: [{ name: 'Returns something valid', input: { name: 'Alpha' } }];
```

Asserts `result.isOk()` and, if the trail has an `output` schema, validates `result.value` against it.

### Error Match

Example has `error`:

```typescript
examples: [
  {
    name: 'Not found',
    input: { name: 'missing' },
    error: 'NotFoundError',
  },
];
```

Asserts `result.isErr()` and `result.error instanceof NotFoundError`.

## `testTrail(trail, scenarios)`

For edge cases, boundary values, and regression tests that do not belong in agent-facing examples:

```typescript
import { testTrail } from '@ontrails/testing';

testTrail(showTrail, [
  { description: 'empty name returns ok', input: { name: '' }, expectOk: true },
  {
    description: 'missing name fails validation',
    input: {},
    expectErr: ValidationError,
  },
  {
    description: 'exact match',
    input: { name: 'Alpha' },
    expectValue: { name: 'Alpha', type: 'concept' },
  },
  {
    description: 'error message check',
    input: { name: 'missing' },
    expectErr: NotFoundError,
    expectErrMessage: 'not found',
  },
]);
```

`testTrail` calls the implementation directly and does not provide `ctx.compose()`. For trails with `composes`, use `testComposes` instead. It runs the composed trails you pass in `trails`, so a scenario can check which trails ran and that their failures propagate:

```typescript
import { testComposes } from '@ontrails/testing';

testComposes(
  onboardTrail,
  [
    {
      description: 'successful onboard',
      input: { name: 'Delta', type: 'tool' },
      expectOk: true,
      expectComposed: ['entity.add', 'search'],
    },
    {
      description: 'fails when add fails',
      input: { name: 'Alpha', type: 'tool' },
      expectErr: AlreadyExistsError,
    },
  ],
  {
    trails: new Map([
      ['entity.add', addTrail],
      ['search', searchTrail],
    ]),
  }
);
```

List every composed trail in `trails`. Without a `compose` function in `ctx`, a call to a trail missing from the map returns an empty `Result.ok()`. To stub composed results instead, pass [`createComposeContext()`](#createcomposecontextoptions) to `testTrail`.

## `testContracts(graph)`

Catches output-schema drift. Runs every example that does not declare an `error` through the trail, then validates the `Result.ok` value against the trail's `output` schema. Reports detailed Zod errors on mismatch.

```typescript
import { testContracts } from '@ontrails/testing';

testContracts(graph);
// Fails if any trail returns data that doesn't match its declared output schema
```

TypeScript checks types at compile time, but a trail could return `{ name: "foo" }` when the output schema says `{ title: string }`. `testContracts` catches this at runtime.

## `testDetours(graph)`

Structural validation. Verifies every detour declares a real `on` error constructor, a callable `recover`, and no later detour is shadowed by an earlier broader `on:` type. No implementation execution needed.

```typescript
import { testDetours } from '@ontrails/testing';

testDetours(graph);
// Fails: entity.save detour[1] on ConflictError is shadowed by earlier detour[0] on TrailsError
```

## `scenario(name, graph, steps)`

Multi-step journey testing for flows that span multiple trail invocations. Scenarios live in test files alongside `testAll` — they test how trails compose, not what individual trails do.

```typescript
import { ref, scenario } from '@ontrails/testing';

scenario('Fork flow', graph, [
  {
    compose: createGist,
    input: { description: 'Original', content: '# Hello' },
    as: 'original',
  },
  {
    compose: forkGist,
    input: { id: ref('original.id') },
    as: 'forked',
    expectedMatch: {
      content: '# Hello',
      forkedFrom: ref('original.id'),
    },
  },
]);
```

Each step executes through the normal pipeline (validation, layers, resources, tracing). `ref()` resolves compose-step references from prior step outputs. If a step fails, the scenario reports which step and why.

`expectedMatch` on steps uses the same subset matching as trail examples. `expected` is also supported for exact matching.

## Test Context and Mocks

### `createTestContext(overrides?)`

Creates a `TrailContext` with sensible test defaults:

```typescript
import { createTestContext } from '@ontrails/testing';

const ctx = createTestContext({
  requestId: 'test-001',
  env: { TRAILS_ENV: 'test' },
});
```

Defaults: deterministic request ID, test logger (captures entries), a non-aborted `abortSignal`.

If you need a resource override at the context level, pass it through `resources` to `testAll()` / `testExamples()` / `testContracts()`, or attach it to `extensions` under the resource ID when calling a single trail helper like `testTrail()`. `testTrail()` accepts a raw context object, so resource injection there bypasses the normal pipeline resolution step and goes directly through `extensions`.

### `createComposeContext(options?)`

Creates a mock `ComposeFn` for testing composite trails that call `ctx.compose()`. Pre-configure responses per trail ID:

```typescript
import { createComposeContext, testTrail } from '@ontrails/testing';
import { Result } from '@ontrails/core';

const compose = createComposeContext({
  responses: {
    'user.get': Result.ok({ name: 'Alice' }),
    'user.validate': Result.ok({ valid: true }),
  },
});

testTrail(
  onboardTrail,
  [
    {
      description: 'uses mocked composes',
      input: { name: 'Delta' },
      expectOk: true,
    },
  ],
  { compose }
);
```

Calls to unregistered trail IDs return an error Result. If you need real execution instead of mocked responses, use `run()` from `@ontrails/core`.

### `createTestLogger()`

A logger that captures entries in memory:

```typescript
import { createTestLogger } from '@ontrails/testing';

const logger = createTestLogger();
// ...run some code that logs...

logger.assertLogged('info', 'Entity created'); // passes if any entry matches
logger.entries; // all captured records
logger.clear(); // reset
```

## Surface Harnesses

Surface harnesses are opt-in subpaths. Root `@ontrails/testing` stays focused on contract helpers; import surface-specific helpers from the subpath matching the peer package you use.

### CLI Harness

Execute CLI commands in-process and capture stdout/stderr:

```typescript
import { outputModePreset } from '@ontrails/cli';
import { createCliHarness } from '@ontrails/testing/cli';

const harness = createCliHarness({ graph, presets: [outputModePreset()] });
const result = await harness.run('entity show --name Alpha --output json');

expect(result.exitCode).toBe(0);
expect(result.json).toMatchObject({ name: 'Alpha' });
```

Pass the same `presets` as your real CLI. Unknown flags, including `--output` and `--json` without `outputModePreset()`, fail before the trail runs. For an object result, `result.json` also parses the default output, so a CLI without output flags can use `harness.run('entity show --name Alpha')`. Existing harness tests that used unregistered output flags must either omit those flags or configure the same output preset on the harness and CLI.

`result.exitCode` is the code the real CLI returns for that error, such as `2` for `NotFoundError`.

### MCP Harness

Discover and invoke MCP tools through an in-memory protocol transport:

```typescript
import { createMcpHarness } from '@ontrails/testing/mcp';

const harness = createMcpHarness({ graph });
const result = await harness.callTool('myapp_entity_show', { name: 'Alpha' });

expect(result.isError).toBe(false);
await harness.close();
```

The MCP harness negotiates the repository's modern protocol baseline and exercises `tools/list` and `tools/call` through the public server handlers. It is an integration harness, not an external MCP protocol-conformance runner.

### HTTP Harness

Execute derived HTTP routes in-process without Hono or a listening server:

```typescript
import { createHttpHarness } from '@ontrails/testing/http';

const harness = createHttpHarness({ graph });
const result = await harness.get('/entity/show', { name: 'Alpha' });

expect(result.status).toBe(200);
expect(result.data).toMatchObject({ name: 'Alpha' });
```

To ask for a [dry run](resources.md#dry-run), add `dryRun=true` to the path or pass it in `query`: `harness.post('/entity/add?dryRun=true', { name: 'Delta' })`. A trail that does not support one answers with a validation error, as it does over HTTP.

### RPC and Cross-Surface Harnesses

`@ontrails/testing/rpc` drives the JSON-RPC surface in process, `@ontrails/testing/established` runs the contract suite plus the CLI, MCP, and HTTP builders, and `@ontrails/testing/surface-parity` runs the same example on several surfaces and compares the results. See the [`@ontrails/testing` README](../../packages/testing/README.md#surface-harnesses) for examples and the peer packages each one needs.

## Testing with Infrastructure Resources

The config, permits, and tracing packages each provide test-friendly primitives that work with `testAll(graph)` and `testExamples(graph)` without external dependencies.

**Config test profile.** Use `defineConfig()` with a `test` profile that uses safe defaults (port 0, debug enabled, in-memory stores). When the `TRAILS_ENV` environment variable is set to `test`, the test profile is selected automatically during resolution. Resources with `config` schemas receive the test profile values through their resource-create input.

`testExamples()`, `testContracts()`, and `testAll()` supply a fixture permit with the trail’s declared scopes when no explicit permit is supplied. Pass `strictPermits: true` to disable fixture permit creation and exercise authorization with the context you provide.

**Synthetic permit creation.** `createTestPermit()` creates a `Permit` with exactly the scopes you specify -- no admin privileges, no wildcards. `createPermitForTrail()` reads a trail's `permit` declaration and creates a permit with exactly the declared scopes, so tests exercise the real authorization path without a running auth provider:

```typescript
import {
  createTestPermit,
  createPermitForTrail,
} from '@ontrails/permits/testing';

const permit = createTestPermit({ scopes: ['entity:read'] });
const trailPermit = createPermitForTrail(showTrail);
```

**Tracing memory sink.** Tracing is intrinsic to `executeTrail`, but records are only emitted when a real sink is installed. Register `createMemorySink()` to capture records in memory for assertion, then use `clearTraceSink()` to restore the `NOOP_SINK` baseline:

```typescript
import { createMemorySink } from '@ontrails/observability';
import { registerTraceSink, clearTraceSink } from '@ontrails/core';

const sink = createMemorySink({ maxRecords: 100 });
registerTraceSink(sink);
try {
  // ...run trails...
  expect(sink.records()).toHaveLength(1);
} finally {
  clearTraceSink();
}
```

The memory sink is bounded by default and drops the oldest records when it passes `maxRecords`; `sink.droppedCount` reports discarded records.

## Recommended Test Structure

```text
src/
  trails/
    entity.ts          # Trail definitions with examples
    search.ts
  __tests__/
    contract.test.ts   # testAll(graph) -- full contract suite
    entity.test.ts     # testTrail(show, [...]) -- edge cases
    cli.test.ts        # CLI harness integration tests
    mcp.test.ts        # MCP harness integration tests
```

The examples on trails cover the happy path. Test files cover edge cases, error paths, and integration scenarios.

## README Snippet Check

`bun run docs:snippets` extracts TypeScript fences from package, adapter, and app READMEs and typechecks them with source path and line diagnostics. The checker also verifies that every `@ontrails/*` runtime import used in a snippet is still exported by the package's public export map.

When adding or renaming a package/app/adapter README, update `README_SNIPPET_CONFIGS` in `scripts/check-readme-snippets.ts`. READMEs with no TypeScript fences should be listed with `allowNoSnippets: true`; READMEs that import local example files should use explicit `localFiles` stubs instead of relying on repo-local paths that do not exist for downstream readers.
