// Command model
export type {
  AnyTrail,
  CliCommand,
  CliGrantFlag,
  CliCommandExecuteOptions,
  CliFlag,
  CliArg,
  CliFlagValueAlias,
} from './command.js';
export { normalizeCliArgv } from './argv.js';
export { deriveCliCompletions } from './completions.js';
export { renderCompletionScript } from './completion-script.js';
export type { CompletionShell } from './completion-script.js';

// Build
export { deriveCliCommands, deriveTrailCliFlags } from './build.js';
export type {
  ActionResultContext,
  ActionResultResolvedVersion,
  AdaptCliStructuredInput,
  CliLaunchCredentials,
  CliStructuredInput,
  DeriveCliCommandsOptions,
  ResolveCliPermitFromToken,
  ResolveCliPermitFromTokenInput,
} from './build.js';
export {
  findCliInheritedFlagConflicts,
  validateCliCommands,
} from './validate.js';
export type {
  CliCommandRouteFlagsInput,
  CliInheritedFlagConflict,
} from './validate.js';
export { deriveCliSchema, findCliSchemaCommand } from './schema.js';
export type {
  CliCommandSchemaEntry,
  CliCommandSchemaRoute,
  CliSchemaIndex,
} from './schema.js';

// Flags
export {
  applyCliFlagValueAliases,
  deriveCliFlagValueAliases,
  deriveFlags,
  outputModePreset,
  cwdPreset,
  devPermitPreset,
  dryRunPreset,
  permitPreset,
  tokenPreset,
  tracePreset,
  watchPreset,
} from './flags.js';
export type { CliFlagValueAliasDeclaration } from './flags.js';

// Output
export { output, deriveOutputMode } from './output.js';
export type { OutputMode } from './output.js';

// onResult & text renderers
export { createOnResult, defaultOnResult } from './on-result.js';
export type { DefaultOnResultOptions } from './on-result.js';
export { textRenderer } from './text-renderer.js';
export type {
  CliTextRenderer,
  CliTextRendererEntry,
  CliTextRendererMap,
  CliTextRenderResult,
} from './text-renderer.js';

// Prompt
export {
  isInputPromptDisabled,
  isInteractive,
  passthroughResolver,
} from './prompt.js';
export type { Field, InputResolver, ResolveInputOptions } from './prompt.js';

// Discovery
export { findAppModuleCandidates, findAppModule } from './discover.js';

export type { CliDeviceAuthorization, CliLoginOptions } from './login-host.js';
