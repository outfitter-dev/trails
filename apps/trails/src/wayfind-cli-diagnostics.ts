import { deriveFlags, outputModePreset } from '@ontrails/cli';
import type { CliFlag } from '@ontrails/cli';
import {
  AmbiguousError,
  ValidationError,
  isPlainObject,
  redactErrorContext,
  renderPublicSurfaceError,
} from '@ontrails/core';
import { wayfinderEntityKindSchema } from '@ontrails/topography';
import type {
  WayfinderEntityKind,
  WayfinderInclude,
  WayfinderIntent,
  WayfinderSourceMode,
  WayfinderView,
} from '@ontrails/topography';
import type { z } from 'zod';

import { usesStructuredCliOutput } from './run-regrade-progress.js';

/** Derive the public CLI flags for `trails wayfind` from its input schema. */
export const deriveWayfindCliFlags = (
  inputSchema: z.ZodType
): readonly CliFlag[] => [...deriveFlags(inputSchema), ...outputModePreset()];

export interface WayfindAmbiguityCommandInput {
  readonly adapter?: string | undefined;
  readonly app?: string | undefined;
  readonly contract?: boolean | undefined;
  readonly deps?: boolean | undefined;
  readonly depth?: number | undefined;
  readonly describe?: boolean | undefined;
  readonly entities?: boolean | undefined;
  readonly errors?: boolean | undefined;
  readonly impact?: boolean | undefined;
  readonly include?: readonly WayfinderInclude[] | undefined;
  readonly intent?: WayfinderIntent | undefined;
  readonly limit?: number | undefined;
  readonly map?: boolean | undefined;
  readonly resources?: boolean | undefined;
  readonly rootDir?: string | undefined;
  readonly signals?: boolean | undefined;
  readonly source?: WayfinderSourceMode | undefined;
  readonly surfaces?: boolean | undefined;
  readonly target?: string | undefined;
  readonly trailheads?: boolean | undefined;
  readonly trails?: boolean | undefined;
  readonly view?: WayfinderView | undefined;
}

export interface ResolveWayfindTargetKindsInput {
  readonly app?: string | undefined;
  readonly rootDir?: string | undefined;
  readonly target: string;
}

export type ResolveWayfindTargetKinds = (
  input: ResolveWayfindTargetKindsInput
) => Promise<readonly WayfinderEntityKind[] | undefined>;

export interface WayfindCliDiagnostic {
  readonly error: ValidationError;
  readonly exitCode: number;
  readonly output: string;
}

const SAFE_CLI_TOKEN = /^[A-Za-z0-9_./:@%+=,-]+$/;
const WAYFIND_CHILD_SUBCOMMANDS = new Set(['diff', 'file', 'pattern', 'query']);
const WAYFIND_POPULATION_BOOLEAN_FLAGS = new Set([
  '--entities',
  '--errors',
  '--resources',
  '--signals',
  '--surfaces',
  '--trailheads',
  '--trails',
]);
const WAYFIND_SAFE_FORWARD_FLAGS = new Set(['--app', '--limit', '--root-dir']);
const WAYFIND_VALID_INTENTS = new Set(['destroy', 'read', 'write']);

/** Quote a CLI argument only when shell-significant characters appear. */
export const quoteCliToken = (value: string): string => {
  if (value.length > 0 && SAFE_CLI_TOKEN.test(value)) {
    return value;
  }
  return `'${value.replaceAll("'", "'\\''")}'`;
};

const formatTargetArgs = (target: string): readonly string[] => {
  const quoted = quoteCliToken(target);
  return WAYFIND_CHILD_SUBCOMMANDS.has(target)
    ? ['--target', quoted]
    : [quoted];
};

const targetLooksLikeVersionedId = (target: string): boolean =>
  /@\d+$/.test(target);

const readAmbiguousKinds = (
  error: AmbiguousError
): readonly WayfinderEntityKind[] => {
  const rawKinds = error.context?.['kinds'];
  if (!Array.isArray(rawKinds)) {
    return [];
  }
  const parsed: WayfinderEntityKind[] = [];
  for (const item of rawKinds) {
    const result = wayfinderEntityKindSchema.safeParse(item);
    if (result.success) {
      parsed.push(result.data);
    }
  }
  return [...new Set(parsed)].toSorted();
};

const pushViewOrRelationFlags = (
  tokens: string[],
  input: WayfindAmbiguityCommandInput
): void => {
  if (input.deps) {
    tokens.push('--deps');
  } else if (input.impact) {
    tokens.push('--impact');
  }
  if (input.contract) {
    tokens.push('--contract');
  } else if (input.describe) {
    tokens.push('--describe');
  } else if (input.map) {
    tokens.push('--map');
  } else if (input.view !== undefined && input.view !== 'list') {
    tokens.push('--view', input.view);
  }
  if (
    (input.deps || input.impact) &&
    input.depth !== undefined &&
    input.depth !== 2
  ) {
    tokens.push('--depth', String(input.depth));
  }
};

const pushPopulationModifierFlags = (
  tokens: string[],
  input: WayfindAmbiguityCommandInput
): void => {
  const booleans: readonly (readonly [boolean | undefined, string])[] = [
    [input.entities, '--entities'],
    [input.errors, '--errors'],
    [input.resources, '--resources'],
    [input.signals, '--signals'],
    [input.surfaces, '--surfaces'],
    [input.trailheads, '--trailheads'],
    [input.trails, '--trails'],
  ];
  for (const [enabled, flag] of booleans) {
    if (enabled) {
      tokens.push(flag);
    }
  }
  if (input.intent !== undefined) {
    tokens.push('--intent', input.intent);
  }
  if (input.adapter !== undefined) {
    tokens.push('--adapter', quoteCliToken(input.adapter));
  }
};

/** Build exact runnable `trails wayfind` commands for each ambiguous kind. */
export const buildWayfindDisambiguationExamples = (
  input: WayfindAmbiguityCommandInput,
  kinds: readonly WayfinderEntityKind[]
): readonly string[] => {
  const { target } = input;
  if (target === undefined || kinds.length === 0) {
    return [];
  }
  return kinds.map((kind) => {
    const tokens = [
      'trails',
      'wayfind',
      ...formatTargetArgs(target),
      '--kind',
      kind,
    ];
    pushViewOrRelationFlags(tokens, input);
    pushPopulationModifierFlags(tokens, input);
    for (const includeValue of input.include ?? []) {
      tokens.push('--include', includeValue);
    }
    if (input.source !== undefined && input.source !== 'locked') {
      tokens.push('--source', input.source);
    }
    if (input.limit !== undefined && input.limit !== 100) {
      tokens.push('--limit', String(input.limit));
    }
    if (input.app !== undefined) {
      tokens.push('--app', quoteCliToken(input.app));
    }
    if (input.rootDir !== undefined) {
      tokens.push('--root-dir', quoteCliToken(input.rootDir));
    }
    return tokens.join(' ');
  });
};

/** Enrich a Wayfinder ambiguity error with accepted CLI flag and runnable examples. */
export const enrichWayfindAmbiguousError = (
  error: AmbiguousError,
  input: WayfindAmbiguityCommandInput
): AmbiguousError => {
  const kinds = readAmbiguousKinds(error);
  const rawId = error.context?.['id'];
  const id = typeof rawId === 'string' ? rawId : (input.target ?? '');
  if (kinds.length === 0 || id.length === 0) {
    return error;
  }
  const examples = buildWayfindDisambiguationExamples(
    { ...input, target: input.target ?? id },
    kinds
  );
  const examplesSentence =
    examples.length === 0 ? '' : ` Examples: ${examples.join('; ')}`;
  const message = `Wayfinder id "${id}" matched multiple entity kinds: ${kinds.join(', ')}. Pass \`--kind <kind>\` (field \`kind\`) to disambiguate.${examplesSentence}`;
  return new AmbiguousError(message, {
    cause: error,
    context: {
      ...error.context,
      examples,
      id,
      kinds,
      selectorField: 'kind',
      selectorFlag: '--kind',
    },
  });
};

const isVersionFlagToken = (token: string): boolean =>
  token === '--versions' || token.startsWith('--versions=');

/** Collect option names that take a non-boolean value for CLI scanning. */
export const collectCliValueFlags = (
  flags: readonly CliFlag[]
): ReadonlySet<string> => {
  const names = new Set<string>([
    '--input',
    '--input-json',
    '--output',
    '--permit',
    '--token',
    '-o',
  ]);
  for (const flag of flags) {
    if (flag.type !== 'boolean') {
      names.add(`--${flag.name}`);
      if (flag.short !== undefined) {
        names.add(`-${flag.short}`);
      }
    }
  }
  return names;
};

interface ExtractedWayfindFlagsState {
  app: string | undefined;
  childSubcommand: string | undefined;
  flagTarget: string | undefined;
  readonly forwardedPairs: string[];
  foundVersionFlag: string | undefined;
  hasAppFlag: boolean;
  hasHelpFlag: boolean;
  hasRootDirFlag: boolean;
  jsonKind: WayfinderEntityKind | undefined;
  jsonTarget: string | undefined;
  readonly kindPairs: string[];
  readonly populationBooleans: string[];
  readonly populationPairs: string[];
  positionalTarget: string | undefined;
  rootDir: string | undefined;
}

const recordJsonInputHints = (
  state: ExtractedWayfindFlagsState,
  rawJson: string
): void => {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!isPlainObject(parsed)) {
      return;
    }
    const { app, kind, rootDir, target } = parsed;
    if (typeof target === 'string' && target.length > 0) {
      state.jsonTarget ??= target;
    }
    if (typeof app === 'string' && app.length > 0) {
      state.app ??= app;
    }
    if (typeof rootDir === 'string' && rootDir.length > 0) {
      state.rootDir ??= rootDir;
    }
    const parsedKind = wayfinderEntityKindSchema.safeParse(kind);
    if (parsedKind.success) {
      state.jsonKind ??= parsedKind.data;
    }
  } catch {
    // Let normal input validation diagnose malformed inline JSON on execution.
  }
};

const formatFlagPair = (
  flagName: string,
  flagValue: string,
  inline: boolean,
  quote = false
): readonly string[] => {
  const rendered = quote ? quoteCliToken(flagValue) : flagValue;
  return inline ? [`${flagName}=${rendered}`] : [flagName, rendered];
};

const recordSafeFlagValue = (
  state: ExtractedWayfindFlagsState,
  flagName: string,
  flagValue: string,
  inline: boolean
): void => {
  if (flagName === '--target') {
    state.flagTarget = flagValue;
    return;
  }
  if (flagName === '--input-json') {
    recordJsonInputHints(state, flagValue);
    return;
  }
  if (
    flagName === '--kind' &&
    wayfinderEntityKindSchema.safeParse(flagValue).success
  ) {
    state.kindPairs.push(...formatFlagPair('--kind', flagValue, inline));
    return;
  }
  if (flagName === '--intent' && WAYFIND_VALID_INTENTS.has(flagValue)) {
    state.populationPairs.push(
      ...formatFlagPair('--intent', flagValue, inline)
    );
    return;
  }
  if (flagName === '--adapter') {
    state.populationPairs.push(
      ...formatFlagPair('--adapter', flagValue, inline, true)
    );
    return;
  }
  if (flagName === '--app') {
    state.app = flagValue;
    state.hasAppFlag = true;
  }
  if (flagName === '--root-dir') {
    state.rootDir = flagValue;
    state.hasRootDirFlag = true;
  }
  if (WAYFIND_SAFE_FORWARD_FLAGS.has(flagName)) {
    state.forwardedPairs.push(
      ...formatFlagPair(flagName, flagValue, inline, true)
    );
  }
};

const extractOptionAt = (
  state: ExtractedWayfindFlagsState,
  wayfindArgs: readonly string[],
  index: number,
  valueFlags: ReadonlySet<string>
): number => {
  const token = wayfindArgs[index];
  if (token === undefined) {
    return index;
  }
  const eqIndex = token.indexOf('=');
  if (eqIndex !== -1) {
    recordSafeFlagValue(
      state,
      token.slice(0, eqIndex),
      token.slice(eqIndex + 1),
      true
    );
    return index;
  }
  if (WAYFIND_POPULATION_BOOLEAN_FLAGS.has(token)) {
    state.populationBooleans.push(token);
    return index;
  }
  const nextToken = wayfindArgs[index + 1];
  if (
    valueFlags.has(token) &&
    nextToken !== undefined &&
    !isVersionFlagToken(nextToken) &&
    nextToken !== '--'
  ) {
    recordSafeFlagValue(state, token, nextToken, false);
    return index + 1;
  }
  return index;
};

const extractWayfindReplacementTargetAndFlags = (
  wayfindArgs: readonly string[],
  valueFlags: ReadonlySet<string>
): ExtractedWayfindFlagsState => {
  const state: ExtractedWayfindFlagsState = {
    app: undefined,
    childSubcommand: undefined,
    flagTarget: undefined,
    forwardedPairs: [],
    foundVersionFlag: undefined,
    hasAppFlag: false,
    hasHelpFlag: false,
    hasRootDirFlag: false,
    jsonKind: undefined,
    jsonTarget: undefined,
    kindPairs: [],
    populationBooleans: [],
    populationPairs: [],
    positionalTarget: undefined,
    rootDir: undefined,
  };

  for (let index = 0; index < wayfindArgs.length; index += 1) {
    const token = wayfindArgs[index];
    if (token === undefined || token === '--') {
      break;
    }
    if (token === '--help' || token === '-h') {
      state.hasHelpFlag = true;
      continue;
    }
    if (isVersionFlagToken(token)) {
      state.foundVersionFlag ??= token;
      continue;
    }
    if (token.startsWith('-')) {
      index = extractOptionAt(state, wayfindArgs, index, valueFlags);
      continue;
    }
    if (
      state.childSubcommand === undefined &&
      state.positionalTarget === undefined &&
      WAYFIND_CHILD_SUBCOMMANDS.has(token)
    ) {
      state.childSubcommand = token;
      continue;
    }
    state.positionalTarget ??= token;
  }

  return state;
};

const targetLooksLikeNonId = (target: string): boolean =>
  target.includes('/') ||
  target.includes('*') ||
  target.includes('?') ||
  /\.[cm]?[jt]sx?$/.test(target);

const effectiveForwardedPairs = (
  parsed: ExtractedWayfindFlagsState
): readonly string[] => {
  const extra: string[] = [];
  if (parsed.app !== undefined && !parsed.hasAppFlag) {
    extra.push('--app', quoteCliToken(parsed.app));
  }
  if (parsed.rootDir !== undefined && !parsed.hasRootDirFlag) {
    extra.push('--root-dir', quoteCliToken(parsed.rootDir));
  }
  return [...parsed.forwardedPairs, ...extra];
};

const buildVersionTargetCommand = (
  parsed: ExtractedWayfindFlagsState,
  target: string,
  kindArgs: readonly string[]
): string =>
  [
    'trails',
    'wayfind',
    ...formatTargetArgs(target),
    '--include',
    'versions',
    ...kindArgs,
    ...effectiveForwardedPairs(parsed),
  ].join(' ');

const buildVersionPopulationCommand = (
  parsed: ExtractedWayfindFlagsState
): string => {
  const populationSelectors =
    parsed.populationBooleans.length > 0
      ? [...new Set(parsed.populationBooleans)]
      : ['--trails'];
  return [
    'trails',
    'wayfind',
    ...populationSelectors,
    '--include',
    'versions',
    ...parsed.populationPairs,
    ...effectiveForwardedPairs(parsed),
  ].join(' ');
};

const ROOT_VALUE_FLAGS = new Set([
  '--input',
  '--input-json',
  '--output',
  '--permit',
  '--token',
  '-o',
]);

const findRootSubcommandIndex = (preDashArgs: readonly string[]): number => {
  for (let index = 0; index < preDashArgs.length; index += 1) {
    const token = preDashArgs[index];
    if (token === undefined) {
      continue;
    }
    if (token.startsWith('-')) {
      if (
        !token.includes('=') &&
        ROOT_VALUE_FLAGS.has(token) &&
        index + 1 < preDashArgs.length
      ) {
        index += 1;
      }
      continue;
    }
    return index;
  }
  return -1;
};

const explicitVersionKindArgs = (
  parsed: ExtractedWayfindFlagsState
): readonly string[] | undefined => {
  if (parsed.kindPairs.length > 0) {
    return parsed.kindPairs;
  }
  if (parsed.jsonKind !== undefined) {
    return ['--kind', parsed.jsonKind];
  }
  return undefined;
};

const buildVersionDiagnosticExamples = async (
  parsed: ExtractedWayfindFlagsState,
  resolveTargetKinds: ResolveWayfindTargetKinds | undefined
): Promise<readonly string[]> => {
  const target =
    parsed.flagTarget ?? parsed.positionalTarget ?? parsed.jsonTarget;
  const useTarget =
    target !== undefined &&
    parsed.childSubcommand === undefined &&
    !targetLooksLikeNonId(target);
  if (!useTarget) {
    return [buildVersionPopulationCommand(parsed)];
  }
  const explicitKind = explicitVersionKindArgs(parsed);
  if (explicitKind !== undefined) {
    return [buildVersionTargetCommand(parsed, target, explicitKind)];
  }
  if (targetLooksLikeVersionedId(target) || resolveTargetKinds === undefined) {
    return [buildVersionTargetCommand(parsed, target, [])];
  }
  let matchedKinds: readonly WayfinderEntityKind[] | undefined;
  try {
    matchedKinds = await resolveTargetKinds({
      app: parsed.app,
      rootDir: parsed.rootDir,
      target,
    });
  } catch {
    matchedKinds = undefined;
  }
  if (matchedKinds === undefined) {
    return [buildVersionTargetCommand(parsed, target, [])];
  }
  if (matchedKinds.length === 0) {
    return [buildVersionPopulationCommand(parsed)];
  }
  if (matchedKinds.includes('trail')) {
    return [
      buildVersionTargetCommand(
        parsed,
        target,
        matchedKinds.length > 1 ? ['--kind', 'trail'] : []
      ),
    ];
  }
  if (matchedKinds.includes('version')) {
    return [
      buildVersionTargetCommand(
        parsed,
        target,
        matchedKinds.length > 1 ? ['--kind', 'version'] : []
      ),
    ];
  }
  if (matchedKinds.length === 1) {
    return [buildVersionTargetCommand(parsed, target, [])];
  }
  return matchedKinds.map((kind) =>
    buildVersionTargetCommand(parsed, target, ['--kind', kind])
  );
};

/**
 * Intercept unsupported `--versions` on `trails wayfind` before Commander prints a
 * misleading `(Did you mean --version?)` hint, coaching callers to accepted grammar.
 */
export const getWayfindVersionFlagDiagnostic = async (
  argv: readonly string[],
  wayfindFlags: readonly CliFlag[] | (() => readonly CliFlag[]),
  env: Readonly<Record<string, string | undefined>> = process.env,
  resolveTargetKinds?: ResolveWayfindTargetKinds
): Promise<WayfindCliDiagnostic | null> => {
  const args = argv.slice(2);
  const optionTerminator = args.indexOf('--');
  const preDashArgs =
    optionTerminator === -1 ? args : args.slice(0, optionTerminator);
  const subcommandIndex = findRootSubcommandIndex(preDashArgs);
  if (subcommandIndex === -1 || preDashArgs[subcommandIndex] !== 'wayfind') {
    return null;
  }
  if (
    preDashArgs
      .slice(0, subcommandIndex)
      .some(
        (token) =>
          token === '--help' ||
          token === '-h' ||
          token === '--version' ||
          token === '-V'
      )
  ) {
    return null;
  }
  const wayfindArgs = args.slice(subcommandIndex + 1);
  if (!wayfindArgs.some(isVersionFlagToken)) {
    return null;
  }
  const resolvedFlags =
    typeof wayfindFlags === 'function' ? wayfindFlags() : wayfindFlags;
  const parsed = extractWayfindReplacementTargetAndFlags(
    wayfindArgs,
    collectCliValueFlags(resolvedFlags)
  );
  if (parsed.hasHelpFlag || parsed.foundVersionFlag === undefined) {
    return null;
  }

  const examples = await buildVersionDiagnosticExamples(
    parsed,
    resolveTargetKinds
  );
  const examplesSentence =
    examples.length === 1
      ? `Example: ${examples[0]}`
      : `Examples: ${examples.join('; ')}`;
  const message = `Unknown option '${parsed.foundVersionFlag}' on \`trails wayfind\`. Use \`--include versions\` (field \`include\`) for bounded version facts or \`<trail-id>@<version>\` for direct version lookup. ${examplesSentence}`;
  const error = new ValidationError(message, {
    context: {
      examples,
      invalidOption: parsed.foundVersionFlag,
      selectorField: 'include',
      selectorFlag: '--include',
      selectorValue: 'versions',
      versionTargetSyntax: '<trail-id>@<version>',
    },
  });
  const rendering = renderPublicSurfaceError('cli', error);
  const structured = usesStructuredCliOutput(argv, env);
  const context = redactErrorContext(error.context);
  const output = structured
    ? `${JSON.stringify({ ok: false, ...(context === undefined ? {} : { context }), error: rendering })}\n`
    : `Error: ${rendering.message}\n`;
  return {
    error,
    exitCode: rendering.code,
    output,
  };
};
