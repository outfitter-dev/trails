<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/commander` exports

Commander adapter for the Trails CLI surface.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../adapters/commander) for full types.

## `@ontrails/commander`

### `@ontrails/commander` functions

| Name | Call | Description |
| --- | --- | --- |
| [`createProgram`](../../../adapters/commander/src/surface.ts) | `createProgram(graph, options?)` | Create a Commander program from a topo without parsing argv. |
| [`surface`](../../../adapters/commander/src/surface.ts) | `surface(graph, options?): Promise<SurfaceCliResult>` | Parse argv for a topo through Commander. |
| [`toCommander`](../../../adapters/commander/src/to-commander.ts) | `toCommander(commands, options?): Command` | Convert framework-agnostic CLI commands into a Commander program. |

### `@ontrails/commander` types

| Name | Description |
| --- | --- |
| [`CreateProgramOptions`](../../../adapters/commander/src/surface.ts) | Options for creating Commander CLI surfaces from a Trails topo. |
| [`CustomCommandAction`](../../../adapters/commander/src/custom-commands.ts) | Callback invoked when a declarative custom Commander command executes. |
| [`CustomCommandDefinition`](../../../adapters/commander/src/custom-commands.ts) | Declarative definition for a custom non-trail Commander command. |
| [`CustomCommanderCommand`](../../../adapters/commander/src/custom-commands.ts) | Custom non-trail command accepted by `CreateProgramOptions.commands` and `ToCommanderOptions.commands`. |
| [`DefaultActionContext`](../../../adapters/commander/src/to-commander.ts) | Context passed to a declarative root default action. |
| [`DefaultActionOptions`](../../../adapters/commander/src/to-commander.ts) | Configuration for a declarative root default action. |
| [`ExtendProgramContext`](../../../adapters/commander/src/custom-commands.ts) | Context passed to `extendProgram` hooks after derived trail commands and declarative custom commands are attached. |
| [`HelpGroupConfig`](../../../adapters/commander/src/custom-commands.ts) | Named section configuration for grouped root `--help` output. |
| [`HelpGroupsOption`](../../../adapters/commander/src/custom-commands.ts) | Root `--help` grouping configuration. |
| [`SurfaceCliResult`](../../../adapters/commander/src/surface.ts) | Result returned by running the Commander surface bootstrap. |
| [`ToCommanderOptions`](../../../adapters/commander/src/to-commander.ts) | Options used when constructing a Commander program from trail metadata. |
| [`WatchCommand`](../../../adapters/commander/src/presets.ts) | Own the change source and its disposal. |
| [`WatchTarget`](../../../adapters/commander/src/presets.ts) | One parsed invocation. |
