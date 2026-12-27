import { Command } from 'commander';
import type { Help, ParseOptions, ParseOptionsResult, Option } from 'commander';
import { normalizeCliArgv } from '@ontrails/cli';
import type { CliCommand } from '@ontrails/cli';

import type { RootHelpGrouping } from './custom-commands.js';
import { TrailsRootHelp } from './root-help.js';

type EffectiveParseOptions = Omit<ParseOptions, 'from'> & {
  readonly from?: ParseOptions['from'] | 'eval' | undefined;
};

export const visibleOptionsFor = (command: Command): readonly Option[] => {
  const commands: Command[] = [];
  let current: Command | null = command;
  while (current !== null) {
    commands.push(current);
    current = current.parent;
  }
  return commands.toReversed().flatMap((owner) => owner.options);
};

export interface InvocationOptionMatch {
  readonly inlineValue: boolean;
  readonly option: Option;
}

const findShortOption = (
  options: readonly Option[],
  short: string
): Option | undefined => options.find((candidate) => candidate.short === short);

export const invocationOptionMatches = (
  options: readonly Option[],
  token: string
): readonly InvocationOptionMatch[] => {
  const exact = options.filter(
    (option) => token === option.long || token === option.short
  );
  if (exact.length > 0) {
    return exact.map((option) => ({ inlineValue: false, option }));
  }

  const longWithValue = options.filter(
    (option) =>
      option.long !== undefined &&
      (option.required || option.optional) &&
      token.startsWith(`${option.long}=`)
  );
  if (longWithValue.length > 0) {
    return longWithValue.map((option) => ({ inlineValue: true, option }));
  }

  if (token.length <= 2 || token[0] !== '-' || token[1] === '-') {
    return [];
  }

  const matches: InvocationOptionMatch[] = [];
  let group = token.slice(1);
  while (group.length > 0) {
    const option = findShortOption(options, `-${group[0]}`);
    if (option === undefined) {
      break;
    }
    const inlineValue =
      (option.required || option.optional) && group.length > 1;
    matches.push({ inlineValue, option });
    if (option.required || option.optional) {
      break;
    }
    group = group.slice(1);
  }
  return matches;
};

export const isNegativeNumberArg = (
  command: Command,
  token: string
): boolean => {
  if (!/^-(\d+|\d*\.\d+)(e[+-]?\d+)?$/.test(token)) {
    return false;
  }

  for (
    let current: Command | null = command;
    current !== null;
    current = current.parent
  ) {
    if (current.options.some((option) => /^-\d$/.test(option.short ?? ''))) {
      return false;
    }
  }

  return true;
};

export const optionConsumesFollowingValue = (
  command: Command,
  match: InvocationOptionMatch,
  nextToken: string | undefined
): boolean =>
  !match.inlineValue &&
  (match.option.required ||
    (match.option.optional &&
      nextToken !== undefined &&
      (!nextToken.startsWith('-') || isNegativeNumberArg(command, nextToken))));

const argvUserStart = (
  parseOptions?: EffectiveParseOptions | undefined
): number => {
  if (parseOptions?.from === 'user') {
    return 0;
  }
  if (parseOptions?.from === 'eval') {
    return 1;
  }
  if (parseOptions?.from === 'electron') {
    const electronProcess = process as NodeJS.Process & {
      readonly defaultApp?: boolean | undefined;
    };
    return electronProcess.defaultApp ? 2 : 1;
  }
  return 2;
};

const effectiveParseOptions = (
  argv: readonly string[] | undefined,
  parseOptions: ParseOptions | undefined
): EffectiveParseOptions | undefined => {
  if (
    argv === undefined &&
    parseOptions?.from === undefined &&
    process.execArgv.some((arg) =>
      ['-e', '--eval', '-p', '--print'].includes(arg)
    )
  ) {
    // Commander supports this origin internally but does not publish it in
    // ParseOptions. Preserve its one-token offset while normalizing argv.
    return { from: 'eval' };
  }
  if (
    argv === undefined &&
    parseOptions?.from === undefined &&
    process.versions['electron'] !== undefined
  ) {
    return { from: 'electron' };
  }
  return parseOptions;
};

interface TrailRouteNode {
  readonly boundedFlags: Map<string, ReadonlySet<string>>;
  readonly children: Map<string, TrailRouteNode>;
}

const commandRoutes = (command: CliCommand): readonly (readonly string[])[] =>
  command.routes?.map((route) => route.path) ?? [command.path];

const registerBoundedFlags = (
  node: TrailRouteNode,
  command: CliCommand
): void => {
  for (const flag of command.flags) {
    if (
      flag.type !== 'string[]' ||
      flag.variadic ||
      flag.choices === undefined ||
      flag.choices.length === 0
    ) {
      continue;
    }
    const choices = new Set([...flag.choices, ...(flag.olderChoices ?? [])]);
    node.boundedFlags.set(`--${flag.name}`, choices);
    if (flag.short !== undefined) {
      node.boundedFlags.set(`-${flag.short}`, choices);
    }
  }
};

const buildTrailRouteTree = (
  commands: readonly CliCommand[]
): TrailRouteNode => {
  const root: TrailRouteNode = {
    boundedFlags: new Map(),
    children: new Map(),
  };
  for (const command of commands) {
    for (const route of commandRoutes(command)) {
      let node = root;
      for (const segment of route) {
        let child = node.children.get(segment);
        if (child === undefined) {
          child = { boundedFlags: new Map(), children: new Map() };
          node.children.set(segment, child);
        }
        node = child;
      }
      registerBoundedFlags(node, command);
    }
  }
  return root;
};

const findChildCommand = (
  parent: Command,
  token: string
): Command | undefined =>
  parent.commands.find(
    (sub) => sub.name() === token || sub.aliases().includes(token)
  );

const matchBoundedChoicesForOption = (
  option: Option,
  boundedFlags: ReadonlyMap<string, ReadonlySet<string>>
): ReadonlySet<string> | undefined => {
  if (option.long !== undefined) {
    const byLong = boundedFlags.get(option.long);
    if (byLong !== undefined) {
      return byLong;
    }
  }
  if (option.short !== undefined) {
    return boundedFlags.get(option.short);
  }
  return undefined;
};

interface CustomScanState {
  activeBoundedChoices: ReadonlySet<string> | undefined;
  readonly activeBoundedFlags: Map<string, ReadonlySet<string>>;
  activeCommand: Command;
  activeTrailNode: TrailRouteNode | undefined;
  activeVariadicOption: Option | undefined;
}

const advanceOptionScan = (
  state: CustomScanState,
  finalOptionMatch: InvocationOptionMatch,
  nextToken: string | undefined
): number => {
  state.activeBoundedChoices = undefined;
  const boundedChoices = matchBoundedChoicesForOption(
    finalOptionMatch.option,
    state.activeBoundedFlags
  );
  state.activeVariadicOption =
    finalOptionMatch.option.variadic && !finalOptionMatch.inlineValue
      ? finalOptionMatch.option
      : undefined;

  if (
    optionConsumesFollowingValue(
      state.activeCommand,
      finalOptionMatch,
      nextToken
    )
  ) {
    if (
      boundedChoices !== undefined &&
      nextToken !== undefined &&
      boundedChoices.has(nextToken)
    ) {
      state.activeBoundedChoices = boundedChoices;
    }
    return 1;
  }

  if (boundedChoices !== undefined && finalOptionMatch.inlineValue) {
    state.activeBoundedChoices = boundedChoices;
  }
  return 0;
};

interface ArgvNormalizationSlice {
  readonly end: number;
  readonly start: number;
}

const toNormalizationSlice = (
  start: number | undefined,
  end: number
): ArgvNormalizationSlice | undefined =>
  start === undefined ? undefined : { end, start };

const isVariadicOptionContinuation = (
  state: CustomScanState,
  token: string
): boolean =>
  state.activeVariadicOption !== undefined &&
  (!token.startsWith('-') || isNegativeNumberArg(state.activeCommand, token));

const mergeChildBoundedFlags = (
  state: CustomScanState,
  matchedChild: Command,
  nextTrailNode: TrailRouteNode
): void => {
  state.activeCommand = matchedChild;
  state.activeTrailNode = nextTrailNode;
  for (const [key, choices] of nextTrailNode.boundedFlags) {
    state.activeBoundedFlags.set(key, choices);
  }
};

const resolveNormalizationSlice = (
  program: Command,
  trailRoot: TrailRouteNode,
  userArgv: readonly string[]
): ArgvNormalizationSlice | undefined => {
  const state: CustomScanState = {
    activeBoundedChoices: undefined,
    activeBoundedFlags: new Map(trailRoot.boundedFlags),
    activeCommand: program,
    activeTrailNode: trailRoot,
    activeVariadicOption: undefined,
  };
  let trailStart: number | undefined;

  for (let index = 0; index < userArgv.length; index += 1) {
    const token = userArgv[index];
    if (token === undefined) {
      continue;
    }
    if (token === '--') {
      return toNormalizationSlice(trailStart, index);
    }
    if (isVariadicOptionContinuation(state, token)) {
      continue;
    }
    state.activeVariadicOption = undefined;

    const finalOptionMatch = invocationOptionMatches(
      visibleOptionsFor(state.activeCommand),
      token
    ).at(-1);
    if (finalOptionMatch !== undefined) {
      index += advanceOptionScan(state, finalOptionMatch, userArgv[index + 1]);
      continue;
    }

    if (token.length > 1 && token.startsWith('-')) {
      // Unrecognized flag: Commander switches to unknown args and stops
      // matching child commands at this level.
      return toNormalizationSlice(trailStart, userArgv.length);
    }

    const matchedChild = findChildCommand(state.activeCommand, token);
    if (matchedChild !== undefined) {
      state.activeBoundedChoices = undefined;
      const nextTrailNode = state.activeTrailNode?.children.get(token);
      if (nextTrailNode === undefined) {
        return toNormalizationSlice(trailStart, index);
      }

      trailStart ??= index;
      mergeChildBoundedFlags(state, matchedChild, nextTrailNode);
      if (state.activeCommand.commands.length === 0) {
        return { end: userArgv.length, start: trailStart };
      }
      continue;
    }

    if (state.activeBoundedChoices?.has(token)) {
      continue;
    }

    state.activeBoundedChoices = undefined;
    if (state.activeCommand === program) {
      return undefined;
    }
    return toNormalizationSlice(trailStart, userArgv.length);
  }

  return toNormalizationSlice(trailStart, userArgv.length);
};

/**
 * A reader such as `head` may close the pipe before the output ends. That is
 * not a command failure, so let the command finish quietly.
 */
const ignoreClosedStdout = (error: Error & { readonly code?: string }) => {
  if (error.code !== 'EPIPE' && process.stdout.listenerCount('error') === 1) {
    throw error;
  }
};

const tolerateClosedStdout = (): void => {
  if (!process.stdout.listeners('error').includes(ignoreClosedStdout)) {
    process.stdout.on('error', ignoreClosedStdout);
  }
};

export class TrailsCommanderProgram extends Command {
  readonly #commands: readonly CliCommand[];
  readonly #trailTree: TrailRouteNode;
  #defaultAction?: (() => void | Promise<void>) | undefined;
  #helpGrouping?: RootHelpGrouping | undefined;
  #trailRootCommandCount = 0;

  constructor(commands: readonly CliCommand[]) {
    super();
    this.#commands = commands;
    this.#trailTree = buildTrailRouteTree(commands);
  }

  setTrailRootCommandCount(count: number): void {
    this.#trailRootCommandCount = count;
  }

  setHelpGrouping(grouping: RootHelpGrouping | undefined): void {
    this.#helpGrouping = grouping;
  }

  setDefaultAction(action: () => void | Promise<void>): void {
    this.#defaultAction = action;
  }

  override createHelp(): Help {
    const hasCustomRootCommands =
      this.commands.length !== this.#trailRootCommandCount;
    const hasCustomHelpGroups =
      this.#helpGrouping !== undefined ||
      this.commands.some((sub) => sub.helpGroup().length > 0);
    const shouldOrganize = hasCustomRootCommands || hasCustomHelpGroups;
    return Object.assign(
      new TrailsRootHelp(this, this.#helpGrouping, shouldOrganize),
      this.configureHelp()
    );
  }

  override parseOptions(argv: string[]): ParseOptionsResult {
    const runDefault = this.#defaultAction;
    if (runDefault === undefined) {
      return super.parseOptions(argv);
    }

    // Commander 14 routes typos and infers help differently when a root
    // action exists. It has no public reset for action(), so limit the
    // handler to the bare parse and release it before rendering any help.
    const root = this as this & { _actionHandler: unknown };
    root._actionHandler = null;
    const parsed = super.parseOptions(argv);
    if (parsed.operands.length === 0 && parsed.unknown.length === 0) {
      this.action(() => {
        root._actionHandler = null;
        return runDefault();
      });
    }
    return parsed;
  }

  #normalizeArgv(
    argv: readonly string[] | undefined,
    parseOptions: EffectiveParseOptions | undefined
  ): readonly string[] {
    const input = argv ?? process.argv;
    const start = argvUserStart(parseOptions);
    const prefix = input.slice(0, start);
    const userArgv = input.slice(start);
    const slice = resolveNormalizationSlice(this, this.#trailTree, userArgv);
    if (slice === undefined) {
      return [...input];
    }
    return [
      ...prefix,
      ...userArgv.slice(0, slice.start),
      ...normalizeCliArgv(
        this.#commands,
        userArgv.slice(slice.start, slice.end)
      ),
      ...userArgv.slice(slice.end),
    ];
  }

  override parse(argv?: readonly string[], parseOptions?: ParseOptions): this {
    tolerateClosedStdout();
    const options = effectiveParseOptions(argv, parseOptions);
    const normalized = this.#normalizeArgv(argv, options);
    return super.parse(normalized, options as ParseOptions | undefined);
  }

  override parseAsync(
    argv?: readonly string[],
    parseOptions?: ParseOptions
  ): Promise<this> {
    tolerateClosedStdout();
    const options = effectiveParseOptions(argv, parseOptions);
    const normalized = this.#normalizeArgv(argv, options);
    return super.parseAsync(normalized, options as ParseOptions | undefined);
  }
}
