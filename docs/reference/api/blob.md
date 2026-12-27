<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/blob` exports

Provider-neutral blob resources for Trails, with byte and stream bodies, a memory mock and binding conformance cases.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/blob) for full types.

## `@ontrails/blob`

### `@ontrails/blob` functions

| Name | Call | Description |
| --- | --- | --- |
| [`blob`](../../../packages/blob/src/resource.ts) | `blob(id, options?): BlobResource` | Declare blob storage with an isolated default test mock. |
| [`createBlobMock`](../../../packages/blob/src/memory.ts) | `createBlobMock(): BlobStorage` | Create isolated in-memory blob storage. |

### `@ontrails/blob` values

| Name | Kind | Description |
| --- | --- | --- |
| [`blobInfoSchema`](../../../packages/blob/src/schemas.ts) | Zod schema | Portable metadata describes stored bytes, without reading their body. |
| [`blobListOptionsSchema`](../../../packages/blob/src/schemas.ts) | Zod schema | Limit bounds a page; explicit completion, never page length, ends a query. |
| [`blobListPageSchema`](../../../packages/blob/src/schemas.ts) | Zod schema | Cursors are opaque and scoped to the binding and prefix that issued them. |
| [`blobPutOptionsSchema`](../../../packages/blob/src/schemas.ts) | Zod schema | Omitted MIME metadata defaults to application/octet-stream; no sniffing. |

### `@ontrails/blob` types

| Name | Description |
| --- | --- |
| [`BlobInfo`](../../../packages/blob/src/schemas.ts) | Metadata returned after a completed write, by head, and in list pages. |
| [`BlobListOptions`](../../../packages/blob/src/schemas.ts) | Portable prefix pagination options; no ordering or snapshot guarantee. |
| [`BlobListPage`](../../../packages/blob/src/schemas.ts) | An explicitly complete page, or an incomplete page with a continuation. |
| [`BlobPutOptions`](../../../packages/blob/src/schemas.ts) | Optional metadata for a portable write. |
| [`BlobResource`](../../../packages/blob/src/resource.ts) | An ordinary resource with a fixed, live-inspectable infrastructure role. |
| [`BlobResourceOptions`](../../../packages/blob/src/resource.ts) | Resource annotations; provider binding selection belongs to profiles. |
| [`BlobStorage`](../../../packages/blob/src/types.ts) | Provider-neutral object storage. |

## `@ontrails/blob/testing`

### `@ontrails/blob/testing` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createBlobContractCases`](../../../packages/blob/src/testing.ts) | `createBlobContractCases(options): readonly BlobContractCase[]` | Shared cases for the memory mock and real provider bindings. |

### `@ontrails/blob/testing` types

| Name | Description |
| --- | --- |
| [`BlobContractCase`](../../../packages/blob/src/testing.ts) | A shared case for the caller's test runner and timeout policy. |
| [`BlobContractOptions`](../../../packages/blob/src/testing.ts) | Provider fixtures supply isolated storage; no account is provisioned. |
| [`BlobContractSubject`](../../../packages/blob/src/testing.ts) | One isolated binding; cleanup runs even when a conformance assertion fails. |
