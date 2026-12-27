/**
 * Adapt framework-agnostic CliCommand[] to a Commander program.
 */

import {
  isTrailsError,
  renderPublicSurfaceError,
  redactErrorContext,
  redactErrorString,
  ValidationError,
} from '@ontrails/core';
import type { SurfaceErrorRendering } from '@ontrails/core';
import type { CliCommand, CliFlag } from '@ontrails/cli';
import {
  applyCliFlagValueAliases,
  deriveOutputMode,
  validateCliCommands,
} from '@ontrails/cli';
import { Command, InvalidArgumentError, Option } from 'commander';

import { runCommand } from './presets.js';
import type { WatchCommand } from './presets.js';
import { attachBuiltins } from './builtins.js';
import type { CommanderBuiltins } from './builtins.js';
import {
  applyRootHelpGrouping,
  createRootHelpGrouping,
  registerCustomCommands,
} from './custom-commands.js';
import type {
  CustomCommanderCommand,
  ExtendProgramContext,
  HelpGroupsOption,
} from './custom-commands.js';
import {
  invocationOptionMatches,
  isNegativeNumberArg,
  optionConsumesFollowingValue,
  TrailsCommanderProgram,
  visibleOptionsFor,
} from './multiselect-argv.js';

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

/**
 * Options used when constructing a Commander program from trail metadata.
 */
export interface ToCommanderOptions extends CommanderBuiltins {
  /** Custom non-trail Commander commands or descriptors to register alongside derived commands. */
  commands?: readonly CustomCommanderCommand[] | undefined;
  /** Optional root configuration hook invoked before commands are attached (for example `program.enablePositionalOptions()`). */
  configureProgram?: ((program: Command) => void) | undefined;
  /** Optional action for a bare root invocation. */
  defaultAction?: DefaultActionOptions | undefined;
  description?: string | undefined;
  /** Hook invoked after registering derived and declarative commands. */
  extendProgram?:
    | ((program: Command, context: ExtendProgramContext) => void)
    | undefined;
  /** Section grouping configuration for root `--help` output. */
  helpGroups?: HelpGroupsOption | undefined;
  name?: string | undefined;
  topoName?: string | undefined;
  version?: string | undefined;
  /** Own the change source for watchPreset() invocations. */
  watch?: WatchCommand | undefined;
}

/** Context passed to a declarative root default action. */
export interface DefaultActionContext {
  /** Whether both stdin and stdout are attached to TTYs. */
  readonly isInteractive: boolean;
  /** The parsed root Commander program, including configured root options. */
  readonly program: Command;
}

/** Configuration for a declarative root default action. */
export interface DefaultActionOptions {
  /** Action invoked when parsing succeeds without a subcommand or positional argument. */
  readonly action: (context: DefaultActionContext) => void | Promise<void>;
  /** Print root help instead of invoking the action unless stdin and stdout are TTYs. */
  readonly ttyOnly?: boolean | undefined;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build the flag string portion of a Commander Option. */
const buildFlagArgument = (flag: CliFlag): string => {
  if (flag.variadic) {
    return flag.required ? '<values...>' : '[values...]';
  }
  return flag.required ? '<value>' : '[value]';
};

const buildFlagString = (flag: CliFlag): string => {
  const long = `--${flag.name}`;
  const short = flag.short ? `-${flag.short}` : undefined;

  if (flag.type === 'boolean') {
    return short ? `${short}, ${long}` : long;
  }

  const argPart = buildFlagArgument(flag);
  return short ? `${short}, ${long} ${argPart}` : `${long} ${argPart}`;
};

/** Strict number parser that rejects blank, partial, and non-finite values. */
const strictParseNumber = (value: string): number => {
  const n = Number(value);
  if (value.trim() === '' || Number.isNaN(n) || !Number.isFinite(n)) {
    throw new InvalidArgumentError(`"${value}" is not a valid number`);
  }
  return n;
};

/** `execute()` checks a flag whose choices depend on the selected version. */
const validateChoiceValue = (flag: CliFlag, value: string): void => {
  if (
    flag.choices &&
    flag.olderChoices === undefined &&
    !flag.choices.includes(value)
  ) {
    throw new InvalidArgumentError(
      `Allowed choices are ${flag.choices.join(', ')}.`
    );
  }
};

/**
 * Commander collects variadic strings itself, but not once an option has its
 * own value parser, which every number needs.
 */
const needsArrayParser = (flag: CliFlag): boolean =>
  flag.type === 'number[]' || (flag.type === 'string[]' && !flag.variadic);

/** Collect values across uses. The first supplied value replaces the default. */
const buildArrayParser =
  (flag: CliFlag) =>
  (value: string, previous: unknown): readonly (number | string)[] => {
    const parsed = flag.type === 'number[]' ? strictParseNumber(value) : value;
    validateChoiceValue(flag, String(parsed));
    const supplied = Array.isArray(previous) && previous !== flag.default;
    return [...(supplied ? previous : []), parsed];
  };

/**
 * Keep the last value of a repeated flag, unless an earlier one is unknown to
 * every version. That one stays, so `execute()` refuses it.
 */
const buildVersionedChoiceParser =
  (flag: CliFlag) =>
  (value: string, previous: unknown): unknown => {
    const known = [...(flag.choices ?? []), ...(flag.olderChoices ?? [])];
    return flag.olderChoices?.length &&
      typeof previous === 'string' &&
      !known.includes(previous)
      ? previous
      : value;
  };

const structuredInputOptions = new WeakSet<Option>();

/** Apply common modifiers (choices, default, arg parser) to a Commander Option. */
const applyOptionModifiers = (opt: Option, flag: CliFlag): void => {
  if (needsArrayParser(flag)) {
    opt.argParser(buildArrayParser(flag));
    if (flag.default !== undefined) {
      opt.default(flag.default);
    }
    return;
  }
  if (flag.choices && flag.olderChoices === undefined) {
    opt.choices(flag.choices);
  } else if (flag.choices) {
    // Help still lists the current choices.
    opt.argChoices = [...flag.choices];
    opt.argParser(buildVersionedChoiceParser(flag));
  }
  if (flag.default !== undefined) {
    opt.default(flag.default);
  }
  if (flag.type === 'number') {
    opt.argParser(strictParseNumber);
  }
};

const toOptionKey = (name: string): string =>
  name.replaceAll(/-([^-])/g, (_, ch: string) => ch.toUpperCase());

/** Render a positional argument the way Commander declares it. */
const buildArgTemplate = (
  arg: CliCommand['args'][number],
  required = arg.required
): string => {
  if (arg.variadic) {
    return required ? `<${arg.name}...>` : `[${arg.name}...]`;
  }
  return required ? `<${arg.name}>` : `[${arg.name}]`;
};

/**
 * Label a required input in help. Commander's own mandatory check would run
 * before structured input and prompts fill the value, so this only describes it.
 */
const buildFlagDescription = (
  flag: CliFlag,
  args: CliCommand['args']
): string | undefined => {
  if (!flag.required || flag.role !== undefined || flag.default !== undefined) {
    return flag.description;
  }
  const key = toOptionKey(flag.name);
  const positional = args.find((arg) => toOptionKey(arg.name) === key);
  const note = positional
    ? `(required unless given as ${buildArgTemplate(positional)})`
    : '(required)';
  return flag.description ? `${flag.description} ${note}` : note;
};

/**
 * Build an option that owns its whole name. Commander reads `--no-cache` as
 * the negation of `cache`, but here it is the flag of a `noCache` field.
 */
const createNamedOption = (flags: string, description?: string): Option => {
  const opt = new Option(flags, description);
  opt.negate = false;
  return opt;
};

/** Build Commander Option(s) from a CliFlag. Returns one or two options. */
const buildOptions = (flag: CliFlag, args: CliCommand['args']): Option[] => {
  const opt = createNamedOption(
    buildFlagString(flag),
    buildFlagDescription(flag, args)
  );
  if (flag.role === 'prompt-control') {
    return [opt];
  }
  if (flag.role === 'structured-input') {
    structuredInputOptions.add(opt);
  }
  applyOptionModifiers(opt, flag);
  const valueAliasOptions = (flag.valueAliases ?? []).map((alias) =>
    createNamedOption(
      `--${alias.name}`,
      alias.description ?? `Shorthand for --${flag.name} ${alias.value}`
    )
  );
  if (flag.type === 'boolean') {
    const negation = new Option(
      `--no-${flag.name}`,
      flag.description ? `Negate ${flag.description}` : undefined
    );
    return [opt, negation, ...valueAliasOptions];
  }
  return [opt, ...valueAliasOptions];
};

/** Add positional args to a Commander subcommand. */
const addArgs = (
  sub: Command,
  cmd: CliCommand,
  options?: { readonly forceOptionalFirstArg?: boolean } | undefined
): void => {
  for (const [index, arg] of cmd.args.entries()) {
    const template = buildArgTemplate(
      arg,
      options?.forceOptionalFirstArg === true && index === 0 ? false : undefined
    );
    sub.argument(template, arg.description);
  }
};

/** Collect positional args from Commander's action callback into a record. */
const collectPositionalArgs = (
  cmd: CliCommand,
  actionArgs: unknown[]
): Record<string, unknown> => {
  const parsedArgs: Record<string, unknown> = {};
  for (let i = 0; i < cmd.args.length; i += 1) {
    const argDef = cmd.args[i];
    if (argDef) {
      parsedArgs[argDef.name] = actionArgs[i];
    }
  }
  return parsedArgs;
};

const isUserSuppliedOption = (command: Command, name: string): boolean => {
  const source = command.getOptionValueSource(name);
  return source !== undefined && source !== 'default' && source !== 'implied';
};

const getCommandOptionNames = (command: Command): Set<string> =>
  new Set(command.options.map((option) => option.attributeName()));

const renderCommandPath = (command: Command): string => {
  const segments: string[] = [];
  let current: Command | null = command;
  while (current !== null && current.parent !== null) {
    segments.push(current.name());
    current = current.parent;
  }
  return segments.toReversed().join(' ');
};

const renderOptionName = (option: Option): string =>
  option.long ?? `--${option.attributeName()}`;

const INHERITED_SURFACE_OPTION_KEYS = new Set([
  'cwd',
  'devPermit',
  'json',
  'jsonl',
  'output',
  'permit',
  'quiet',
  'token',
  'trace',
  'watch',
]);
/**
 * Options that never decide which command was meant. A child without dry run
 * must refuse `--dry-run`, not hand its name to a parent that has it.
 */
const ROUTING_NEUTRAL_OPTION_KEYS: ReadonlySet<string> = new Set(['dryRun']);
const commandPathCommands = (command: Command): readonly Command[] => {
  const commands: Command[] = [];
  let current: Command | null = command;
  while (current !== null && current.parent !== null) {
    commands.push(current);
    current = current.parent;
  }
  return commands.toReversed();
};

const rootCommandFor = (command: Command): Command => {
  let root = command;
  while (root.parent !== null) {
    root = root.parent;
  }
  return root;
};

const invocationArgsFor = (command: Command): readonly string[] =>
  rootCommandFor(command).args;

const isVariadicOptionValue = (
  command: Command,
  option: Option | undefined,
  token: string
): boolean =>
  option !== undefined &&
  (!token.startsWith('-') || isNegativeNumberArg(command, token));

interface InvocationScan {
  readonly pathEnd: number | undefined;
  readonly structuredInputIndexes: ReadonlySet<number>;
}

const scanInvocation = (command: Command): InvocationScan => {
  const rawArgs = invocationArgsFor(command);
  const pathCommands = commandPathCommands(command);
  const structuredInputIndexes = new Set<number>();
  let activeCommand = rootCommandFor(command);
  let activeVariadicOption: Option | undefined;
  let optionsEnded = false;
  let pathEnd: number | undefined;
  let pathOffset = 0;
  for (let index = 0; index < rawArgs.length; index += 1) {
    const token = rawArgs[index];
    if (token === undefined) {
      continue;
    }
    if (!optionsEnded && token === '--') {
      optionsEnded = true;
      activeVariadicOption = undefined;
      continue;
    }
    if (isVariadicOptionValue(command, activeVariadicOption, token)) {
      continue;
    }
    activeVariadicOption = undefined;
    const optionMatches = optionsEnded
      ? []
      : invocationOptionMatches(visibleOptionsFor(activeCommand), token);
    const finalOptionMatch = optionMatches.at(-1);
    if (finalOptionMatch !== undefined) {
      if (
        optionMatches.some((match) => structuredInputOptions.has(match.option))
      ) {
        structuredInputIndexes.add(index);
      }
      activeVariadicOption =
        finalOptionMatch.option.variadic && !finalOptionMatch.inlineValue
          ? finalOptionMatch.option
          : undefined;
      if (
        optionConsumesFollowingValue(
          command,
          finalOptionMatch,
          rawArgs[index + 1]
        )
      ) {
        index += 1;
      }
      continue;
    }
    const nextPathCommand = pathCommands[pathOffset];
    if (nextPathCommand?.name() === token) {
      activeCommand = nextPathCommand;
      pathOffset += 1;
      if (pathOffset === pathCommands.length) {
        pathEnd = index;
      }
    }
  }
  return { pathEnd, structuredInputIndexes };
};

const hasStructuredInputAfterCommandPath = (command: Command): boolean => {
  const { pathEnd, structuredInputIndexes } = scanInvocation(command);
  if (pathEnd === undefined) {
    return false;
  }
  return [...structuredInputIndexes].some((index) => index > pathEnd);
};

const hasUserSuppliedOptionOutside = (
  sourceCommand: Command,
  allowedCommand: Command,
  ignoredOptionNames: ReadonlySet<string> = new Set()
): boolean => {
  const allowedOptionNames =
    getCommandOptionNames(allowedCommand).union(ignoredOptionNames);
  return sourceCommand.options.some((option) => {
    const name = option.attributeName();
    return (
      isUserSuppliedOption(sourceCommand, name) && !allowedOptionNames.has(name)
    );
  });
};

const hasAnyPositionalValue = (
  cmd: CliCommand,
  parsedArgs: Readonly<Record<string, unknown>>
): boolean => cmd.args.some((arg) => parsedArgs[arg.name] !== undefined);

const hasUserSuppliedStructuredInput = (
  command: Command,
  fallback?: BareChildFallback | undefined,
  ownOptionsOnly = false
): boolean => {
  for (const option of command.options) {
    if (!structuredInputOptions.has(option)) {
      continue;
    }
    const name = option.attributeName();
    const source = ownOptionsOnly
      ? command.getOptionValueSource(name)
      : command.getOptionValueSourceWithGlobals(name);
    if (source !== undefined && source !== 'default' && source !== 'implied') {
      return (
        fallback === undefined || hasStructuredInputAfterCommandPath(command)
      );
    }
  }
  return false;
};

const getActionTarget = (fallbackTarget: Command, actionArgs: unknown[]) => {
  const candidate = actionArgs.at(-1);
  return candidate instanceof Command ? candidate : fallbackTarget;
};

const suppliedOptionOwner = (command: Command, name: string) => {
  let owner: Command | null = command;
  while (owner !== null && !isUserSuppliedOption(owner, name)) {
    owner = owner.parent;
  }
  return owner;
};

const getParsedFlags = (command: Command): Record<string, unknown> => {
  const flags = command.optsWithGlobals() as Record<string, unknown>;
  const commandOptionNames = getCommandOptionNames(command);
  let { parent } = command;
  while (parent !== null) {
    for (const option of parent.options) {
      const name = option.attributeName();
      if (commandOptionNames.has(name)) {
        continue;
      }
      if (
        INHERITED_SURFACE_OPTION_KEYS.has(name) &&
        isUserSuppliedOption(parent, name)
      ) {
        flags[name] = parent.getOptionValue(name);
      } else {
        Reflect.deleteProperty(flags, name);
      }
    }
    ({ parent } = parent);
  }
  for (const option of command.options) {
    const name = option.attributeName();
    // Executable ancestors can consume a shared option before the child
    // parses it. A local default must never replace that explicit value.
    const owner = suppliedOptionOwner(command, name) ?? command;
    if (owner.getOptionValueSource(name) !== undefined) {
      flags[name] = owner.getOptionValue(name);
    }
  }
  return flags;
};

const getFlagOptionKeys = (flags: readonly CliCommand['flags'][number][]) =>
  new Set(
    flags.flatMap((flag) => [
      toOptionKey(flag.name),
      ...(flag.valueAliases ?? []).map((alias) => toOptionKey(alias.name)),
    ])
  );

const getCanonicalUserSuppliedFlagKeys = (
  flags: readonly CliCommand['flags'][number][],
  userSuppliedFlagKeys: ReadonlySet<string>
): ReadonlySet<string> => {
  const canonicalKeys = new Set(userSuppliedFlagKeys);
  for (const flag of flags) {
    const flagKey = toOptionKey(flag.name);
    const aliasSelected = (flag.valueAliases ?? []).some((alias) =>
      userSuppliedFlagKeys.has(toOptionKey(alias.name))
    );
    if (aliasSelected) {
      canonicalKeys.add(flagKey);
    }
  }
  return canonicalKeys;
};

const getUserSuppliedFlagKeys = (
  command: Command,
  flags: readonly CliCommand['flags'][number][]
): ReadonlySet<string> => {
  const userSupplied = new Set<string>();
  for (const key of getFlagOptionKeys(flags)) {
    if (suppliedOptionOwner(command, key)) {
      userSupplied.add(key);
    }
  }
  return userSupplied;
};

const getFallbackParsedFlags = (
  parentTarget: Command,
  target: Command
): Record<string, unknown> => {
  const flags = { ...getParsedFlags(parentTarget) };
  const parentOptionNames = getCommandOptionNames(parentTarget);
  for (const option of target.options) {
    const name = option.attributeName();
    if (parentOptionNames.has(name) && isUserSuppliedOption(target, name)) {
      flags[name] = target.getOptionValue(name);
    }
  }
  return flags;
};

const getFallbackUserSuppliedFlagKeys = (
  parentTarget: Command,
  target: Command,
  flags: readonly CliCommand['flags'][number][]
): ReadonlySet<string> => {
  const userSupplied = new Set<string>();
  for (const key of getFlagOptionKeys(flags)) {
    if (
      isUserSuppliedOption(parentTarget, key) ||
      isUserSuppliedOption(target, key)
    ) {
      userSupplied.add(key);
    }
  }
  return userSupplied;
};

const collectValidationIssueLines = (
  context: Readonly<Record<string, unknown>>
): readonly string[] => {
  const { issues } = context;
  if (!Array.isArray(issues)) {
    return [];
  }
  return issues.flatMap((issue) => {
    if (typeof issue !== 'object' || issue === null) {
      return [];
    }
    const { message, path, trailId } = issue as {
      message?: unknown;
      path?: unknown;
      trailId?: unknown;
    };
    if (typeof message !== 'string') {
      return [];
    }
    const suffix = typeof trailId === 'string' ? ` (${trailId})` : '';
    const field = Array.isArray(path) ? path.map(String).join('.') : '';
    const text = field === '' ? message : `${field}: ${message}`;
    return [`- ${redactErrorString(text)}${suffix}`];
  });
};

/** Suggest only a flag this host accepts for these scopes. */
const renderGrantLine = (
  scopes: readonly string[],
  grantFlags: CliCommand['grantFlags']
): readonly string[] => {
  const [flag] = grantFlags?.(scopes) ?? [];
  if (flag === undefined) {
    return [];
  }
  if (flag === '--token') {
    return [
      scopes.length === 0
        ? "Grant with: --token '<token>'"
        : "Grant with: --token '<token>', from a caller with these scopes",
    ];
  }
  const scopeJson = scopes
    .map((scope) => JSON.stringify(redactErrorString(scope)))
    .join(',');
  return [
    `Grant with: --permit '{"actors":[],"id":"<caller-id>","scopes":[${scopeJson}]}'`,
  ];
};

const collectPermitScopeLines = (
  context: Readonly<Record<string, unknown>>,
  grantFlags: CliCommand['grantFlags']
): readonly string[] => {
  const candidate = [context['required'], context['missing']].find((value) =>
    Array.isArray(value)
  );
  if (!Array.isArray(candidate)) {
    return [];
  }
  const scopes = candidate.filter(
    (scope): scope is string => typeof scope === 'string'
  );
  // An empty list still means the trail needs a caller, just no scopes.
  return [
    ...(scopes.length === 0
      ? []
      : [
          `Required scopes: ${scopes.map((scope) => redactErrorString(scope)).join(', ')}`,
        ]),
    ...renderGrantLine(scopes, grantFlags),
  ];
};

/**
 * Collect operator-facing detail lines for an execution error.
 *
 * The public surface rendering intentionally drops structured context, but
 * the CLI is an operator surface: validation issues and permit scope
 * requirements are what the operator needs to act, so they are re-rendered
 * here (through the shared redactor) for non-internal Trails errors.
 */
const collectErrorDetailLines = (
  error: Error,
  grantFlags: CliCommand['grantFlags']
): readonly string[] => {
  if (!isTrailsError(error) || error.category === 'internal') {
    return [];
  }
  const context = error.context ?? {};
  if (error.category === 'validation') {
    return collectValidationIssueLines(context);
  }
  if (error.category === 'permission') {
    return collectPermitScopeLines(context, grantFlags);
  }
  return [];
};

const collectErrorContext = (
  error: Error
): Record<string, unknown> | undefined => {
  if (!isTrailsError(error) || error.category === 'internal') {
    return undefined;
  }
  return redactErrorContext(error.context);
};

interface CliErrorEnvelope {
  readonly ok: false;
  readonly context?: Record<string, unknown> | undefined;
  readonly error: SurfaceErrorRendering;
  readonly details?: readonly string[] | undefined;
}

type StructuredErrorMode = 'json' | 'jsonl';

const structuredErrorMode = (
  flags: Readonly<Record<string, unknown>>,
  topoName: string,
  userSuppliedFlagKeys: ReadonlySet<string>
): StructuredErrorMode | undefined => {
  const modeFlags = { ...flags };
  if (!userSuppliedFlagKeys.has('output')) {
    delete modeFlags['output'];
  }
  const { mode } = deriveOutputMode(modeFlags, topoName);
  return mode === 'text' ? undefined : mode;
};

const writeStructuredError = (
  envelope: CliErrorEnvelope,
  mode: StructuredErrorMode
): void => {
  process.stderr.write(
    mode === 'json'
      ? `${JSON.stringify(envelope, null, 2)}\n`
      : `${JSON.stringify(envelope)}\n`
  );
};

/** Handle execution errors with appropriate exit codes. */
const reportError = (
  error: unknown,
  flags: Readonly<Record<string, unknown>>,
  topoName: string,
  userSuppliedFlagKeys: ReadonlySet<string>,
  grantFlags: CliCommand['grantFlags']
): number => {
  const err = error instanceof Error ? error : new Error(String(error));
  const rendering = renderPublicSurfaceError('cli', err);
  const context = collectErrorContext(err);
  const details = collectErrorDetailLines(err, grantFlags);
  const mode = structuredErrorMode(flags, topoName, userSuppliedFlagKeys);
  if (mode === undefined) {
    process.stderr.write(`Error: ${rendering.message}\n`);
    // The message usually names every issue already. Print only what it omits.
    for (const line of details) {
      if (!rendering.message.includes(line.replace(/^- /u, ''))) {
        process.stderr.write(`  ${line}\n`);
      }
    }
  } else {
    writeStructuredError(
      {
        ...(context === undefined ? {} : { context }),
        error: rendering,
        ...(details.length === 0 ? {} : { details }),
        ok: false,
      },
      mode
    );
  }
  return rendering.code;
};

const collectDisallowedAncestorOptions = (
  target: Command,
  allowedFlags: readonly CliCommand['flags'][number][]
): readonly string[] => {
  const allowedKeys = getFlagOptionKeys(allowedFlags);
  const childPath = renderCommandPath(target);
  const disallowed: string[] = [];
  let { parent } = target;

  while (parent !== null && parent.parent !== null) {
    const parentPath = renderCommandPath(parent);
    for (const option of parent.options) {
      const name = option.attributeName();
      if (
        isUserSuppliedOption(parent, name) &&
        !allowedKeys.has(name) &&
        !INHERITED_SURFACE_OPTION_KEYS.has(name)
      ) {
        disallowed.push(
          `${renderOptionName(option)} belongs to "${parentPath}" and is not supported by "${childPath}".`
        );
      }
    }
    ({ parent } = parent);
  }

  return disallowed;
};

interface BareChildFallback {
  readonly argName: string;
  readonly argValue: string;
  readonly parentCommand: CliCommand;
  readonly parentTarget: Command;
  readonly requiresParentSignal: boolean;
}

/**
 * Whether a flag the child accepts already supplies the value the child-name
 * token would stand for. In `create adapter --name hono`, `--name` fills the
 * parent's `name`, so `adapter` can only be the subcommand. Commander may store
 * the value on either command when both declare the flag. A flag only the parent
 * declares still selects the parent.
 */
const hasFallbackArgFlag = (
  target: Command,
  cmd: CliCommand,
  fallback: BareChildFallback
): boolean => {
  const argKey = toOptionKey(fallback.argName);
  const childFlags = cmd.flags.filter(
    (flag) => toOptionKey(flag.name) === argKey
  );
  return [...getFlagOptionKeys(childFlags)].some(
    (key) =>
      isUserSuppliedOption(target, key) ||
      isUserSuppliedOption(fallback.parentTarget, key)
  );
};

const maybeUseBareChildFallback = (
  target: Command,
  cmd: CliCommand,
  parsedArgs: Readonly<Record<string, unknown>>,
  fallback?: BareChildFallback | undefined
): {
  readonly command: CliCommand;
  readonly parsedArgs: Record<string, unknown>;
  readonly parsedFlags: Record<string, unknown>;
  readonly userSuppliedFlagKeys: ReadonlySet<string>;
} => {
  const hasParentOnlySignal =
    fallback !== undefined &&
    (hasUserSuppliedOptionOutside(
      fallback.parentTarget,
      target,
      ROUTING_NEUTRAL_OPTION_KEYS
    ) ||
      (hasUserSuppliedStructuredInput(fallback.parentTarget, undefined, true) &&
        !hasStructuredInputAfterCommandPath(target)));
  if (
    !fallback ||
    hasAnyPositionalValue(cmd, parsedArgs) ||
    hasFallbackArgFlag(target, cmd, fallback) ||
    hasUserSuppliedStructuredInput(target, fallback) ||
    hasUserSuppliedOptionOutside(target, fallback.parentTarget) ||
    (fallback.requiresParentSignal && !hasParentOnlySignal)
  ) {
    return {
      command: cmd,
      parsedArgs: { ...parsedArgs },
      parsedFlags: getParsedFlags(target),
      userSuppliedFlagKeys: getUserSuppliedFlagKeys(target, cmd.flags),
    };
  }

  return {
    command: fallback.parentCommand,
    parsedArgs: { [fallback.argName]: fallback.argValue },
    parsedFlags: getFallbackParsedFlags(fallback.parentTarget, target),
    userSuppliedFlagKeys: getFallbackUserSuppliedFlagKeys(
      fallback.parentTarget,
      target,
      fallback.parentCommand.flags
    ),
  };
};

/** Wire a CliCommand's action to a Commander subcommand. */
const wireAction = (
  target: Command,
  cmd: CliCommand,
  topoName: string,
  watch: WatchCommand | undefined,
  fallback?: BareChildFallback | undefined
): void => {
  target.action(async (...actionArgs: unknown[]) => {
    const actionTarget = getActionTarget(target, actionArgs);
    const parsedArgs = collectPositionalArgs(cmd, actionArgs);
    const action = maybeUseBareChildFallback(
      actionTarget,
      cmd,
      parsedArgs,
      fallback === undefined
        ? undefined
        : {
            ...fallback,
            parentTarget: actionTarget.parent ?? fallback.parentTarget,
          }
    );
    let { parsedFlags } = action;
    const userSuppliedFlagKeys = getCanonicalUserSuppliedFlagKeys(
      action.command.flags,
      action.userSuppliedFlagKeys
    );
    const report = (error: unknown) =>
      reportError(
        error,
        parsedFlags,
        topoName,
        userSuppliedFlagKeys,
        action.command.grantFlags
      );
    try {
      const disallowedAncestorOptions = collectDisallowedAncestorOptions(
        actionTarget,
        action.command.flags
      );
      if (disallowedAncestorOptions.length > 0) {
        throw new ValidationError('Unsupported option for this CLI command.', {
          context: {
            issues: disallowedAncestorOptions.map((message) => ({
              message,
              trailId: action.command.trail.id,
            })),
          },
        });
      }
      parsedFlags = applyCliFlagValueAliases(
        action.command.flags,
        action.parsedFlags,
        action.userSuppliedFlagKeys
      );
      await runCommand(
        {
          args: action.parsedArgs,
          command: action.command,
          flags: parsedFlags,
          reportError: report,
          topoName,
          userSuppliedFlagKeys,
        },
        watch
      );
    } catch (error: unknown) {
      process.exit(report(error));
    }
  });
};

/** Apply options to a Commander program. */
const applyOptions = (program: Command, options?: ToCommanderOptions): void => {
  if (options?.name) {
    program.name(options.name);
  }
  if (options?.version) {
    program.version(options.version);
  }
  if (options?.description) {
    program.description(options.description);
  }
};

const applyDefaultAction = (
  program: TrailsCommanderProgram,
  defaultAction?: DefaultActionOptions | undefined
): void => {
  if (defaultAction === undefined) {
    return;
  }

  program.setDefaultAction(() => {
    const isInteractive =
      process.stdin.isTTY === true && process.stdout.isTTY === true;
    if (defaultAction.ttyOnly === true && !isInteractive) {
      program.outputHelp();
      return;
    }
    return defaultAction.action({ isInteractive, program });
  });
};

// ---------------------------------------------------------------------------
// toCommander
// ---------------------------------------------------------------------------

/**
 * Convert CliCommand[] into a configured Commander program.
 *
 * Builds a nested command tree from each command's full ordered path.
 * Wires each command's `.action()` to call `execute()` and handle errors.
 */
const pathKey = (path: readonly string[]): string => path.join('\0');

interface CommandNodeState {
  readonly command: Command;
  cliCommand?: CliCommand | undefined;
  executable: boolean;
}

const getPathSegment = (path: readonly string[], index: number): string => {
  const segment = path[index];
  if (segment === undefined) {
    throw new Error('CLI command path contains an undefined segment');
  }
  return segment;
};

const getOrCreateCommandNode = (
  key: string,
  segment: string,
  parent: Command,
  nodes: Map<string, CommandNodeState>
): CommandNodeState => {
  const existing = nodes.get(key);
  if (existing) {
    return existing;
  }

  const command = new Command(segment);
  const state = { command, executable: false };
  nodes.set(key, state);
  parent.addCommand(command);
  return state;
};

const ensureCommandNode = (
  path: readonly string[],
  program: Command,
  nodes: Map<string, CommandNodeState>
): CommandNodeState => {
  let parent = program;
  let state: CommandNodeState | undefined;

  for (let index = 0; index < path.length; index += 1) {
    const segment = getPathSegment(path, index);
    const key = pathKey(path.slice(0, index + 1));
    state = getOrCreateCommandNode(key, segment, parent, nodes);
    parent = state.command;
  }

  if (!state) {
    throw new Error('CLI command path cannot be empty');
  }

  return state;
};

const createBareChildFallback = (
  cmd: CliCommand,
  path: readonly string[],
  parentState?: CommandNodeState | undefined
): BareChildFallback | undefined => {
  if (!parentState?.cliCommand || path.length < 2) {
    return undefined;
  }

  const [parentArg] = parentState.cliCommand.args;
  const [childArg] = cmd.args;
  const childSegment = path.at(-1);
  if (
    parentArg === undefined ||
    parentArg.required ||
    parentArg.variadic ||
    (childArg !== undefined &&
      (childArg.variadic || childArg.name !== parentArg.name)) ||
    childSegment === undefined
  ) {
    return undefined;
  }

  return {
    argName: parentArg.name,
    argValue: childSegment,
    parentCommand: parentState.cliCommand,
    parentTarget: parentState.command,
    requiresParentSignal: childArg === undefined,
  };
};

const applyCliCommand = (
  state: CommandNodeState,
  cmd: CliCommand,
  path: readonly string[],
  topoName: string,
  watch: WatchCommand | undefined,
  fallback?: BareChildFallback | undefined
): void => {
  if (state.executable) {
    throw new Error(`Duplicate CLI path: ${path.join(' ')}`);
  }

  if (cmd.description) {
    state.command.description(cmd.description);
  }
  for (const flag of cmd.flags) {
    for (const opt of buildOptions(flag, cmd.args)) {
      state.command.addOption(opt);
    }
  }
  addArgs(state.command, cmd, {
    forceOptionalFirstArg: fallback !== undefined,
  });
  wireAction(state.command, cmd, topoName, watch, fallback);
  state.cliCommand = cmd;
  state.executable = true;
};

const commandRoutes = (cmd: CliCommand) =>
  cmd.routes ?? [
    {
      kind: 'canonical' as const,
      path: cmd.path,
      source: 'derived' as const,
      target: cmd.trail.id,
    },
  ];

const commandRouteEntries = (commands: readonly CliCommand[]) =>
  commands.flatMap((cmd) =>
    commandRoutes(cmd).map((route) => ({ cmd, path: route.path }))
  );

/**
 * Convert framework-agnostic CLI commands into a Commander program.
 *
 * @example
 * ```ts
 * import { deriveCliCommands } from '@ontrails/cli';
 * import { toCommander } from '@ontrails/commander';
 *
 * const commands = deriveCliCommands(graph);
 * if (commands.isErr()) throw commands.error;
 *
 * const program = toCommander(commands.value, {
 *   name: 'demo',
 *   topoName: 'demo',
 * });
 * ```
 */
export const toCommander = (
  commands: CliCommand[],
  options?: ToCommanderOptions
): Command => {
  validateCliCommands(commands);
  const program = new TrailsCommanderProgram(commands);
  applyOptions(program, options);
  options?.configureProgram?.(program);
  const topoName = options?.topoName ?? options?.name ?? program.name();
  const nodes = new Map<string, CommandNodeState>();

  for (const { cmd, path } of commandRouteEntries(commands).toSorted((a, b) =>
    a.path.length === b.path.length
      ? a.path.join('.').localeCompare(b.path.join('.'))
      : a.path.length - b.path.length
  )) {
    const state = ensureCommandNode(path, program, nodes);
    const parentKey = pathKey(path.slice(0, -1));
    const fallback = createBareChildFallback(cmd, path, nodes.get(parentKey));
    applyCliCommand(state, cmd, path, topoName, options?.watch, fallback);
  }

  program.setTrailRootCommandCount(program.commands.length);
  registerCustomCommands(program, options?.commands);
  attachBuiltins(program, commands, options ?? {});
  options?.extendProgram?.(program, { commands });
  applyDefaultAction(program, options?.defaultAction);

  const helpGrouping = createRootHelpGrouping(commands, options?.helpGroups);
  applyRootHelpGrouping(program, helpGrouping);
  program.setHelpGrouping(helpGrouping);

  return program;
};
