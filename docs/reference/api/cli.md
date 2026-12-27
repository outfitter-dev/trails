<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/cli` exports

Command model for the CLI surface: flags, arguments and output derived from trail contracts.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/cli) for full types.

## `@ontrails/cli`

### `@ontrails/cli` functions

| Name | Call | Description |
| --- | --- | --- |
| [`applyCliFlagValueAliases`](../../../packages/cli/src/flags.ts) | `applyCliFlagValueAliases(flags, parsedFlags, userSuppliedFlagKeys?): Record<string, unknown>` | Normalize value aliases back onto canonical flag keys. |
| [`createOnResult`](../../../packages/cli/src/on-result.ts) | `createOnResult(options?)` | Create an `onResult` callback pre-bound with `DefaultOnResultOptions`. |
| [`cwdPreset`](../../../packages/cli/src/flags.ts) | `cwdPreset(): CliFlag[]` | Flag for working directory override: --cwd |
| [`defaultOnResult`](../../../packages/cli/src/on-result.ts) | `defaultOnResult(ctx, options?): Promise<void>` | The batteries-included result handler. |
| [`deriveCliCommands`](../../../packages/cli/src/build.ts) | `deriveCliCommands(graph, options?): Result<CliCommand[], Error>` | Build an array of framework-agnostic CLI commands from a graph. |
| [`deriveCliCompletions`](../../../packages/cli/src/completions.ts) | `deriveCliCompletions(commands, binName)` | Render shell delegates and complete their token arrays from the same command model. |
| [`deriveCliFlagValueAliases`](../../../packages/cli/src/flags.ts) | `deriveCliFlagValueAliases(options): readonly CliFlagValueAlias[] \| undefined` | Resolve explicit value aliases for enum-style CLI flags. |
| [`deriveCliSchema`](../../../packages/cli/src/schema.ts) | `deriveCliSchema(commands): CliSchemaIndex` | Derive a JSON-friendly schema index from framework-agnostic CLI commands. |
| [`deriveFlags`](../../../packages/cli/src/flags.ts) | `deriveFlags(schema, overrides?): CliFlag[]` | Derive CLI flags from a Zod input schema. |
| [`deriveOutputMode`](../../../packages/cli/src/output.ts) | `deriveOutputMode(flags, topoName): { mode: OutputMode; }` | Determine the output mode from parsed CLI flags and topo-derived env vars. |
| [`deriveTrailCliFlags`](../../../packages/cli/src/build.ts) | `deriveTrailCliFlags(t, options?): readonly CliFlag[]` | Derive the full effective CLI flag set for a trail, including startup presets and attached layer flags. |
| [`devPermitPreset`](../../../packages/cli/src/flags.ts) | `devPermitPreset(): CliFlag[]` | Flag for injecting a synthetic full-access permit: --dev-permit |
| [`dryRunPreset`](../../../packages/cli/src/flags.ts) | `dryRunPreset(): CliFlag[]` | Flag for dry-run mode: --dry-run |
| [`findAppModule`](../../../packages/cli/src/discover.ts) | `findAppModule(cwd, explicit?): string` | Find the app module path, using discovery when no explicit path is provided. |
| [`findAppModuleCandidates`](../../../packages/cli/src/discover.ts) | `findAppModuleCandidates(cwd): string[]` | Scan for Trails app entry points using fast heuristics (no AST parsing). |
| [`findCliInheritedFlagConflicts`](../../../packages/cli/src/validate.ts) | `findCliInheritedFlagConflicts(entries): readonly CliInheritedFlagConflict[]` | Find inherited CLI flag parsing conflicts between ancestor and descendant routes. |
| [`findCliSchemaCommand`](../../../packages/cli/src/schema.ts) | `findCliSchemaCommand(schema, path): CliCommandSchemaEntry \| undefined` | Find the command schema entry addressed by a canonical path or alias path. |
| [`isInputPromptDisabled`](../../../packages/cli/src/prompt.ts) | `isInputPromptDisabled(flags, topoName): boolean` | Return whether parsed CLI state disables all input prompts. |
| [`isInteractive`](../../../packages/cli/src/prompt.ts) | `isInteractive(options?): boolean` | Shared TTY check for resolver implementations. |
| [`normalizeCliArgv`](../../../packages/cli/src/argv.ts) | `normalizeCliArgv(commands, argv): readonly string[]` | Normalize framework-owned CLI syntax before an adapter parses argv. |
| [`output`](../../../packages/cli/src/output.ts) | `output(value, mode): void` | Write a value to stdout in a CLI output mode. |
| [`outputModePreset`](../../../packages/cli/src/flags.ts) | `outputModePreset(): CliFlag[]` | Flags for output mode selection: --output, --json, --jsonl, --quiet |
| [`passthroughResolver`](../../../packages/cli/src/prompt.ts) | `passthroughResolver(fields, provided, options?): Promise<Record<string, unknown>>` | Default passthrough resolver for non-interactive execution. |
| [`permitPreset`](../../../packages/cli/src/flags.ts) | `permitPreset(): CliFlag[]` | Flag for inline permit JSON: --permit '&lt;json>' |
| [`renderCompletionScript`](../../../packages/cli/src/completion-script.ts) | `renderCompletionScript(shell, binName): Result<string, ValidationError>` | Render a static shell completion script that delegates dynamic completion to `<binName> completions __complete --args=<token>...`. |
| [`textRenderer`](../../../packages/cli/src/text-renderer.ts) | `textRenderer(_trail, renderer): CliTextRenderer<ResolvedTrailOutput<TTrail>>` | Create a per-trail CLI text renderer typed against the trail's output contract. |
| [`tokenPreset`](../../../packages/cli/src/flags.ts) | `tokenPreset(): CliFlag[]` | Flag for resolving a permit through the CLI resolver: --token &lt;value> |
| [`tracePreset`](../../../packages/cli/src/flags.ts) | `tracePreset(): CliFlag[]` | Flag for trace collection: --trace |
| [`validateCliCommands`](../../../packages/cli/src/validate.ts) | `validateCliCommands(commands): void` | Validate command paths and flag collisions before wiring a CLI adapter. |
| [`watchPreset`](../../../packages/cli/src/flags.ts) | `watchPreset(): CliFlag[]` | Request repeated execution via the adapter's watch callback. |

### `@ontrails/cli` types

| Name | Description |
| --- | --- |
| [`ActionResultContext`](../../../packages/cli/src/build.ts) | Context passed to the onResult callback. |
| [`ActionResultResolvedVersion`](../../../packages/cli/src/build.ts) | Resolved execution version carried onto `ActionResultContext`. |
| [`AdaptCliStructuredInput`](../../../packages/cli/src/build.ts) | Rewrites a structured payload that the default merge would misread. |
| [`AnyTrail`](../../../packages/core/src/trail.ts) | A trail with any input and output types, for collections that mix trails. |
| [`CliArg`](../../../packages/cli/src/command.ts) | A positional CLI argument. |
| [`CliCommand`](../../../packages/cli/src/command.ts) | A framework-agnostic representation of a CLI command. |
| [`CliCommandExecuteOptions`](../../../packages/cli/src/command.ts) | Options a CLI host passes when it executes one command. |
| [`CliCommandRouteFlagsInput`](../../../packages/cli/src/validate.ts) | Route and flag descriptor for inherited CLI flag semantic validation. |
| [`CliCommandSchemaEntry`](../../../packages/cli/src/schema.ts) | JSON-friendly description of one CLI command, its flags and its trail schemas. |
| [`CliCommandSchemaRoute`](../../../packages/cli/src/schema.ts) | A command path that invokes a trail, either canonical or an alias. |
| [`CliDeviceAuthorization`](../../../packages/cli/src/login-host.ts) | Public instructions from a device authorization response. |
| [`CliFlag`](../../../packages/cli/src/command.ts) | A single CLI flag derived from a Zod schema field or preset. |
| [`CliFlagValueAlias`](../../../packages/cli/src/command.ts) | A standalone boolean alias that maps to a canonical enum flag value. |
| [`CliFlagValueAliasDeclaration`](../../../packages/cli/src/flags.ts) | Shortcut flags that each set an enum flag to one of its values. |
| [`CliGrantFlag`](../../../packages/cli/src/command.ts) | A flag that can supply the permit a refused command needs. |
| [`CliInheritedFlagConflict`](../../../packages/cli/src/validate.ts) | Inherited CLI flag semantics conflict between an ancestor route and a descendant route. |
| [`CliLaunchCredentials`](../../../packages/cli/src/build.ts) | The identity a CLI host runs as when the caller passes no `--permit`, `--token` or development permit. |
| [`CliLoginOptions`](../../../packages/cli/src/login-host.ts) | Local host capabilities for explicit app sign-in. |
| [`CliSchemaIndex`](../../../packages/cli/src/schema.ts) | Schema entries for a set of CLI commands, sorted by command path. |
| [`CliStructuredInput`](../../../packages/cli/src/build.ts) | One structured payload, before positional args and flags merge over it. |
| [`CliTextRenderResult`](../../../packages/cli/src/text-renderer.ts) | Return value produced by a per-trail CLI text renderer. |
| [`CliTextRenderer`](../../../packages/cli/src/text-renderer.ts) | Format a trail's successful output for human-readable `text` CLI mode. |
| [`CliTextRendererEntry`](../../../packages/cli/src/text-renderer.ts) | Bivariant text renderer entry accepted by `CliTextRendererMap`. |
| [`CliTextRendererMap`](../../../packages/cli/src/text-renderer.ts) | Per-trail text renderers keyed by canonical trail ID (`trail.id`). |
| [`CompletionShell`](../../../packages/cli/src/completion-script.ts) | Shells supported by the completion generator. |
| [`DefaultOnResultOptions`](../../../packages/cli/src/on-result.ts) | Options for `defaultOnResult` and `createOnResult`. |
| [`DeriveCliCommandsOptions`](../../../packages/cli/src/build.ts) | Options for CLI command rendering. |
| [`Field`](../../../packages/core/src/derive.ts) | A runtime-agnostic field descriptor derived from a Zod schema. |
| [`InputResolver`](../../../packages/cli/src/prompt.ts) | A resolver that fills in missing values for derived schema fields. |
| [`OutputMode`](../../../packages/cli/src/output.ts) | How the CLI writes a result: plain text, one JSON document, or JSON lines. |
| [`ResolveCliPermitFromToken`](../../../packages/cli/src/build.ts) | Host function that verifies a CLI bearer token and returns its permit. |
| [`ResolveCliPermitFromTokenInput`](../../../packages/cli/src/build.ts) | Token and app context passed to a `ResolveCliPermitFromToken` function. |
| [`ResolveInputOptions`](../../../packages/cli/src/prompt.ts) | Options passed to an input resolver. |

## `@ontrails/cli/clack`

### `@ontrails/cli/clack` functions

| Name | Call | Description |
| --- | --- | --- |
| [`resolveInputWithClack`](../../../packages/cli/src/clack.ts) | `resolveInputWithClack(fields, provided, options?): Promise<Record<string, unknown>>` | Prompt for missing required fields on a terminal. |
