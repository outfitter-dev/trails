<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/queue` exports

Provider-neutral queue producers for Trails, with a recorder mock and binding conformance cases.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/queue) for full types.

## `@ontrails/queue`

### `@ontrails/queue` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createQueueMock`](../../../packages/queue/src/memory.ts) | `createQueueMock(): QueueMock<Body>` | Create an isolated producer recorder. |
| [`queueProducer`](../../../packages/queue/src/resource.ts) | `queueProducer(id, options?): QueueProducerResource<Body>` | Declare a queue producer with an isolated test mock. |

### `@ontrails/queue` values

| Name | Kind | Description |
| --- | --- | --- |
| [`queueBatchSchema`](../../../packages/queue/src/schemas.ts) | Zod schema | Canonical complete-batch validation, before provider I/O begins. |
| [`queueBodySchema`](../../../packages/queue/src/schemas.ts) | Zod schema | Portable JSON values, cloned without coercion. |
| [`queueMessageSchema`](../../../packages/queue/src/schemas.ts) | Zod schema | Batch delay is per entry; there is no second batch-level precedence rule. |
| [`queueSendOptionsSchema`](../../../packages/queue/src/schemas.ts) | Zod schema | Omitted delay preserves binding defaults; zero explicitly requests no delay. |

### `@ontrails/queue` types

| Name | Description |
| --- | --- |
| [`QueueBody`](../../../packages/queue/src/schemas.ts) | JSON wire bodies; a producer generic does not assert consumer compatibility. |
| [`QueueMessage`](../../../packages/queue/src/schemas.ts) | One portable submission with per-message delivery options. |
| [`QueueMock`](../../../packages/queue/src/types.ts) | A producer recorder for tests, without broker or consumer delivery behavior. |
| [`QueueProducer`](../../../packages/queue/src/types.ts) | Producer-only infrastructure client. |
| [`QueueProducerOptions`](../../../packages/queue/src/resource.ts) | Resource annotations; binding selection belongs to profiles. |
| [`QueueProducerResource`](../../../packages/queue/src/resource.ts) | An ordinary resource with fixed live queue role, distinct from activation. |
| [`QueueSendOptions`](../../../packages/queue/src/schemas.ts) | A request for minimum delivery delay, never an exact execution schedule. |

## `@ontrails/queue/testing`

### `@ontrails/queue/testing` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createQueueContractCases`](../../../packages/queue/src/testing.ts) | `createQueueContractCases(options): readonly QueueContractCase[]` | Run identical producer cases against the memory recorder and real bindings. |

### `@ontrails/queue/testing` types

| Name | Description |
| --- | --- |
| [`QueueContractCase`](../../../packages/queue/src/testing.ts) | One shared case for the caller's test runner and timeout policy. |
| [`QueueContractOptions`](../../../packages/queue/src/testing.ts) | Provider fixtures own isolation and observation; no account is provisioned. |
| [`QueueContractSubject`](../../../packages/queue/src/testing.ts) | An isolated producer and fixture observation of accepted submissions. |
