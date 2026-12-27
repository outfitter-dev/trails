<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/testing` exports

Contract tests for Trails apps: `testAll()`, examples as assertions, and a harness for each surface.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/testing) for full types.

## `@ontrails/testing`

### `@ontrails/testing` functions

| Name | Call | Description |
| --- | --- | --- |
| [`assertDryRunIsolated`](../../../packages/testing/src/resource-dry-run.ts) | `assertDryRunIsolated(resource, options): Promise<void>` | Check that a resource's `dryRun` keeps writes away from the live instance. |
| [`assertErrorMatch`](../../../packages/testing/src/assertions.ts) | `assertErrorMatch(result, expectedError, expectedMessage?): void` | Assert that the result is an error of the specified type, with optional message substring matching. |
| [`assertFullMatch`](../../../packages/testing/src/assertions.ts) | `assertFullMatch(result, expected): void` | Assert that the result is ok and its value deep-equals the expected output. |
| [`assertPartialMatch`](../../../packages/testing/src/assertions.ts) | `assertPartialMatch(result, expectedMatch): void` | Assert that the result is ok and its value is a superset of the expected partial output. |
| [`assertResourcesDrained`](../../../packages/testing/src/resource-lifecycle.ts) | `assertResourcesDrained(resources, options?): Promise<ResourceDrainReport>` | Prove that a resource graph can be created, released, and drained from the framework cache. |
| [`assertSchemaMatch`](../../../packages/testing/src/assertions.ts) | `assertSchemaMatch(result, outputSchema): void` | Assert that the result is ok and, if an output schema is provided, the value parses against it. |
| [`createComposeContext`](../../../packages/testing/src/context.ts) | `createComposeContext(options?): ComposeFn` | Create a mock `ComposeFn` for testing composite trails. |
| [`createResourceContractCases`](../../../packages/testing/src/resource-contract.ts) | `createResourceContractCases(resource, examples, options?): readonly ResourceContractCase[]` | Turn authored examples of a resource's behavior into cases that run unchanged against its mock and its real instance. |
| [`createTestContext`](../../../packages/testing/src/context.ts) | `createTestContext(overrides?): TrailContext` | Create a TrailContext with deterministic, test-friendly defaults. |
| [`createTestLogger`](../../../packages/testing/src/logger.ts) | `createTestLogger(options?): TestLogger` | Create a test logger that captures all log records in an array. |
| [`defaultCreatePermit`](../../../packages/testing/src/context.ts) | `defaultCreatePermit(trail): MinimalPermit \| undefined` | Default permit creator — reads `trail.permit.scopes` and produces a minimal permit object. |
| [`errResultMatch`](../../../packages/testing/src/assertions.ts) | `errResultMatch(error?): ErrResultMatch` | Create a partial-match token for `Result.err(...)` values nested inside arrays or objects, such as mixed-success batch `ctx.compose()`. |
| [`executeScenarioSteps`](../../../packages/testing/src/scenario.ts) | `executeScenarioSteps(app, steps, options?): Promise<void>` | Execute scenario steps sequentially, resolving mock resources once upfront. |
| [`expectErr`](../../../packages/testing/src/assertions.ts) | `expectErr(result): E` | Assert that a Result is Err and return its error. |
| [`expectOk`](../../../packages/testing/src/assertions.ts) | `expectOk(result): T` | Assert that a Result is Ok and return its value. |
| [`okResultMatch`](../../../packages/testing/src/assertions.ts) | `okResultMatch(value?): OkResultMatch` | Create a partial-match token for `Result.ok(...)` values nested inside arrays or objects, such as the `Result[]` returned by batch `ctx.compose()`. |
| [`ref`](../../../packages/testing/src/scenario.ts) | `ref(path): RefToken` | Create a reference marker for compose-step data in scenario inputs. |
| [`scenario`](../../../packages/testing/src/scenario.ts) | `scenario(name, app, steps, options?): void` | Register a test that runs several trails in order and checks each step. |
| [`testAll`](../../../packages/testing/src/all.ts) | `testAll(topo, ctxOrFactory?): void` | Register the full contract test suite for a topo. |
| [`testComposes`](../../../packages/testing/src/composes.ts) | `testComposes(trailDef, scenarios, options?): void` | Generate a describe block for a trail with compositions with one test per scenario. |
| [`testContracts`](../../../packages/testing/src/contracts.ts) | `testContracts(app, ctxOrFactory?): void` | Verify that every successful trail result matches its declared output schema. |
| [`testDetours`](../../../packages/testing/src/detours.ts) | `testDetours(app): void` | Verify that every trail's detours match the live runtime contract: `on` must be an error constructor, `recover` must be callable, and later detours must not be shadowed by earlier broader `on` types. |
| [`testExamples`](../../../packages/testing/src/examples.ts) | `testExamples(app, ctxOrFactory?): void` | Generate describe/test blocks for every trail example in the app. |
| [`testTrail`](../../../packages/testing/src/trail.ts) | `testTrail(trailDef, scenarios, ctx?): void` | Generate a describe block for a trail with one test per scenario. |

### `@ontrails/testing` types

| Name | Description |
| --- | --- |
| [`AssertDryRunIsolatedOptions`](../../../packages/testing/src/resource-dry-run.ts) | How `assertDryRunIsolated` reads and changes the resource under test. |
| [`AssertResourcesDrainedOptions`](../../../packages/testing/src/resource-lifecycle.ts) | Config, context, leak check and time limit for `assertResourcesDrained`. |
| [`ComposeScenario`](../../../packages/testing/src/types.ts) | A test scenario for a trail's composing graph. |
| [`CreateComposeContextOptions`](../../../packages/testing/src/context.ts) | Mock results for `createComposeContext`, keyed by trail ID. |
| [`MinimalPermit`](../../../packages/testing/src/context.ts) | Minimal permit shape returned by the create function. |
| [`PermittedTrail`](../../../packages/testing/src/context.ts) | Trail shape consumed by the create function — avoids importing permits. |
| [`RefToken`](../../../packages/testing/src/types.ts) | Marker for compose-step references in scenario inputs. |
| [`ResourceContractCall`](../../../packages/testing/src/resource-contract.ts) | One method call on a resource instance: its name and its arguments. |
| [`ResourceContractCase`](../../../packages/testing/src/resource-contract.ts) | A case for the caller's test runner and timeout policy. |
| [`ResourceContractExample`](../../../packages/testing/src/resource-contract.ts) | One authored case: a method call and what must come of it, as data. |
| [`ResourceContractOptions`](../../../packages/testing/src/resource-contract.ts) | What `createResourceContractCases` runs its cases against. |
| [`ResourceContractSubject`](../../../packages/testing/src/resource-contract.ts) | An instance for one case, and how to clean up after it. |
| [`ScenarioOptions`](../../../packages/testing/src/types.ts) | Settings that apply to every step of a `scenario()`. |
| [`ScenarioStep`](../../../packages/testing/src/types.ts) | A single step in a scenario. |
| [`TestComposeOptions`](../../../packages/testing/src/composes.ts) | Options for testComposes that provide trail definitions for injection. |
| [`TestExecutionOptions`](../../../packages/testing/src/context.ts) | Context, resource and permit settings for tests that run trails. |
| [`TestLogger`](../../../packages/testing/src/types.ts) | A logger that captures entries for assertion in tests. |
| [`TestScenario`](../../../packages/testing/src/types.ts) | A custom test scenario for a single trail. |
| [`TestTrailContextOptions`](../../../packages/testing/src/types.ts) | Options for creating a test trail context. |

## `@ontrails/testing/cli`

### `@ontrails/testing/cli` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createCliHarness`](../../../packages/testing/src/harness-cli.ts) | `createCliHarness(options): CliHarness` | Create a CLI harness for integration testing. |

### `@ontrails/testing/cli` types

| Name | Description |
| --- | --- |
| [`CliHarness`](../../../packages/testing/src/harness-cli.ts) | A test harness for CLI commands. |
| [`CliHarnessOptions`](../../../packages/testing/src/harness-cli.ts) | Options for creating a CLI harness. |
| [`CliHarnessResult`](../../../packages/testing/src/harness-cli.ts) | The result of a CLI harness command execution. |

## `@ontrails/testing/established`

### `@ontrails/testing/established` functions

| Name | Call | Description |
| --- | --- | --- |
| [`testAllEstablished`](../../../packages/testing/src/all-established.ts) | `testAllEstablished(topo, optionsOrFactory?): void` | Register the contract tests plus CLI, MCP and HTTP rendering checks for a topo. |

### `@ontrails/testing/established` types

| Name | Description |
| --- | --- |
| [`TestAllEstablishedOptions`](../../../packages/testing/src/all-established.ts) | Context, permit, resource and surface settings for `testAllEstablished`. |
| [`TestAllInput`](../../../packages/testing/src/all.ts) | Test context, run options, or a function returning either, for `testAll`. |

## `@ontrails/testing/http`

### `@ontrails/testing/http` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createHttpHarness`](../../../packages/testing/src/harness-http.ts) | `createHttpHarness(harnessOptions): HttpHarness` | Create an HTTP harness for integration testing. |

### `@ontrails/testing/http` types

| Name | Description |
| --- | --- |
| [`HttpHarness`](../../../packages/testing/src/harness-http.ts) | A test harness for HTTP route renderings. |
| [`HttpHarnessErrorBody`](../../../packages/testing/src/harness-http.ts) | Response body of a failed HTTP harness request. |
| [`HttpHarnessOptions`](../../../packages/testing/src/harness-http.ts) | Options for creating an HTTP harness. |
| [`HttpHarnessRequest`](../../../packages/testing/src/harness-http.ts) | A request to run against a topo's routes without starting a server. |
| [`HttpHarnessRequestOptions`](../../../packages/testing/src/harness-http.ts) | Extra request settings for harness methods such as `get` and `post`. |
| [`HttpHarnessResult`](../../../packages/testing/src/harness-http.ts) | The result of an HTTP harness request. |
| [`HttpHarnessRoute`](../../../packages/testing/src/harness-http.ts) | A route the HTTP harness can call, with its trail and input schema. |
| [`HttpHarnessSuccessBody`](../../../packages/testing/src/harness-http.ts) | Response body of a successful HTTP harness request. |

## `@ontrails/testing/mcp`

### `@ontrails/testing/mcp` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createMcpHarness`](../../../packages/testing/src/harness-mcp.ts) | `createMcpHarness(options): McpHarness` | Create an MCP harness for integration testing. |

### `@ontrails/testing/mcp` types

| Name | Description |
| --- | --- |
| [`McpHarness`](../../../packages/testing/src/harness-mcp.ts) | A test harness for MCP tools. |
| [`McpHarnessOptions`](../../../packages/testing/src/harness-mcp.ts) | Options for creating an MCP harness. |
| [`McpHarnessResult`](../../../packages/testing/src/harness-mcp.ts) | The result of an MCP harness tool invocation. |
| [`McpHarnessTool`](../../../packages/testing/src/harness-mcp.ts) | A tool the MCP harness lists, as an MCP client would see it. |

## `@ontrails/testing/rpc`

### `@ontrails/testing/rpc` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createRpcHarness`](../../../packages/testing/src/harness-rpc.ts) | `createRpcHarness(harnessOptions): RpcHarness` | Create an in-process harness over the RPC kernel. |

### `@ontrails/testing/rpc` types

| Name | Description |
| --- | --- |
| [`RpcHarness`](../../../packages/testing/src/harness-rpc.ts) | A test harness for the RPC surface rendering. |
| [`RpcHarnessOptions`](../../../packages/testing/src/harness-rpc.ts) | Options for creating an RPC harness. |
| [`RpcHarnessResult`](../../../packages/testing/src/harness-rpc.ts) | The result of one harness request. |

## `@ontrails/testing/surface-parity`

### `@ontrails/testing/surface-parity` functions

| Name | Call | Description |
| --- | --- | --- |
| [`runAdvertisedSchemaProbe`](../../../packages/testing/src/surface-parity-run.ts) | `runAdvertisedSchemaProbe(app, trail, surface, options?): Promise<NormalizedSurfaceParityResult>` | Submit one independently generated advertised-schema request through a surface. |
| [`runSurfaceParityExample`](../../../packages/testing/src/surface-parity-run.ts) | `runSurfaceParityExample(app, trail, example, options?): Promise<SurfaceParityComparison>` | Run one trail example on each selected surface and return the normalized results. |
| [`testSurfaceParity`](../../../packages/testing/src/surface-parity.ts) | `testSurfaceParity(app, optionsOrFactory?): void` | Register example-driven parity tests for CLI, MCP, HTTP, and RPC. |

### `@ontrails/testing/surface-parity` types

| Name | Description |
| --- | --- |
| [`NormalizedSurfaceParityResult`](../../../packages/testing/src/surface-parity.ts) | One surface's result, reduced to a value or an error category and code. |
| [`SurfaceParityComparison`](../../../packages/testing/src/surface-parity.ts) | The normalized result each surface returned for one call. |
| [`SurfaceParityExclusion`](../../../packages/testing/src/surface-parity.ts) | A trail, or one of its examples, to skip in parity tests, with the reason. |
| [`SurfaceParityOptions`](../../../packages/testing/src/surface-parity.ts) | Options for comparing a topo across surfaces. |
| [`SurfaceParitySurface`](../../../packages/testing/src/surface-parity.ts) | Name of a surface that parity tests can compare. |
