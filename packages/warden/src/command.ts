import { existsSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import {
  deriveCliFlagValueAliases,
  findAppModule,
  findAppModuleCandidates,
} from '@ontrails/cli';
import type {
  CliFlagValueAlias,
  CliFlagValueAliasDeclaration,
} from '@ontrails/cli';
import type { Topo } from '@ontrails/core';
import {
  AmbiguousError,
  deriveTrailsDir,
  NotFoundError,
  resolveTrailsOverlays,
  ValidationError,
} from '@ontrails/core';
import type { TopoGraphOverlayRegistration } from '@ontrails/topography';
import {
  findTrailsConfigPaths,
  loadTrailsConfigValue,
  resolveTrailsProjectRoot,
} from '@ontrails/config';
import type { ResolvedTrailsWorkspaceApp } from '@ontrails/config';
import {
  findNestedTrailsProjectRoot,
  readTrailsProjectIdentity,
} from '@ontrails/config/workspace';

import type {
  WardenConfigInput,
  WardenConfigLayer,
  WardenDepth,
  WardenDraftsMode,
  WardenFailOn,
  WardenFormat,
  WardenScope,
  WardenLockMode,
} from './config.js';
import {
  resolveWardenConfig,
  wardenDepthValues,
  wardenDraftsValues,
  wardenFailOnValues,
  wardenFormatValues,
  wardenLockValues,
} from './config.js';
import type {
  WardenReport,
  WardenRunOptions,
  WardenSourceWriter,
  WardenTopoTarget,
} from './cli.js';
import { assertAppModuleOpensNoCli } from './app-module.js';
import { runWarden } from './cli.js';
import {
  formatGitHubAnnotations,
  formatJson,
  formatSummary,
} from './formatters.js';
import type { WardenDiagnostic, WardenSeverity } from './rules/types.js';

type EnvRecord = Record<string, string | undefined>;

interface MutableWardenConfigLayer {
  apps?: string[] | undefined;
  depth?: WardenDepth | undefined;
  drafts?: WardenDraftsMode | undefined;
  failOn?: WardenFailOn | undefined;
  format?: WardenFormat | undefined;
  scope?: WardenScope | undefined;
  lock?: WardenLockMode | undefined;
  noLockMutation?: boolean | undefined;
}

const diagnostic = ({
  filePath = '<warden-cli>',
  message,
  rule = 'warden-cli',
  severity = 'error',
}: {
  readonly filePath?: string | undefined;
  readonly message: string;
  readonly rule?: string | undefined;
  readonly severity?: WardenSeverity | undefined;
}): WardenDiagnostic => ({
  filePath,
  line: 1,
  message,
  rule,
  severity,
});

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const cleanUndefined = <T extends Record<string, unknown>>(
  value: T
): Partial<T> =>
  Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined)
  ) as Partial<T>;

const splitApps = (value: string): readonly string[] =>
  value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

const splitCommaDelimitedValues = (value: string): readonly string[] =>
  value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

const isAllowedValue = <T extends string>(
  value: string,
  allowed: readonly T[]
): value is T => allowed.includes(value as T);

interface EnumReadOptions<T extends string> {
  readonly allowed: readonly T[];
  readonly diagnostics: WardenDiagnostic[];
  readonly flag: string;
  readonly value: string | undefined;
}

const readEnumValue = <T extends string>({
  allowed,
  diagnostics,
  flag,
  value,
}: EnumReadOptions<T>): T | undefined => {
  if (value !== undefined && isAllowedValue(value, allowed)) {
    return value;
  }
  diagnostics.push(
    diagnostic({
      message: `Invalid ${flag} value "${value ?? ''}". Expected one of: ${allowed.join(', ')}.`,
    })
  );
  return undefined;
};

/**
 * Config overrides, run options, and problems read from Warden command line
 * arguments.
 */
export interface ParsedWardenCommand {
  readonly adapterCheck: boolean;
  readonly ci: boolean;
  readonly cli: WardenConfigLayer;
  readonly configPath?: string | undefined;
  readonly diagnostics: readonly WardenDiagnostic[];
  readonly fix: boolean;
  readonly prePush: boolean;
  readonly rootDir?: string | undefined;
}

const createEmptyParsedCommand = (message: string): ParsedWardenCommand => ({
  adapterCheck: false,
  ci: false,
  cli: {},
  diagnostics: [diagnostic({ message })],
  fix: false,
  prePush: false,
});

const tokenValue = (token: {
  readonly value?: string | boolean | undefined;
}): string | undefined =>
  typeof token.value === 'string' ? token.value : undefined;

interface CommandParserState {
  adapterCheck?: boolean | undefined;
  readonly apps: string[];
  readonly diagnostics: WardenDiagnostic[];
  readonly cli: MutableWardenConfigLayer;
  configPath?: string | undefined;
  fix?: boolean | undefined;
  rootDir?: string | undefined;
}

type AliasConfigKey = 'drafts' | 'format' | 'lock';

interface WardenAliasSpec {
  readonly aliases: CliFlagValueAliasDeclaration;
  readonly choices: readonly string[];
  readonly configKey: AliasConfigKey;
  readonly flagName: string;
}

interface WardenValueAliasTarget {
  readonly alias: CliFlagValueAlias;
  readonly configKey: AliasConfigKey;
}

const wardenAliasSpecs: readonly WardenAliasSpec[] = [
  {
    aliases: true,
    choices: wardenFormatValues,
    configKey: 'format',
    flagName: 'format',
  },
  {
    aliases: {
      cached: 'cached',
      refresh: 'refresh',
      skip: 'skip-lock',
    },
    choices: wardenLockValues,
    configKey: 'lock',
    flagName: 'lock',
  },
  {
    aliases: {
      exclude: 'exclude-drafts',
      include: 'include-drafts',
      only: 'only-drafts',
    },
    choices: wardenDraftsValues,
    configKey: 'drafts',
    flagName: 'drafts',
  },
];

const wardenValueAliasTargets: readonly WardenValueAliasTarget[] =
  wardenAliasSpecs.flatMap((spec) =>
    (
      deriveCliFlagValueAliases({
        aliases: spec.aliases,
        choices: spec.choices,
        flagName: spec.flagName,
      }) ?? []
    ).map((alias) => ({
      alias,
      configKey: spec.configKey,
    }))
  );

const wardenValueAliasTargetByName = new Map(
  wardenValueAliasTargets.map((target) => [target.alias.name, target])
);

const valueAliasParseOptions = Object.fromEntries(
  wardenValueAliasTargets.map((target) => [
    target.alias.name,
    { type: 'boolean' as const },
  ])
);

const parseTokens = (
  args: readonly string[]
): ReturnType<typeof parseArgs> | { readonly error: string } => {
  try {
    return parseArgs({
      allowPositionals: false,
      args: [...args],
      options: {
        'adapter-check': { type: 'boolean' },
        apps: { multiple: true, short: 'a', type: 'string' },
        ci: { type: 'boolean' },
        'config-path': { type: 'string' },
        depth: { type: 'string' },
        drafts: { type: 'string' },
        'fail-on': { type: 'string' },
        fix: { type: 'boolean' },
        format: { type: 'string' },
        lock: { type: 'string' },
        'no-lock-mutation': { type: 'boolean' },
        'pre-push': { type: 'boolean' },
        'root-dir': { type: 'string' },
        'scope-exclude': { multiple: true, type: 'string' },
        strict: { type: 'boolean' },
        ...valueAliasParseOptions,
      },
      strict: true,
      tokens: true,
    });
  } catch (error) {
    return { error: errorMessage(error) };
  }
};

const isParseError = (
  value: ReturnType<typeof parseArgs> | { readonly error: string }
): value is { readonly error: string } => 'error' in value;

const applyPresetToken = (
  token: NonNullable<ReturnType<typeof parseArgs>['tokens']>[number],
  cli: MutableWardenConfigLayer
): { readonly ci: boolean; readonly prePush: boolean } => {
  if (token.kind !== 'option') {
    return { ci: false, prePush: false };
  }
  if (token.name === 'pre-push') {
    Object.assign(cli, {
      depth: 'project',
      failOn: 'error',
      lock: 'cached',
    } satisfies WardenConfigLayer);
    return { ci: false, prePush: true };
  }
  if (token.name === 'ci') {
    Object.assign(cli, {
      depth: 'all',
      failOn: 'error',
      format: 'github',
      lock: 'auto',
      noLockMutation: true,
    } satisfies WardenConfigLayer);
    return { ci: true, prePush: false };
  }
  return { ci: false, prePush: false };
};

const applyAliasOption = (name: string, state: CommandParserState): boolean => {
  const target = wardenValueAliasTargetByName.get(name);
  if (target === undefined) {
    return false;
  }
  if (target.configKey === 'format') {
    state.cli.format = target.alias.value as WardenFormat;
  } else if (target.configKey === 'lock') {
    state.cli.lock = target.alias.value as WardenLockMode;
  } else {
    state.cli.drafts = target.alias.value as WardenDraftsMode;
  }
  return true;
};

const applyEnumOption = (
  name: string,
  value: string | undefined,
  state: CommandParserState
): boolean => {
  if (name === 'depth') {
    state.cli.depth = readEnumValue<WardenDepth>({
      allowed: wardenDepthValues,
      diagnostics: state.diagnostics,
      flag: '--depth',
      value,
    });
    return true;
  }
  if (name === 'drafts') {
    state.cli.drafts = readEnumValue<WardenDraftsMode>({
      allowed: wardenDraftsValues,
      diagnostics: state.diagnostics,
      flag: '--drafts',
      value,
    });
    return true;
  }
  if (name === 'fail-on') {
    state.cli.failOn = readEnumValue<WardenFailOn>({
      allowed: wardenFailOnValues,
      diagnostics: state.diagnostics,
      flag: '--fail-on',
      value,
    });
    return true;
  }
  if (name === 'format') {
    state.cli.format = readEnumValue<WardenFormat>({
      allowed: wardenFormatValues,
      diagnostics: state.diagnostics,
      flag: '--format',
      value,
    });
    return true;
  }
  if (name === 'lock') {
    state.cli.lock = readEnumValue<WardenLockMode>({
      allowed: wardenLockValues,
      diagnostics: state.diagnostics,
      flag: '--lock',
      value,
    });
    return true;
  }
  return false;
};

const applyCommandOption = (
  token: NonNullable<ReturnType<typeof parseArgs>['tokens']>[number],
  state: CommandParserState
): void => {
  if (
    token.kind !== 'option' ||
    token.name === 'ci' ||
    token.name === 'pre-push'
  ) {
    return;
  }

  const value = tokenValue(token);
  if (
    applyAliasOption(token.name, state) ||
    applyEnumOption(token.name, value, state)
  ) {
    return;
  }

  if (token.name === 'apps') {
    if (value === undefined) {
      state.diagnostics.push(
        diagnostic({ message: '--apps requires a comma-delimited value.' })
      );
      return;
    }
    state.apps.push(...splitApps(value));
    return;
  }
  if (token.name === 'adapter-check') {
    state.adapterCheck = true;
    return;
  }
  if (token.name === 'config-path') {
    state.configPath = value;
    return;
  }
  if (token.name === 'scope-exclude') {
    if (value === undefined) {
      state.diagnostics.push(
        diagnostic({ message: '--scope-exclude requires a path glob.' })
      );
      return;
    }
    const existing = state.cli.scope?.exclude ?? [];
    state.cli.scope = {
      exclude: [...existing, ...splitCommaDelimitedValues(value)],
    };
    return;
  }
  if (token.name === 'fix') {
    state.fix = true;
    return;
  }
  if (token.name === 'no-lock-mutation') {
    state.cli.noLockMutation = true;
    return;
  }
  if (token.name === 'root-dir') {
    state.rootDir = value;
    return;
  }
  if (token.name === 'strict') {
    state.cli.failOn = 'warning';
    return;
  }

  state.diagnostics.push(
    diagnostic({ message: `Unsupported Warden option: --${token.name}` })
  );
};

/**
 * Parse Warden command line arguments into config overrides and run options.
 *
 * Invalid arguments are returned as diagnostics, not thrown.
 */
export const parseWardenCommandArgs = (
  args: readonly string[]
): ParsedWardenCommand => {
  const parsed = parseTokens(args);
  if (isParseError(parsed)) {
    return createEmptyParsedCommand(parsed.error);
  }

  const state: CommandParserState = {
    apps: [],
    cli: {},
    diagnostics: [],
  };
  let ci = false;
  let prePush = false;

  for (const token of parsed.tokens ?? []) {
    const preset = applyPresetToken(token, state.cli);
    ci = ci || preset.ci;
    prePush = prePush || preset.prePush;
  }

  for (const token of parsed.tokens ?? []) {
    applyCommandOption(token, state);
  }

  if (state.apps.length > 0) {
    state.cli.apps = state.apps;
  }

  return {
    adapterCheck: state.adapterCheck ?? false,
    ci,
    cli: cleanUndefined(
      state.cli as Record<string, unknown>
    ) as WardenConfigLayer,
    configPath: state.configPath,
    diagnostics: state.diagnostics,
    fix: state.fix ?? false,
    prePush,
    rootDir: state.rootDir,
  };
};

interface WardenConfigLoadResult {
  readonly config?: WardenConfigInput | undefined;
  readonly configPath?: string | undefined;
  readonly diagnostics: readonly WardenDiagnostic[];
}

const findConfigPath = (
  rootDir: string,
  configPath: string | undefined
): WardenConfigLoadResult => {
  if (configPath !== undefined) {
    const resolvedPath = resolve(rootDir, configPath);
    return existsSync(resolvedPath)
      ? { configPath: resolvedPath, diagnostics: [] }
      : {
          diagnostics: [
            diagnostic({
              filePath: resolvedPath,
              message: `Warden config file not found: ${resolvedPath}`,
              rule: 'warden-config',
            }),
          ],
        };
  }

  return { diagnostics: [] };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

interface ResultLike {
  readonly error?: unknown;
  readonly value?: unknown;
  isErr(): boolean;
  isOk(): boolean;
}

const isResultLike = (value: unknown): value is ResultLike =>
  isRecord(value) &&
  typeof value['isOk'] === 'function' &&
  typeof value['isErr'] === 'function';

interface ResolvableConfig {
  resolve(options: {
    readonly cwd: string;
    readonly env: EnvRecord;
  }): Promise<unknown>;
}

const isResolvableConfig = (value: unknown): value is ResolvableConfig =>
  isRecord(value) && typeof value['resolve'] === 'function';

const extractWardenConfig = (value: unknown): WardenConfigInput | undefined =>
  isRecord(value) && 'warden' in value
    ? (value['warden'] as WardenConfigInput)
    : undefined;

/**
 * Load the `warden` section of an app's Trails config.
 *
 * Load failures are returned as diagnostics, not thrown. `config` is undefined
 * when there is no config or no `warden` section.
 */
export const loadWardenConfig = async ({
  configPath,
  env = {},
  rootDir,
}: {
  readonly configPath?: string | undefined;
  readonly env?: EnvRecord | undefined;
  readonly rootDir: string;
}): Promise<WardenConfigLoadResult> => {
  const located = findConfigPath(rootDir, configPath);
  if (configPath !== undefined && located.configPath === undefined) {
    return located;
  }

  try {
    const loaded = await loadTrailsConfigValue({ configPath, rootDir });
    const exported = loaded.value;
    if (exported === undefined) {
      return located;
    }
    if (isResolvableConfig(exported)) {
      const resolved = await exported.resolve({ cwd: rootDir, env });
      if (isResultLike(resolved)) {
        if (resolved.isOk()) {
          return {
            config: extractWardenConfig(resolved.value),
            configPath: loaded.configPath,
            diagnostics: located.diagnostics,
          };
        }
        return {
          configPath: loaded.configPath,
          diagnostics: [
            ...located.diagnostics,
            diagnostic({
              filePath: loaded.configPath ?? rootDir,
              message: `Failed to resolve Warden config: ${errorMessage(resolved.error)}`,
              rule: 'warden-config',
            }),
          ],
        };
      }
      return {
        config: extractWardenConfig(resolved),
        configPath: loaded.configPath,
        diagnostics: located.diagnostics,
      };
    }
    return {
      config: extractWardenConfig(exported),
      configPath: loaded.configPath,
      diagnostics: located.diagnostics,
    };
  } catch (error) {
    return {
      configPath: located.configPath ?? configPath,
      diagnostics: [
        ...located.diagnostics,
        diagnostic({
          filePath: located.configPath ?? rootDir,
          message: `Failed to load Warden config: ${errorMessage(error)}`,
          rule: 'warden-config',
        }),
      ],
    };
  }
};

const isTopo = (value: unknown): value is Topo => {
  if (!isRecord(value)) {
    return false;
  }
  return (
    value['trails'] instanceof Map &&
    value['signals'] instanceof Map &&
    value['resources'] instanceof Map &&
    value['entities'] instanceof Map &&
    typeof value['get'] === 'function' &&
    typeof value['list'] === 'function' &&
    typeof value['name'] === 'string'
  );
};

const TOPO_EXPORT_KEYS = ['default', 'graph', 'app'] as const;

const extractTopo = (
  modulePath: string,
  loaded: Record<string, unknown>
): Topo => {
  for (const key of TOPO_EXPORT_KEYS) {
    const candidate = loaded[key];
    if (isTopo(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `Could not find a Topo export in "${modulePath}". Expected a default, "graph", or "app" export created with topo().`
  );
};

const resolveFilesystemModulePath = (
  rootDir: string,
  modulePath: string
): string => {
  const absolutePath = isAbsolute(modulePath)
    ? modulePath
    : resolve(rootDir, modulePath);
  if (!absolutePath.endsWith('.js') || existsSync(absolutePath)) {
    return absolutePath;
  }

  const tsPath = absolutePath.replace(/\.js$/, '.ts');
  return existsSync(tsPath) ? tsPath : absolutePath;
};

const resolveDiscoveredModulePath = (
  rootDir: string,
  explicit?: string | undefined
): string =>
  resolveFilesystemModulePath(rootDir, findAppModule(rootDir, explicit));

const appCandidateMatches = (candidate: string, appName: string): boolean =>
  candidate === appName ||
  candidate === `apps/${appName}/src/app.ts` ||
  candidate.startsWith(`apps/${appName}/`);

const resolveNamedAppModulePath = (
  rootDir: string,
  appName: string
): string => {
  const matched = findAppModuleCandidates(rootDir).find((candidate) =>
    appCandidateMatches(candidate, appName)
  );
  return matched === undefined
    ? resolveDiscoveredModulePath(rootDir, appName)
    : resolveFilesystemModulePath(rootDir, matched);
};

interface LoadedWardenTopoModule {
  /** App-module overlay registrations read through the shared channel. */
  readonly overlays?: readonly TopoGraphOverlayRegistration[] | undefined;
  readonly topo: Topo;
}

const importTopoFromModulePath = async (
  modulePath: string
): Promise<LoadedWardenTopoModule> => {
  assertAppModuleOpensNoCli(modulePath);
  const loaded = (await import(pathToFileURL(modulePath).href)) as Record<
    string,
    unknown
  >;
  const topo = extractTopo(modulePath, loaded);
  const overlays = resolveTrailsOverlays(loaded, modulePath);
  return overlays === undefined ? { topo } : { overlays, topo };
};

const isPathInside = (root: string, target: string): boolean => {
  const path = relative(root, target);
  return path === '' || (!path.startsWith('..') && !isAbsolute(path));
};

/**
 * Find the directory that owns an app's lock: the nearest one that has a lock,
 * from the app module up to the checked root, or else the root itself.
 */
const findLockRootDir = (rootDir: string, modulePath: string): string => {
  const root = resolve(rootDir);
  let current = dirname(resolve(modulePath));
  while (current !== root && isPathInside(root, current)) {
    if (
      existsSync(join(current, 'trails.lock')) ||
      existsSync(join(deriveTrailsDir({ rootDir: current }), 'trails.lock'))
    ) {
      return current;
    }
    current = dirname(current);
  }
  return root;
};

const topoLoadDiagnostic = ({
  filePath,
  message,
  severity,
}: {
  readonly filePath: string;
  readonly message: string;
  readonly severity: WardenSeverity;
}): WardenDiagnostic =>
  diagnostic({
    filePath,
    message,
    rule: 'topo-load',
    severity,
  });

const WARDEN_TOPO_SELECTION_HINT =
  'Declare workspace.apps in Trails Config or pass --apps NAME,NAME.';

const cleanDiscoveryMessage = (message: string): string =>
  message
    .replaceAll('\n\nUse --module to select one explicitly.', '')
    .replaceAll(' Use --module to specify the path.', '')
    .trim();

const ambiguousTopoDiagnostic = (
  rootDir: string,
  message: string,
  strict: boolean
): WardenDiagnostic =>
  topoLoadDiagnostic({
    filePath: rootDir,
    message: `Multiple Trails apps discovered; skipping topo-aware rules. ${WARDEN_TOPO_SELECTION_HINT} ${cleanDiscoveryMessage(message)}`,
    severity: strict ? 'error' : 'warn',
  });

const missingTopoDiagnostic = (
  rootDir: string,
  message: string,
  severity: WardenDiagnostic['severity']
): WardenDiagnostic =>
  topoLoadDiagnostic({
    filePath: rootDir,
    message: `No Trails app could be loaded for topo-aware Warden checks. ${cleanDiscoveryMessage(message)} ${WARDEN_TOPO_SELECTION_HINT}`,
    severity,
  });

/** App to check, paired with the topo id that app must declare. */
export interface WardenExpectedAppBinding {
  /** App selector passed through Warden's existing app-resolution path. */
  readonly app: string;
  /** Config-owned stable identity the loaded topo must declare. */
  readonly expectedAppId: string;
  /** App-local root that owns this target's committed lock. */
  readonly rootDir?: string | undefined;
}

interface ResolveTopoTargetsOptions {
  readonly apps?: readonly string[] | undefined;
  readonly expectedAppBindings?:
    | readonly WardenExpectedAppBinding[]
    | undefined;
  /** Severity of the finding for a root that holds no app. */
  readonly missingAppSeverity?: WardenDiagnostic['severity'] | undefined;
  readonly rootDir: string;
  readonly strict: boolean;
}

interface ResolvedTopoTargets {
  readonly diagnostics: readonly WardenDiagnostic[];
  readonly preflightError?: ValidationError | undefined;
  readonly topos: readonly WardenTopoTarget[];
}

const expectedAppIdFor = (
  bindings: ReadonlyMap<string, WardenExpectedAppBinding>,
  app: string
): string | undefined => bindings.get(app)?.expectedAppId;

const configuredTopoTarget = (
  appName: string,
  loaded: Awaited<ReturnType<typeof importTopoFromModulePath>>,
  lockRootDir: string,
  binding: WardenExpectedAppBinding | undefined
): WardenTopoTarget => {
  const target: WardenTopoTarget = {
    ...(binding === undefined ? {} : { expectedAppId: binding.expectedAppId }),
    name: binding?.expectedAppId ?? appName,
    overlays: loaded.overlays,
    requireCommittedLock: true,
    rootDir: binding === undefined ? lockRootDir : binding.rootDir,
    topo: loaded.topo,
  };
  return target;
};

/**
 * Load the app topos that topo-aware Warden rules inspect.
 *
 * Without `apps`, it looks for a single app under `rootDir`. Load failures are
 * returned as diagnostics, and so is finding no app. `strict` makes finding
 * several an error rather than a warning.
 */
export const resolveWardenTopoTargets = async ({
  apps,
  expectedAppBindings,
  missingAppSeverity = 'error',
  rootDir,
  strict,
}: ResolveTopoTargetsOptions): Promise<ResolvedTopoTargets> => {
  const diagnostics: WardenDiagnostic[] = [];
  const topos: WardenTopoTarget[] = [];
  let preflightError: ValidationError | undefined;
  const expectedBindings = new Map(
    (expectedAppBindings ?? []).map((binding) => [binding.app, binding])
  );

  if (apps !== undefined && apps.length > 0) {
    for (const appName of apps) {
      try {
        const modulePath = resolveNamedAppModulePath(rootDir, appName);
        const loaded = await importTopoFromModulePath(modulePath);
        const expectedBinding = expectedBindings.get(appName);
        const expectedAppId = expectedAppIdFor(expectedBindings, appName);
        if (
          expectedAppBindings !== undefined &&
          loaded.topo.name !== expectedAppId
        ) {
          const error = new ValidationError(
            `Loaded topo "${loaded.topo.name}" does not match the Config-owned identity "${expectedAppId ?? '<missing>'}" for Warden app target "${appName}".`,
            {
              context: {
                actualAppId: loaded.topo.name,
                app: appName,
                expectedAppId,
                reason: 'invalid-binding',
              },
            }
          );
          preflightError ??= error;
          diagnostics.push(
            topoLoadDiagnostic({
              filePath: modulePath,
              message: error.message,
              severity: 'error',
            })
          );
          continue;
        }
        topos.push(
          configuredTopoTarget(
            appName,
            loaded,
            findLockRootDir(rootDir, modulePath),
            expectedBinding
          )
        );
      } catch (error) {
        const message = `Failed to load Trails app "${appName}" for Warden checks: ${errorMessage(error)}`;
        if (expectedAppBindings !== undefined) {
          const expectedAppId = expectedAppIdFor(expectedBindings, appName);
          preflightError ??= new ValidationError(
            `Unable to prove the Config-owned identity "${expectedAppId ?? '<missing>'}" for Warden app target "${appName}". ${message}`,
            {
              cause: error instanceof Error ? error : new Error(String(error)),
              context: {
                app: appName,
                expectedAppId,
                reason: 'invalid-binding',
              },
            }
          );
        }
        diagnostics.push(
          topoLoadDiagnostic({
            filePath: rootDir,
            message,
            severity: 'error',
          })
        );
      }
    }
    return {
      diagnostics,
      ...(preflightError === undefined ? {} : { preflightError }),
      topos,
    };
  }

  try {
    const modulePath = resolveDiscoveredModulePath(rootDir);
    const loaded = await importTopoFromModulePath(modulePath);
    return {
      diagnostics,
      topos: [
        {
          name: loaded.topo.name,
          overlays: loaded.overlays,
          requireCommittedLock: true,
          rootDir: findLockRootDir(rootDir, modulePath),
          topo: loaded.topo,
        },
      ],
    };
  } catch (error) {
    if (error instanceof NotFoundError) {
      return {
        diagnostics: [
          missingTopoDiagnostic(rootDir, error.message, missingAppSeverity),
        ],
        topos,
      };
    }
    if (error instanceof AmbiguousError) {
      return {
        diagnostics: [ambiguousTopoDiagnostic(rootDir, error.message, strict)],
        topos,
      };
    }
    return {
      diagnostics: [
        topoLoadDiagnostic({
          filePath: rootDir,
          message: `Failed to load Trails app for Warden checks: ${errorMessage(error)}`,
          severity: 'error',
        }),
      ],
      topos,
    };
  }
};

/**
 * True for `--adapter-check` with no depth asked for. A workspace of adapter
 * packages has no app, so that run warns about the missing app instead of
 * failing on it.
 */
const isAdapterOnlyRequest = (
  parsed: ParsedWardenCommand,
  env: EnvRecord
): boolean =>
  parsed.adapterCheck &&
  parsed.cli.depth === undefined &&
  env['TRAILS_DEPTH'] === undefined;

const effectiveConfigNeedsTopo = (depth: WardenDepth | undefined): boolean =>
  depth === 'topo' || depth === 'all';

interface WorkspaceTopoSelection {
  readonly apps?: readonly string[] | undefined;
  readonly diagnostics: readonly WardenDiagnostic[];
  readonly expectedAppBindings?:
    | readonly WardenExpectedAppBinding[]
    | undefined;
  readonly preflightError?: ValidationError | undefined;
}

const canonicalBoundaryPath = (targetPath: string): string => {
  const resolved = resolve(targetPath);
  try {
    return realpathSync(resolved);
  } catch {
    return resolved;
  }
};

const sanitizedGitDiscoveryEnv = (
  env: EnvRecord
): Record<string, string | undefined> =>
  Object.fromEntries(
    Object.entries(env).filter(([key]) => !key.startsWith('GIT_'))
  );

const readGitWorkingTreeBoundary = (
  cwd: string,
  env: EnvRecord
): string | undefined => {
  try {
    const result = Bun.spawnSync({
      cmd: ['git', '-C', cwd, 'rev-parse', '--show-toplevel'],
      env: sanitizedGitDiscoveryEnv(env),
      stderr: 'ignore',
      stdout: 'pipe',
    });
    if (!result.success) {
      return undefined;
    }
    const root = Buffer.from(result.stdout).toString('utf8').trim();
    return root === '' ? undefined : resolve(root);
  } catch {
    return undefined;
  }
};

const resolveNonGitCollectionBoundary = async (
  cwd: string
): Promise<string> => {
  let current = cwd;
  let nearestConfigRoot: string | undefined;
  let outermostWorkspaceRoot: string | undefined;
  while (true) {
    if (findTrailsConfigPaths(current).length > 0) {
      nearestConfigRoot ??= current;
      const identity = await readTrailsProjectIdentity({
        boundaryDir: current,
        startDir: current,
      });
      if (identity.workspace !== undefined) {
        outermostWorkspaceRoot = identity.rootDir;
      }
    }
    if (existsSync(join(current, '.git'))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return (
    outermostWorkspaceRoot ??
    nearestConfigRoot ??
    resolveTrailsProjectRoot({ startDir: cwd }).rootDir
  );
};

const resolveWardenCollectionBoundary = async (
  startDir: string,
  env: EnvRecord
): Promise<string> =>
  readGitWorkingTreeBoundary(startDir, env) ??
  (await resolveNonGitCollectionBoundary(startDir));

const workspaceAppMatchesPathSelector = (
  app: ResolvedTrailsWorkspaceApp,
  workspaceRootDir: string,
  startRootDir: string,
  selector: string
): boolean => {
  if (app.modulePath === selector || app.root === selector) {
    return true;
  }
  if (
    resolveFilesystemModulePath(workspaceRootDir, selector) === app.entryPath ||
    resolve(workspaceRootDir, selector) === app.rootDir
  ) {
    return true;
  }
  if (workspaceRootDir !== startRootDir) {
    return (
      resolveFilesystemModulePath(startRootDir, selector) === app.entryPath ||
      resolve(startRootDir, selector) === app.rootDir
    );
  }
  return false;
};

const conventionalCandidateAppsForSelector = (
  identityApps: readonly ResolvedTrailsWorkspaceApp[],
  workspaceRootDir: string,
  selector: string
): readonly ResolvedTrailsWorkspaceApp[] => {
  const matchedEntryPaths = new Set(
    findAppModuleCandidates(workspaceRootDir)
      .filter((candidate) => appCandidateMatches(candidate, selector))
      .map((candidate) =>
        resolveFilesystemModulePath(workspaceRootDir, candidate)
      )
  );
  return identityApps.filter((app) => matchedEntryPaths.has(app.entryPath));
};

const resolveExplicitSelectorMatch = ({
  identityApps,
  knownIds,
  selector,
  startRootDir,
  workspaceRootDir,
}: {
  readonly identityApps: readonly ResolvedTrailsWorkspaceApp[];
  readonly knownIds: string;
  readonly selector: string;
  readonly startRootDir: string;
  readonly workspaceRootDir: string;
}):
  | { readonly app: ResolvedTrailsWorkspaceApp }
  | { readonly error: ValidationError } => {
  const exactIdMatch = identityApps.find((app) => app.id === selector);
  if (exactIdMatch !== undefined) {
    return { app: exactIdMatch };
  }

  const pathMatches = identityApps.filter((app) =>
    workspaceAppMatchesPathSelector(
      app,
      workspaceRootDir,
      startRootDir,
      selector
    )
  );
  if (pathMatches.length === 1 && pathMatches[0] !== undefined) {
    return { app: pathMatches[0] };
  }
  if (pathMatches.length > 1) {
    return {
      error: new ValidationError(
        `Selected Warden app "${selector}" ambiguously matches multiple workspace.apps entries (${pathMatches.map((app) => app.id).join(', ')}). Use an exact configured app ID.`,
        {
          context: {
            configuredAppIds: identityApps.map((app) => app.id),
            matchingAppIds: pathMatches.map((app) => app.id),
            reason: 'invalid-binding',
            selector,
          },
        }
      ),
    };
  }

  const discoveredMatches = conventionalCandidateAppsForSelector(
    identityApps,
    workspaceRootDir,
    selector
  );
  if (discoveredMatches.length === 1 && discoveredMatches[0] !== undefined) {
    return { app: discoveredMatches[0] };
  }
  if (discoveredMatches.length > 1) {
    return {
      error: new ValidationError(
        `Selected Warden app "${selector}" ambiguously matches multiple discovered workspace apps (${discoveredMatches.map((app) => app.id).join(', ')}). Use an exact configured app ID.`,
        {
          context: {
            configuredAppIds: identityApps.map((app) => app.id),
            matchingAppIds: discoveredMatches.map((app) => app.id),
            reason: 'invalid-binding',
            selector,
          },
        }
      ),
    };
  }

  return {
    error: new ValidationError(
      `Selected Warden app "${selector}" does not match any app declared in workspace.apps${knownIds.length > 0 ? ` (${knownIds})` : ''}.`,
      {
        context: {
          configuredAppIds: identityApps.map((app) => app.id),
          reason: 'invalid-binding',
          selector,
        },
      }
    ),
  };
};

const workspaceBindingForApp = (
  app: ResolvedTrailsWorkspaceApp
): WardenExpectedAppBinding => ({
  app: app.entryPath,
  expectedAppId: app.id,
  rootDir: app.rootDir,
});

const selectExplicitWorkspaceBindings = ({
  apps,
  configFilePath,
  identityApps,
  startRootDir,
  workspaceRootDir,
}: {
  readonly apps: readonly string[];
  readonly configFilePath: string;
  readonly identityApps: readonly ResolvedTrailsWorkspaceApp[];
  readonly startRootDir: string;
  readonly workspaceRootDir: string;
}): WorkspaceTopoSelection => {
  const seenAppIds = new Set<string>();
  const bindings: WardenExpectedAppBinding[] = [];
  const diagnostics: WardenDiagnostic[] = [];
  let preflightError: ValidationError | undefined;
  const knownIds = identityApps.map((app) => app.id).join(', ');

  for (const selector of apps) {
    const resolved = resolveExplicitSelectorMatch({
      identityApps,
      knownIds,
      selector,
      startRootDir,
      workspaceRootDir,
    });
    if ('error' in resolved) {
      preflightError ??= resolved.error;
      diagnostics.push(
        diagnostic({
          filePath: configFilePath,
          message: resolved.error.message,
          rule: 'warden-config',
        })
      );
      continue;
    }
    if (!seenAppIds.has(resolved.app.id)) {
      seenAppIds.add(resolved.app.id);
      bindings.push(workspaceBindingForApp(resolved.app));
    }
  }

  if (preflightError !== undefined) {
    return {
      apps: [],
      diagnostics,
      preflightError,
    };
  }

  return {
    apps: bindings.map((binding) => binding.app),
    diagnostics: [],
    expectedAppBindings: bindings,
  };
};

const resolveWorkspaceTopoSelection = async ({
  apps,
  configPath,
  env,
  expectedAppBindings,
  explicitBoundaryDir,
  explicitConfig,
  rootDir,
}: {
  readonly apps?: readonly string[] | undefined;
  readonly configPath?: string | undefined;
  readonly env: EnvRecord;
  readonly expectedAppBindings?:
    | readonly WardenExpectedAppBinding[]
    | undefined;
  readonly explicitBoundaryDir?: string | undefined;
  /** Whether `--config-path` named the config, which then picks the apps. */
  readonly explicitConfig: boolean;
  readonly rootDir: string;
}): Promise<WorkspaceTopoSelection> => {
  if (expectedAppBindings !== undefined) {
    return { apps, diagnostics: [], expectedAppBindings };
  }

  try {
    const boundaryDir =
      explicitBoundaryDir ??
      (await resolveWardenCollectionBoundary(rootDir, env));
    const identity = await readTrailsProjectIdentity({
      boundaryDir,
      configPath,
      startDir: rootDir,
    });
    if (identity.workspace === undefined) {
      return { apps, diagnostics: [], expectedAppBindings };
    }

    const configFilePath = identity.configPath ?? configPath ?? rootDir;
    if (apps !== undefined) {
      return selectExplicitWorkspaceBindings({
        apps,
        configFilePath,
        identityApps: identity.apps,
        startRootDir: rootDir,
        workspaceRootDir: identity.rootDir,
      });
    }

    // A project nested in a configured app is checked by itself.
    const nestedRoot = explicitConfig
      ? undefined
      : findNestedTrailsProjectRoot({
          apps: identity.apps,
          startDir: rootDir,
        });
    if (nestedRoot !== undefined) {
      return { apps, diagnostics: [], expectedAppBindings };
    }

    const canonicalRoot = canonicalBoundaryPath(rootDir);
    const containingApps = identity.apps.filter((app) =>
      isPathInside(canonicalBoundaryPath(app.rootDir), canonicalRoot)
    );
    if (containingApps.length > 1) {
      const preflightError = new ValidationError(
        `Current directory "${rootDir}" overlaps multiple configured apps (${containingApps.map((app) => app.id).join(', ')}). Pass --apps NAME.`,
        {
          context: {
            configuredAppIds: identity.apps.map((app) => app.id),
            matchingAppIds: containingApps.map((app) => app.id),
            reason: 'invalid-binding',
            rootDir,
          },
        }
      );
      return {
        apps: [],
        diagnostics: [
          diagnostic({
            filePath: configFilePath,
            message: preflightError.message,
            rule: 'warden-config',
          }),
        ],
        preflightError,
      };
    }

    const selectedApps =
      containingApps.length === 1 ? containingApps : identity.apps;
    const bindings = selectedApps.map(workspaceBindingForApp);
    return {
      apps: bindings.map((binding) => binding.app),
      diagnostics: [],
      expectedAppBindings: bindings,
    };
  } catch (error) {
    const preflightError = new ValidationError(
      `Failed to inspect Trails project identity for Warden topo selection: ${errorMessage(error)}`,
      {
        cause: error instanceof Error ? error : new Error(String(error)),
      }
    );
    return {
      apps,
      diagnostics: [
        diagnostic({
          filePath: configPath ?? rootDir,
          message: preflightError.message,
          rule: 'warden-config',
        }),
      ],
      expectedAppBindings,
      preflightError,
    };
  }
};

/**
 * The nearest root marker, except that a project nested in a configured app
 * may not have a lock yet, so the walk would pass it by. Naming apps or a
 * config is a choice, and keeps the root those apps are checked from.
 */
const resolveWardenRootDir = async ({
  configPath,
  cwd,
  env,
  explicitRootDir,
  selectedApps,
}: {
  readonly configPath?: string | undefined;
  readonly cwd: string;
  readonly env: EnvRecord;
  readonly explicitRootDir?: string | undefined;
  readonly selectedApps?: readonly string[] | undefined;
}): Promise<string> => {
  const { rootDir } = resolveTrailsProjectRoot({
    explicitRootDir,
    startDir: cwd,
  });
  if (
    explicitRootDir !== undefined ||
    selectedApps !== undefined ||
    configPath !== undefined ||
    rootDir === resolve(cwd)
  ) {
    return rootDir;
  }
  try {
    const { apps } = await readTrailsProjectIdentity({
      boundaryDir: await resolveWardenCollectionBoundary(cwd, env),
      startDir: cwd,
    });
    return findNestedTrailsProjectRoot({ apps, startDir: cwd }) ?? rootDir;
  } catch {
    // Topo selection reads the same config and reports what is wrong with it.
    return rootDir;
  }
};

const buildRunOptions = ({
  adapterCheck,
  cli,
  config,
  configPath,
  env,
  fix,
  previewFixes,
  rootDir,
  topos,
  writeSource,
}: {
  readonly adapterCheck: boolean;
  readonly cli: WardenConfigLayer;
  readonly config?: WardenConfigInput | undefined;
  readonly configPath?: string | undefined;
  readonly env: EnvRecord;
  readonly fix: boolean;
  readonly previewFixes?: boolean | undefined;
  readonly rootDir: string;
  readonly topos: readonly WardenTopoTarget[];
  readonly writeSource?: WardenSourceWriter | undefined;
}): WardenRunOptions => ({
  ...cleanUndefined({
    adapterCheck,
    apps: cli.apps,
    config,
    configPath,
    depth: cli.depth,
    drafts: cli.drafts,
    failOn: cli.failOn,
    fix,
    format: cli.format,
    lock: cli.lock,
    noLockMutation: cli.noLockMutation,
    previewFixes,
    rootDir,
    scope: cli.scope,
    topos,
    writeSource,
  }),
  env,
});

const reportPassed = (report: WardenReport): boolean =>
  report.errorCount === 0 &&
  (report.effectiveConfig?.failOn !== 'warning' || report.warnCount === 0) &&
  !(report.drift?.stale ?? false) &&
  report.drift?.blockedReason === undefined;

const mergeDiagnosticsIntoReport = (
  report: WardenReport,
  diagnostics: readonly WardenDiagnostic[]
): WardenReport => {
  if (diagnostics.length === 0) {
    return report;
  }

  const mergedDiagnostics = [...diagnostics, ...report.diagnostics];
  const mergedReport = {
    ...report,
    diagnostics: mergedDiagnostics,
    errorCount: mergedDiagnostics.filter((entry) => entry.severity === 'error')
      .length,
    warnCount: mergedDiagnostics.filter((entry) => entry.severity === 'warn')
      .length,
  };

  return {
    ...mergedReport,
    passed: reportPassed(mergedReport),
  };
};

/**
 * Return a Warden report as text in the format the run's config selected.
 *
 * Uses the summary format when the report carries no config.
 */
export const formatWardenCommandOutput = (report: WardenReport): string => {
  switch (report.effectiveConfig?.format ?? 'summary') {
    case 'github': {
      return formatGitHubAnnotations(report);
    }
    case 'json': {
      return formatJson(report);
    }
    case 'summary': {
      return formatSummary(report);
    }
    default: {
      return formatSummary(report);
    }
  }
};

/** Exit code, formatted output, and full report from one Warden command run. */
export interface WardenCommandResult {
  readonly exitCode: 0 | 1;
  /** Canonical topo ID when exactly one topo is inspected at topo-aware depth. */
  readonly evaluatedTopoId?: string | undefined;
  readonly output: string;
  readonly preflightError?: ValidationError | undefined;
  readonly report: WardenReport;
  readonly summary: string;
  readonly writeStepSummary: boolean;
}

/** Options for `runWardenCommand`. */
export interface RunWardenCommandOptions {
  readonly args?: readonly string[] | undefined;
  readonly cwd: string;
  readonly env?: EnvRecord | undefined;
  readonly expectedAppBindings?:
    | readonly WardenExpectedAppBinding[]
    | undefined;
  /** With `--fix`, report the fixes without writing them. */
  readonly previewFixes?: boolean | undefined;
  /**
   * Receives each file `--fix` patched instead of Warden writing it, so a
   * caller can stage the edits. By default Warden writes the file itself.
   */
  readonly writeSource?: WardenSourceWriter | undefined;
}

/**
 * Run Warden from command line arguments and return the result without printing
 * or exiting.
 *
 * With `--fix`, it writes safe fixes to source files unless `previewFixes` or
 * `writeSource` is set.
 */
export const runWardenCommand = async ({
  args = [],
  cwd,
  env = {},
  expectedAppBindings,
  previewFixes,
  writeSource,
}: RunWardenCommandOptions): Promise<WardenCommandResult> => {
  const parsed = parseWardenCommandArgs(args);
  const rootDir = await resolveWardenRootDir({
    configPath: parsed.configPath,
    cwd,
    env,
    explicitRootDir: parsed.rootDir,
    selectedApps: resolveWardenConfig({ cli: parsed.cli, env }).effectiveConfig
      .apps,
  });
  const loadedConfig = await loadWardenConfig({
    configPath: parsed.configPath,
    env,
    rootDir,
  });
  const preflight = resolveWardenConfig({
    cli: parsed.cli,
    config: loadedConfig.config,
    env,
  });
  const needsExpectedBindingPreflight =
    parsed.fix && expectedAppBindings !== undefined;
  const needsTopoResolution =
    effectiveConfigNeedsTopo(preflight.effectiveConfig.depth) ||
    needsExpectedBindingPreflight;
  const topoSelection = needsTopoResolution
    ? await resolveWorkspaceTopoSelection({
        apps: preflight.effectiveConfig.apps,
        configPath: loadedConfig.configPath,
        env,
        expectedAppBindings,
        explicitBoundaryDir: parsed.rootDir === undefined ? undefined : rootDir,
        explicitConfig: parsed.configPath !== undefined,
        rootDir,
      })
    : { diagnostics: [] };
  const topoResolution =
    needsTopoResolution && topoSelection.preflightError === undefined
      ? await resolveWardenTopoTargets({
          apps: topoSelection.apps,
          expectedAppBindings: topoSelection.expectedAppBindings,
          missingAppSeverity: isAdapterOnlyRequest(parsed, env)
            ? 'warn'
            : 'error',
          rootDir,
          strict: parsed.ci,
        })
      : {
          diagnostics: topoSelection.diagnostics,
          ...(topoSelection.preflightError === undefined
            ? {}
            : { preflightError: topoSelection.preflightError }),
          topos: [],
        };
  const report = await runWarden(
    buildRunOptions({
      adapterCheck: parsed.adapterCheck,
      cli: parsed.cli,
      config: loadedConfig.config,
      configPath: loadedConfig.configPath,
      env,
      fix: parsed.fix && topoResolution.preflightError === undefined,
      previewFixes,
      rootDir,
      topos: topoResolution.topos,
      writeSource,
    })
  );
  const finalReport = mergeDiagnosticsIntoReport(report, [
    ...parsed.diagnostics,
    ...loadedConfig.diagnostics,
    ...topoResolution.diagnostics,
  ]);
  const evaluatedTopoId =
    effectiveConfigNeedsTopo(finalReport.effectiveConfig?.depth) &&
    topoResolution.topos.length === 1
      ? topoResolution.topos[0]?.topo.name
      : undefined;

  return {
    exitCode: finalReport.passed ? 0 : 1,
    ...(evaluatedTopoId === undefined ? {} : { evaluatedTopoId }),
    output: formatWardenCommandOutput(finalReport),
    ...(topoResolution.preflightError === undefined
      ? {}
      : { preflightError: topoResolution.preflightError }),
    report: finalReport,
    summary: formatSummary(finalReport),
    writeStepSummary: parsed.ci,
  };
};
