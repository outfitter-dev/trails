<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/library` exports

Library surface for Trails: call trails as typed functions, or generate an importable package.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/library) for full types.

## `@ontrails/library`

### `@ontrails/library` functions

| Name | Call | Description |
| --- | --- | --- |
| [`compile`](../../../packages/library/src/compile.ts) | `compile(graph, options): CompileResult` | Compile a topo into a generated library package. |
| [`deriveLibraryApi`](../../../packages/library/src/derive.ts) | `deriveLibraryApi(graph, options?): LibraryRenderingPlan` | Derive a topo into a `LibraryRenderingPlan`. |
| [`deriveLibrarySelection`](../../../packages/library/src/selection.ts) | `deriveLibrarySelection(graph, selection): ((options?: SurfaceLibraryOptions) => SurfaceLibraryOptions)` | Hold library options to the trails a package was compiled from. |
| [`kernelRun`](../../../packages/library/src/kernel.ts) | `kernelRun(topo, id, input, options?): Promise<Result<unknown, Error>>` | Execute a trail by id through the shared Trails pipeline. |
| [`runLibraryResult`](../../../packages/library/src/surface.ts) | `runLibraryResult(graph, id, input, options?): Promise<Result<unknown, LibraryError>>` | Run a trail by ID and return a `Result` with library errors. |
| [`surface`](../../../packages/library/src/surface.ts) | `surface(graph, options?): Promise<LibraryClient>` | Materialize a topo as an in-memory library client. |
| [`toLibraryError`](../../../packages/library/src/errors.ts) | `toLibraryError(error): LibraryError` | Convert any error to the library error class for its category. |

### `@ontrails/library` classes

| Name | Description |
| --- | --- |
| [`LibraryAuthError`](../../../packages/library/src/errors.ts) | Library error for a call with missing or invalid credentials. |
| [`LibraryCancelledError`](../../../packages/library/src/errors.ts) | Library error for a call that was cancelled before it finished. |
| [`LibraryConflictError`](../../../packages/library/src/errors.ts) | Library error for a call that conflicts with existing state. |
| [`LibraryError`](../../../packages/library/src/errors.ts) | Base class for package-facing errors thrown or returned by the library surface. |
| [`LibraryInternalError`](../../../packages/library/src/errors.ts) | Library error for an internal or unrecognized failure. |
| [`LibraryNetworkError`](../../../packages/library/src/errors.ts) | Library error for a network failure. |
| [`LibraryNotFoundError`](../../../packages/library/src/errors.ts) | Library error for a trail or entity that does not exist or is unavailable. |
| [`LibraryPermissionError`](../../../packages/library/src/errors.ts) | Library error for a call its permit does not allow. |
| [`LibraryRateLimitError`](../../../packages/library/src/errors.ts) | Library error for a call that exceeded a rate limit. |
| [`LibraryShiftError`](../../../packages/library/src/errors.ts) | Library error for a workspace that changed during the call. |
| [`LibraryTimeoutError`](../../../packages/library/src/errors.ts) | Library error for a call that ran out of time. |
| [`LibraryValidationError`](../../../packages/library/src/errors.ts) | Library error for a call that failed validation. |

### `@ontrails/library` types

| Name | Description |
| --- | --- |
| [`CompileOptions`](../../../packages/library/src/compile.ts) | Options for emitting a generated library package. |
| [`CompileResult`](../../../packages/library/src/compile.ts) | The result of compiling a topo into a generated library package. |
| [`CompiledFile`](../../../packages/library/src/compile.ts) | A single emitted file: project-relative path and full contents. |
| [`DeriveLibraryApiOptions`](../../../packages/library/src/derive.ts) | Options for narrowing the rendering. |
| [`KernelRunOptions`](../../../packages/library/src/kernel.ts) | Runtime options the kernel forwards to execution (permit, abort, layers, etc.). |
| [`LibraryCallOptions`](../../../packages/library/src/surface.ts) | Options for one call. |
| [`LibraryClient`](../../../packages/library/src/surface.ts) | The held in-memory client: one method per rendered export, plus the rendering. |
| [`LibraryCollision`](../../../packages/library/src/derive.ts) | Two or more trails deriving the same export name. |
| [`LibraryErrorOptions`](../../../packages/library/src/errors.ts) | Details of the original error to keep on a library error. |
| [`LibraryExclusion`](../../../packages/library/src/derive.ts) | A trail deliberately excluded from the rendering, recorded for legibility. |
| [`LibraryExclusionReason`](../../../packages/library/src/derive.ts) | Why a trail did not render into the library (doctrinally-meaningful only). |
| [`LibraryExport`](../../../packages/library/src/derive.ts) | A single rendered export: one trail rendered as a library entrypoint. |
| [`LibraryExportSource`](../../../packages/library/src/derive.ts) | Where a rendered export name came from. |
| [`LibraryMethod`](../../../packages/library/src/surface.ts) | A callable library method: validated input in, output out, throws on failure. |
| [`LibraryRenderingPlan`](../../../packages/library/src/derive.ts) | The resolved library rendering — the story of a topo as a TypeScript library. |
| [`LibraryResultMethod`](../../../packages/library/src/surface.ts) | A no-throw library method: validated input in, raw Result boundary out. |
| [`Result`](../../../packages/core/src/result.ts) | Outcome of an operation, either a success value or an error. |
| [`SurfaceLibraryOptions`](../../../packages/library/src/surface.ts) | Options for the in-memory library surface: rendering selectors plus the runtime context the client owns (e.g. a permit for permitted trails). |
| [`Topo`](../../../packages/core/src/topo.ts) | An assembled app: `get`, `has`, `list`, `ids` and `count` cover its trails, entities and resources have forms such as `getResource`, and `listSignals` lists its signals. |
| [`TrailContextInit`](../../../packages/core/src/types.ts) | Input shape used to seed a runtime TrailContext before resolution. |
| [`TrailInput`](../../../packages/core/src/type-utils.ts) | Extract the input type from a Trail. |
| [`TrailOutput`](../../../packages/core/src/type-utils.ts) | Extract the output type from a Trail. |
