/**
 * Surface helpers for wiring a topo to Commander.
 */

import type { Command } from 'commander';
import type {
  BaseSurfaceOptions,
  Layer,
  OverlayEnvelopeLike,
  ResourceOverrideMap,
  Topo,
  TrailContextInit,
} from '@ontrails/core';
import type {
  ActionResultContext,
  CliFlag,
  AdaptCliStructuredInput,
  CliLaunchCredentials,
  CliLoginOptions,
  CliTextRendererMap,
  DeriveCliCommandsOptions,
  InputResolver,
  ResolveCliPermitFromToken,
} from '@ontrails/cli';
import { defaultOnResult, deriveCliCommands } from '@ontrails/cli';
import type { CommanderBuiltins } from './builtins.js';
import type { WatchCommand } from './presets.js';
import type {
  CustomCommanderCommand,
  ExtendProgramContext,
  HelpGroupsOption,
} from './custom-commands.js';
import type {
  DefaultActionOptions,
  ToCommanderOptions,
} from './to-commander.js';
import { toCommander } from './to-commander.js';

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

/**
 * Options for creating Commander CLI surfaces from a Trails topo.
 */
export interface CreateProgramOptions
  extends BaseSurfaceOptions, CommanderBuiltins {
  /** Render default top-level auth CLI shortcuts (`<app> login`, `<app> logout`). Defaults to true unless disabled via `surfaceOverlay({ cliShortcuts: false })`. */
  readonly cliShortcuts?: boolean | undefined;
  /** Custom non-trail Commander commands or descriptors registered alongside derived trail commands. */
  readonly commands?: readonly CustomCommanderCommand[] | undefined;
  /** Optional root configuration hook invoked before commands are registered (for example `program.enablePositionalOptions()`). */
  readonly configureProgram?: ((program: Command) => void) | undefined;
  /** Optional action for a bare root invocation. */
  readonly defaultAction?: DefaultActionOptions | undefined;
  /** Explicit sign-in uses these local host capabilities. */
  readonly login?: CliLoginOptions | undefined;
  /**
   * Seeds execution context, never identity: a permit it returns is discarded.
   * Use `launchCredentials` instead.
   */
  readonly createContext?:
    | (() => TrailContextInit | Promise<TrailContextInit>)
    | undefined;
  /** The host's own permit or token, used when the caller passes no permit flag. */
  readonly launchCredentials?: CliLaunchCredentials | undefined;
  /**
   * Host policy for `--permit`, the development permit and a fixed launch
   * permit. Derived from the topo when omitted: allowed while the app declares
   * no `auth` resource, denied once one exists.
   */
  readonly assertedKinds?: DeriveCliCommandsOptions['assertedKinds'];
  readonly description?: string | undefined;
  /** Optional hook to configure the Commander program or register imperative custom commands. */
  readonly extendProgram?:
    | ((program: Command, context: ExtendProgramContext) => void)
    | undefined;
  /** Section grouping configuration for root `--help` output. */
  readonly helpGroups?: HelpGroupsOption | undefined;
  readonly layers?: readonly Layer[] | undefined;
  readonly name?: string | undefined;
  readonly onResult?: ((ctx: ActionResultContext) => Promise<void>) | undefined;
  /**
   * App-authored overlay envelopes (conventionally the app module's
   * `trailsOverlays` export); the `surfaces` envelope's `cli` bindings
   * render synonym and command-group routes onto the program.
   */
  readonly overlays?: readonly OverlayEnvelopeLike[] | undefined;
  readonly presets?: CliFlag[][] | undefined;
  /** Own the change source for watchPreset() invocations. */
  readonly watch?: WatchCommand | undefined;
  readonly resources?: ResourceOverrideMap | undefined;
  /** Rewrites a structured payload before args and flags merge over it. */
  readonly adaptStructuredInput?: AdaptCliStructuredInput | undefined;
  readonly resolveInput?: InputResolver | undefined;
  readonly resolvePermitFromToken?: ResolveCliPermitFromToken | undefined;
  /** Per-trail text renderers used when output mode resolves to `text`, keyed by `trail.id`. */
  readonly textRenderers?: CliTextRendererMap | undefined;
  readonly version?: string | undefined;
}

/**
 * Result returned by running the Commander surface bootstrap.
 */
export interface SurfaceCliResult {
  readonly exitCode: number;
}

// ---------------------------------------------------------------------------
// createProgram
// ---------------------------------------------------------------------------

const deriveCommanderOptions = (
  graph: Topo,
  options: CreateProgramOptions
): ToCommanderOptions => ({
  completions: options.completions,
  name: options.name ?? graph.name,
  schema: options.schema,
  topoName: graph.name,
  watch: options.watch,
  ...(options.version === undefined && graph.version === undefined
    ? {}
    : { version: options.version ?? graph.version }),
  ...(options.description === undefined && graph.description === undefined
    ? {}
    : { description: options.description ?? graph.description }),
  ...(options.commands === undefined ? {} : { commands: options.commands }),
  ...(options.configureProgram === undefined
    ? {}
    : { configureProgram: options.configureProgram }),
  ...(options.defaultAction === undefined
    ? {}
    : { defaultAction: options.defaultAction }),
  ...(options.extendProgram === undefined
    ? {}
    : { extendProgram: options.extendProgram }),
  ...(options.helpGroups === undefined
    ? {}
    : { helpGroups: options.helpGroups }),
});

/**
 * Create a Commander program from a topo without parsing argv.
 *
 * @remarks This is a host materialization boundary. Derivation failures are
 * thrown for the caller's CLI bootstrap code after `deriveCliCommands` has
 * already represented the framework error as a Result.
 *
 * @example
 * ```ts
 * import { createProgram } from '@ontrails/commander';
 *
 * const program = createProgram(graph, { name: 'demo' });
 * program.parse();
 * ```
 */
export const createProgram = (
  graph: Topo,
  options: CreateProgramOptions = {}
) => {
  const commandsResult = deriveCliCommands(graph, {
    adaptStructuredInput: options.adaptStructuredInput,
    assertedKinds: options.assertedKinds,
    cliShortcuts: options.cliShortcuts,
    configValues: options.configValues,
    createContext: options.createContext,
    exclude: options.exclude,
    include: options.include,
    intent: options.intent,
    launchCredentials: options.launchCredentials,
    layers: options.layers,
    login: options.login,
    onResult: options.onResult ?? defaultOnResult,
    overlays: options.overlays,
    presets: options.presets,
    resolveInput: options.resolveInput,
    resolvePermitFromToken: options.resolvePermitFromToken,
    resources: options.resources,
    textRenderers: options.textRenderers,
    validate: options.validate,
  });

  if (commandsResult.isErr()) {
    throw commandsResult.error;
  }

  return toCommander(
    commandsResult.value,
    deriveCommanderOptions(graph, options)
  );
};

// ---------------------------------------------------------------------------
// surface
// ---------------------------------------------------------------------------

/**
 * Parse argv for a topo through Commander.
 *
 * Returns the process exit code without calling `process.exit()`, so callers
 * can run cleanup before terminating. The CLI `surface()` entry point
 * delegates here and lets the process exit naturally.
 *
 * @example
 * ```ts
 * import { surface } from '@ontrails/commander';
 *
 * const { exitCode } = await surface(graph, { name: 'demo' });
 * ```
 */
export const surface = async (
  graph: Topo,
  options: CreateProgramOptions = {}
): Promise<SurfaceCliResult> => {
  const program = createProgram(graph, options);
  await program.parseAsync();
  const { exitCode } = process;
  return { exitCode: typeof exitCode === 'number' ? exitCode : 0 };
};
