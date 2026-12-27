<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/kv` exports

Provider-neutral key-value resources for Trails, with a memory mock and binding conformance cases.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/kv) for full types.

## `@ontrails/kv`

### `@ontrails/kv` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createKvMock`](../../../packages/kv/src/memory.ts) | `createKvMock(options?): Kv` | Create an isolated KV mock with lazy TTL expiry and query-scoped cursors. |
| [`kv`](../../../packages/kv/src/resource.ts) | `kv(id, options?): KvResource` | Declare a provider-neutral KV resource with an isolated default test mock. |

### `@ontrails/kv` values

| Name | Kind | Description |
| --- | --- | --- |
| [`kvListOptionsSchema`](../../../packages/kv/src/schemas.ts) | Zod schema | Portable listing options. |
| [`kvListPageSchema`](../../../packages/kv/src/schemas.ts) | Zod schema | A short or empty page may be incomplete; only complete ends iteration. |
| [`kvPutOptionsSchema`](../../../packages/kv/src/schemas.ts) | Zod schema | Portable write options; TTL is measured in positive whole seconds. |

### `@ontrails/kv` types

| Name | Description |
| --- | --- |
| [`CreateKvMockOptions`](../../../packages/kv/src/memory.ts) | Clock injection belongs to the memory mock, not the portable binding API. |
| [`Kv`](../../../packages/kv/src/types.ts) | Provider-neutral string key-value client. |
| [`KvListOptions`](../../../packages/kv/src/schemas.ts) | Options accepted by Kv.list. |
| [`KvListPage`](../../../packages/kv/src/schemas.ts) | Provider-neutral continuation page. |
| [`KvPutOptions`](../../../packages/kv/src/schemas.ts) | Options accepted by Kv.put. |
| [`KvResource`](../../../packages/kv/src/resource.ts) | An ordinary resource with a fixed, live-inspectable infrastructure role. |
| [`KvResourceOptions`](../../../packages/kv/src/resource.ts) | Provider-neutral resource annotations; binding selection belongs to profiles. |

## `@ontrails/kv/testing`

### `@ontrails/kv/testing` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createKvContractCases`](../../../packages/kv/src/testing.ts) | `createKvContractCases(options): readonly KvContractCase[]` | Shared KV cases run unchanged against the memory mock and provider bindings. |

### `@ontrails/kv/testing` types

| Name | Description |
| --- | --- |
| [`KvContractCase`](../../../packages/kv/src/testing.ts) | A case for the caller's test runner and timeout policy. |
| [`KvContractOptions`](../../../packages/kv/src/testing.ts) | Provider fixtures choose a supported duration rather than inheriting mock limits. |
| [`KvContractSubject`](../../../packages/kv/src/testing.ts) | One isolated binding and its expiry verification clock. |
