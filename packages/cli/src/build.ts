/**
 * Build framework-agnostic CliCommand[] from a graph topology.
 */

import { resolve } from 'node:path';

import type {
  BasePermit,
  BaseSurfaceOptions,
  CliSurfaceBindingAliases,
  Field,
  Layer,
  LayerInputSchema,
  OverlayEnvelopeLike,
  ResourceOverrideMap,
  TrailVersionReference,
  Topo,
  TrailContext,
  TrailContextInit,
  TraceRecord,
} from '@ontrails/core';
import {
  Result,
  ValidationError,
  basePermitSchema,
  collectAttachedTypedLayers as collectTypedLayers,
  createTrailContext,
  deriveFields,
  deriveSurfaceTrailVersionRenderings,
  deriveTrailCliCommandRendering,
  executeTrail,
  expandCliSurfaceBindings,
  filterSurfaceTrails,
  formatZodIssues,
  isTrailAvailableForSurface,
  resolveSurfaceOverlayBindings,
  resolveTrailVersion,
  trailDeclaresInputField,
  LAYER_FIELD_RESERVED_NAMES,
  LAYER_FIELD_RESERVED_NAMES_KEBAB,
  renderLayerFieldName,
  validateSurfaceTopo,
  withSurfaceLayerNames,
  offersDryRun,
} from '@ontrails/core';
import {
  authLoginHostResource,
  authLogoutHostResource,
  authStatusHostResource,
  AUTH_RESOURCE_ID,
  deriveAssertedKindsPolicy,
  getAuthLoginConfiguration,
  reconcilePermit,
  withoutSeededPermit,
  resolvePermitFromBearerToken,
} from '@ontrails/permits';
import type { AssertedKindsPolicy, PermitCandidates } from '@ontrails/permits';

import type {
  AnyTrail,
  CliArg,
  CliCommand,
  CliGrantFlag,
  CliCommandExecuteOptions,
  CliFlag,
} from './command.js';
import {
  detectDateFieldKinds,
  detectDateFields,
  expandDateShortcuts,
} from './date-shortcuts.js';
import type { DateShortcutKind } from './date-shortcuts.js';
import {
  assertVersionChoices,
  dryRunPreset,
  outputModePreset,
  fieldsByFlagKey,
  toFieldInput,
  toFlags,
  toKebab,
  trailVersionPreset,
  withOlderChoices,
} from './flags.js';
import {
  inputHasCursorField,
  isPaginatedOutput,
  iteratePages,
  writeJsonLine,
} from './pagination.js';
import { isInputPromptDisabled } from './prompt.js';
import type { InputResolver } from './prompt.js';
import {
  createCliLoginHost,
  createCliLogoutHost,
  createCliStatusHost,
} from './login-host.js';
import type { CliLoginOptions } from './login-host.js';
import { reportResult } from './on-result.js';
import { deriveOutputMode } from './output.js';
import type { CliTextRendererMap } from './text-renderer.js';
import {
  STRUCTURED_INPUT_HINT,
  hasStructuredOnlyFields,
  kebabToCamel,
  normalizeParsedFlags,
  resolveStructuredInput,
  structuredInputPreset,
  supportsStructuredInput,
} from './structured-input.js';
import { validateCliCommands } from './validate.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Resolved execution version carried onto {@link ActionResultContext}. */
export interface ActionResultResolvedVersion {
  readonly current: boolean;
  readonly marker?: string | undefined;
  readonly version: number;
}

/** Context passed to the onResult callback. */
export interface ActionResultContext {
  /**
   * True when `--all` pagination aggregated pages into `{ hasMore: false, items }`
   * instead of returning a single raw trail output.
   */
  readonly aggregated?: boolean | undefined;
  readonly args: Record<string, unknown>;
  readonly flags: Record<string, unknown>;
  readonly input: unknown;
  readonly permit?: BasePermit | undefined;
  /** Resolved execution version when the trail declares `version` / `--trail-version`. */
  readonly resolvedVersion?: ActionResultResolvedVersion | undefined;
  readonly result: Result<unknown, Error>;
  readonly topoName: string;
  readonly trail: AnyTrail;
  /** Records from this execution when an adapter requested trace capture. */
  readonly tracing?: readonly TraceRecord[] | undefined;
  /** Read the latest records after result recovery performs more work. */
  readonly traceRecords?: (() => readonly TraceRecord[]) | undefined;
  /**
   * True when the executor already streamed the trail's items to stdout
   * (e.g. paginated `--all --jsonl`). Result handlers should skip writing
   * the result value to avoid duplicate output.
   */
  readonly streamed?: boolean | undefined;
  /**
   * Per-trail human-readable text renderers configured on the CLI surface,
   * keyed by canonical trail ID (`trail.id`).
   */
  readonly textRenderers?: CliTextRendererMap | undefined;
}

/** Token and app context passed to a `ResolveCliPermitFromToken` function. */
export interface ResolveCliPermitFromTokenInput {
  readonly configValues?: BaseSurfaceOptions['configValues'] | undefined;
  readonly graph: Topo;
  readonly requestId: string;
  readonly resources?: ResourceOverrideMap | undefined;
  readonly token: string;
}

/** Host function that verifies a CLI bearer token and returns its permit. */
export type ResolveCliPermitFromToken = (
  input: ResolveCliPermitFromTokenInput
) => Promise<Result<BasePermit, Error>> | Result<BasePermit, Error>;

/**
 * The identity a CLI host runs as when the caller passes no `--permit`,
 * `--token` or development permit. At most one may be set.
 */
export interface CliLaunchCredentials {
  /** A fixed permit; an asserted kind, admitted under `assertedKinds`. */
  readonly permit?: BasePermit | undefined;
  /** A bearer token, verified the same way as `--token`. */
  readonly token?: string | undefined;
}

/** One structured payload, before positional args and flags merge over it. */
export interface CliStructuredInput {
  /** The parsed `--input`, `--input-json` or inline JSON object. */
  readonly payload: Readonly<Record<string, unknown>>;
  /** Positional args the caller passed, by field name. */
  readonly positional: Readonly<Record<string, unknown>>;
  readonly trail: AnyTrail;
}

/**
 * Rewrites a structured payload that the default merge would misread. Return
 * the payload to merge, or a `ValidationError` to refuse the command.
 */
export type AdaptCliStructuredInput = (
  input: CliStructuredInput
) => Result<Readonly<Record<string, unknown>>, ValidationError>;

/** Options for CLI command rendering. */
export interface DeriveCliCommandsOptions extends BaseSurfaceOptions {
  /**
   * Runs on each structured payload before positional args and flags replace
   * its fields. Use it when a payload field can share a name with an argument
   * and mean something else.
   */
  adaptStructuredInput?: AdaptCliStructuredInput | undefined;
  /** Render default top-level auth CLI shortcuts (`<app> login`, `<app> logout`). Defaults to true unless disabled via `surfaceOverlay({ cliShortcuts: false })`. */
  cliShortcuts?: boolean | undefined;
  /** Host capabilities used only when the declared auth.login trail is invoked. */
  login?: CliLoginOptions | undefined;
  /**
   * Seeds execution context (logger, environment, extensions), never identity:
   * a permit it returns is discarded. Use `launchCredentials` instead.
   */
  createContext?:
    | (() => TrailContextInit | Promise<TrailContextInit>)
    | undefined;
  /**
   * The host's own permit or token, used when the caller passes no permit
   * flag. A flag replaces it, and a flag that is refused never falls back to it.
   */
  launchCredentials?: CliLaunchCredentials | undefined;
  layers?: readonly Layer[] | undefined;
  onResult?: ((ctx: ActionResultContext) => Promise<void>) | undefined;
  /**
   * App-authored overlay envelopes (conventionally the app module's
   * `trailsOverlays` export). The `surfaces` envelope's `cli` bindings
   * render synonym and command-group alias routes onto the derived
   * commands — the same expansion the compiled lock embeds, so runtime CLI
   * routes and lock routes come from one semantic.
   */
  overlays?: readonly OverlayEnvelopeLike[] | undefined;
  presets?: readonly (readonly CliFlag[])[] | undefined;
  resources?: ResourceOverrideMap | undefined;
  resolvePermitFromToken?: ResolveCliPermitFromToken | undefined;
  resolveInput?: InputResolver | undefined;
  /**
   * Per-trail text renderers used when output mode resolves to `text`, keyed by
   * canonical trail ID (`trail.id`). Bypassed under `--json` and `--jsonl`.
   */
  textRenderers?: CliTextRendererMap | undefined;
  /**
   * Host policy for the asserted credential kinds (`--permit`, `--dev-permit`).
   * Derived from the topo when omitted: allowed while the app declares no
   * `auth` resource, denied once one exists. Set it from app config, never
   * from argv.
   */
  assertedKinds?: AssertedKindsPolicy | undefined;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Merge preset flags with schema-derived flags.
 * Schema-derived flags take precedence on name collision.
 */
const mergeFlags = (presets: CliFlag[], derived: CliFlag[]): CliFlag[] => {
  const derivedNames = new Set(derived.map((f) => f.name));
  const merged = [...derived];
  for (const preset of presets) {
    if (!derivedNames.has(preset.name)) {
      merged.push(preset);
      derivedNames.add(preset.name);
    }
  }
  return merged;
};

const RESERVED_STRUCTURED_INPUT_META_FLAGS = new Set(['input']);

const mergeStructuredInputFlags = (derived: CliFlag[]): CliFlag[] => {
  const filteredDerived = derived.filter(
    (flag) => !RESERVED_STRUCTURED_INPUT_META_FLAGS.has(kebabToCamel(flag.name))
  );
  return mergeFlags(structuredInputPreset(), filteredDerived);
};

const validateCliCommandBuild = (
  graph: Topo,
  options?: DeriveCliCommandsOptions
): Result<void, Error> => validateSurfaceTopo(graph, options);

/**
 * Resolve the app-authored `surfaces` overlay's `cli` bindings into
 * per-trail alias inputs, validated against the graph's CLI-available trail ids.
 *
 * This is the runtime CLI's read of the same expansion the compiled lock
 * embeds: scalar bindings become synonym command paths for exactly one
 * trail, list bindings become command groups with member-identity routes.
 * Binding failures come back as `Result.err(ValidationError)` so the
 * surface can report them through the standard error path.
 */
interface ResolvedCliOverlayBindings {
  readonly aliases?: CliSurfaceBindingAliases | undefined;
  readonly cliShortcuts?: boolean | undefined;
}

const resolveCliBindingAliases = (
  graph: Topo,
  options?: DeriveCliCommandsOptions
): Result<ResolvedCliOverlayBindings, Error> => {
  try {
    const bindings = resolveSurfaceOverlayBindings(options?.overlays);
    const aliases =
      bindings?.cli === undefined
        ? undefined
        : expandCliSurfaceBindings(
            bindings.cli,
            graph
              .list()
              .filter((trail) => isTrailAvailableForSurface(trail, 'cli'))
              .map((trail) => trail.id)
          );
    return Result.ok({
      aliases,
      cliShortcuts: options?.cliShortcuts ?? bindings?.cliShortcuts,
    });
  } catch (error: unknown) {
    return Result.err(
      error instanceof Error ? error : new Error(String(error))
    );
  }
};

// ---------------------------------------------------------------------------
// deriveCliCommands
// ---------------------------------------------------------------------------

/**
 * Build an array of framework-agnostic CLI commands from a graph.
 *
 * Iterates the topo, derives flags from input schemas, groups by
 * dot-notation, and wires up the execute function with validation,
 * layer composition, and onResult handling.
 */
const STRUCTURED_INLINE_JSON_ARG_NAME = 'inline-json';

const STRUCTURED_INLINE_JSON_ARG: CliArg = {
  description: 'Inline JSON object to merge before explicit flags',
  name: STRUCTURED_INLINE_JSON_ARG_NAME,
  required: false,
  variadic: false,
};

/** Inline permit JSON may omit `actors`; the CLI constructs the empty chain. */
const inlinePermitSchema = basePermitSchema.partial({ actors: true });

/**
 * Check a host- or caller-authored permit. Both may omit `actors`, so supply
 * the empty chain that core requires on every `BasePermit`.
 */
const parsePermitShape = (
  value: unknown,
  label: string
): Result<BasePermit, ValidationError> => {
  const validated = inlinePermitSchema.safeParse(value);
  if (!validated.success) {
    return Result.err(
      new ValidationError(
        `${label} does not match the permit shape ({ id: string; scopes: string[]; actors?: PermitActor[] }): ${formatZodIssues(validated.error.issues).join('; ')}`
      )
    );
  }
  const { actors, ...permit } = validated.data;
  return Result.ok({ ...permit, actors: actors ?? [] });
};

/**
 * Parse and validate the `--permit '<json>'` flag value.
 *
 * Returns `Result.err(ValidationError)` for non-string inputs, JSON parse
 * failures, or schema mismatches. Returns `Result.ok(undefined)` when the
 * flag is unset so callers can avoid clobbering an inherited permit.
 */
const parsePermitFlag = (
  raw: unknown
): Result<BasePermit | undefined, ValidationError> => {
  if (raw === undefined) {
    return Result.ok();
  }
  if (typeof raw !== 'string') {
    return Result.err(
      new ValidationError('--permit expects a JSON string value')
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error);
    return Result.err(
      new ValidationError(`--permit value is not valid JSON: ${detail}`)
    );
  }
  return parsePermitShape(parsed, '--permit');
};

// ---------------------------------------------------------------------------
// --token resolution
// ---------------------------------------------------------------------------

/**
 * Parse and validate the `--token <value>` flag.
 *
 * Returns `Result.ok(undefined)` when the flag is unset so callers can skip
 * the configured permit resolver.
 */
const parseTokenFlag = (
  raw: unknown
): Result<string | undefined, ValidationError> => {
  if (raw === undefined) {
    return Result.ok();
  }
  if (typeof raw !== 'string') {
    return Result.err(new ValidationError('--token expects a string value'));
  }
  if (raw.length === 0) {
    return Result.err(new ValidationError('--token must not be empty'));
  }
  return Result.ok(raw);
};

/** Auto-derived flag for paginated trails: --all triggers iteration. */
const paginatePreset = (): CliFlag[] => [
  {
    default: false,
    description: 'Iterate all pages and aggregate results',
    name: 'all',
    required: false,
    type: 'boolean',
    variadic: false,
  },
];

const isJsonLikeDefault = (
  value: unknown
): value is readonly unknown[] | object =>
  Array.isArray(value) ||
  (value !== null &&
    typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype);

const defaultValuesEqual = (actual: unknown, expected: unknown): boolean => {
  if (Object.is(actual, expected)) {
    return true;
  }
  if (!isJsonLikeDefault(actual) || !isJsonLikeDefault(expected)) {
    return false;
  }
  try {
    return JSON.stringify(actual) === JSON.stringify(expected);
  } catch {
    return false;
  }
};

const isParsedDefaultValue = (
  defaultFlagValues: ReadonlyMap<string, unknown>,
  userSuppliedFlagKeys: ReadonlySet<string>,
  key: string,
  value: unknown
): boolean =>
  !userSuppliedFlagKeys.has(key) &&
  defaultFlagValues.has(key) &&
  defaultValuesEqual(value, defaultFlagValues.get(key));

const collectDefaultFlagValues = (
  flags: readonly CliFlag[]
): ReadonlyMap<string, unknown> => {
  const defaults = new Map<string, unknown>();
  for (const flag of flags) {
    if (flag.default !== undefined) {
      defaults.set(kebabToCamel(flag.name), flag.default);
    }
  }
  return defaults;
};

const normalizeFlagKeySet = (
  keys?: ReadonlySet<string> | undefined
): ReadonlySet<string> => {
  const normalized = new Set<string>();
  for (const key of keys ?? []) {
    normalized.add(kebabToCamel(key));
  }
  return normalized;
};

/** Merge parsed args and flags into an input record keyed by field name. */
const mergeArgsAndFlags = (
  fields: readonly Field[],
  metaFlagNames: ReadonlySet<string>,
  defaultFlagValues: ReadonlyMap<string, unknown>,
  userSuppliedFlagKeys: ReadonlySet<string>,
  structuredInput: Record<string, unknown>,
  parsedArgs: Record<string, unknown>,
  parsedFlags: Record<string, unknown>
): Record<string, unknown> => {
  const mergedInput: Record<string, unknown> = { ...structuredInput };
  const flagFields = fieldsByFlagKey(fields);
  // Only merge defined positional args — undefined means the user omitted it.
  for (const [key, value] of Object.entries(parsedArgs)) {
    if (value === undefined) {
      continue;
    }
    const field = fields.find((candidate) => candidate.name === key);
    mergedInput[key] = toFieldInput(field, value);
  }
  for (const [key, value] of Object.entries(parsedFlags)) {
    if (metaFlagNames.has(key) || value === undefined) {
      continue;
    }
    const field = flagFields.get(key);
    const name = field?.name ?? key;
    if (
      isParsedDefaultValue(defaultFlagValues, userSuppliedFlagKeys, key, value)
    ) {
      if (mergedInput[name] === undefined) {
        mergedInput[name] = value;
      }
      continue;
    }
    mergedInput[name] = toFieldInput(field, value);
  }
  return mergedInput;
};

/** Apply interactive prompting and merge results. */
const applyPrompting = async (
  fields: readonly Field[],
  mergedInput: Record<string, unknown>,
  flags: Record<string, unknown>,
  topoName: string,
  resolveInput?: InputResolver
): Promise<void> => {
  if (!resolveInput) {
    return;
  }
  const noInput = isInputPromptDisabled(flags, topoName);
  const resolved = await resolveInput(fields, mergedInput, { noInput });
  for (const [key, value] of Object.entries(resolved)) {
    if (value !== undefined && mergedInput[key] === undefined) {
      const field = fields.find((candidate) => candidate.name === key);
      mergedInput[key] = toFieldInput(field, value);
    }
  }
};

const selectStructuredInputFlags = (
  normalizedFlags: Record<string, unknown>,
  metaFlagNames: ReadonlySet<string>
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(normalizedFlags).filter(([key]) => metaFlagNames.has(key))
  );

const splitStructuredInlineJsonArg = (
  parsedArgs: Record<string, unknown>
): {
  readonly positionalInlineJson: unknown;
  readonly trailArgs: Record<string, unknown>;
} => {
  const {
    [STRUCTURED_INLINE_JSON_ARG_NAME]: positionalInlineJson,
    ...trailArgs
  } = parsedArgs;
  return { positionalInlineJson, trailArgs };
};

/**
 * Apply date-shortcut expansion in place over a merged-input record.
 *
 * Throws a `ValidationError` when any field carries a malformed
 * shortcut-shaped value so the surrounding `safeMergeInput` can forward
 * the failure through the standard onResult path.
 */
const applyDateShortcutsInPlace = (
  mergedInput: Record<string, unknown>,
  dateFields: readonly string[],
  dateFieldKinds: Readonly<Record<string, DateShortcutKind>>
): void => {
  if (dateFields.length === 0) {
    return;
  }
  const expansion = expandDateShortcuts(
    mergedInput,
    dateFields,
    new Date(),
    dateFieldKinds
  );
  if (!expansion.ok) {
    throw new ValidationError(expansion.message, {
      context: { field: expansion.field },
    });
  }
  for (const field of dateFields) {
    if (field in expansion.value) {
      mergedInput[field] = expansion.value[field];
    }
  }
};

const readTrailVersionFlag = (
  parsedFlags: Record<string, unknown>,
  metaFlagNames: ReadonlySet<string>
): TrailVersionReference | undefined => {
  if (!metaFlagNames.has('trailVersion')) {
    return undefined;
  }
  const value = parsedFlags['trailVersion'] ?? parsedFlags['trail-version'];
  return typeof value === 'string' || typeof value === 'number'
    ? value
    : undefined;
};

const resolveVersionFields = (
  trail: AnyTrail,
  currentFields: readonly Field[],
  parsedFlags: Record<string, unknown>,
  metaFlagNames: ReadonlySet<string>
): readonly Field[] => {
  const reference = readTrailVersionFlag(parsedFlags, metaFlagNames);
  if (reference === undefined) {
    return currentFields;
  }
  const resolved = resolveTrailVersion(trail, reference);
  if (resolved.isErr()) {
    // Execution owns the version error. Avoid prompting against an unrelated
    // current contract before that error is reported.
    return [];
  }
  return resolved.value.current
    ? currentFields
    : deriveFields(resolved.value.entry.input);
};

/** Apply the host's payload adapter. Throws so the caller reports the refusal. */
const adaptPayload = (
  payload: Record<string, unknown> | undefined,
  trail: AnyTrail,
  parsedArgs: Record<string, unknown>,
  adapt: AdaptCliStructuredInput | undefined
): Record<string, unknown> => {
  if (payload === undefined || adapt === undefined) {
    return payload ?? {};
  }
  const positional = Object.fromEntries(
    Object.entries(parsedArgs).filter(([, value]) => value !== undefined)
  );
  const adapted = adapt({ payload, positional, trail });
  if (adapted.isErr()) {
    throw adapted.error;
  }
  return { ...adapted.value };
};

const resolveMergedInput = async (
  fields: readonly Field[],
  trail: AnyTrail,
  metaFlagNames: ReadonlySet<string>,
  defaultFlagValues: ReadonlyMap<string, unknown>,
  userSuppliedFlagKeys: ReadonlySet<string>,
  dateFields: readonly string[],
  dateFieldKinds: Readonly<Record<string, DateShortcutKind>>,
  parsedArgs: Record<string, unknown>,
  parsedFlags: Record<string, unknown>,
  topoName: string,
  options?: DeriveCliCommandsOptions
): Promise<{
  readonly mergedInput: Record<string, unknown>;
  readonly usedStructuredInput: boolean;
}> => {
  const normalizedFlags = normalizeParsedFlags(parsedFlags);
  const structuredInputFlags = selectStructuredInputFlags(
    normalizedFlags,
    metaFlagNames
  );
  const { positionalInlineJson, trailArgs } =
    splitStructuredInlineJsonArg(parsedArgs);

  const structuredInput = await resolveStructuredInput(
    structuredInputFlags,
    positionalInlineJson
  );
  // Flags are derived from the current version, but the selected version's
  // fields decide which name, type and choices a value takes.
  const versionFields = resolveVersionFields(
    trail,
    fields,
    normalizedFlags,
    metaFlagNames
  );
  if (trail.versions !== undefined) {
    assertVersionChoices(
      fields,
      versionFields,
      Object.fromEntries(
        Object.entries(normalizedFlags).filter(
          ([key]) => userSuppliedFlagKeys.has(key) && !metaFlagNames.has(key)
        )
      )
    );
  }
  const mergedInput = mergeArgsAndFlags(
    versionFields,
    metaFlagNames,
    defaultFlagValues,
    userSuppliedFlagKeys,
    adaptPayload(
      structuredInput.payload,
      trail,
      trailArgs,
      options?.adaptStructuredInput
    ),
    trailArgs,
    normalizedFlags
  );
  await applyPrompting(
    versionFields,
    mergedInput,
    normalizedFlags,
    topoName,
    options?.resolveInput
  );
  applyDateShortcutsInPlace(mergedInput, dateFields, dateFieldKinds);
  return {
    mergedInput,
    usedStructuredInput: structuredInput.used,
  };
};

const maybeAddStructuredInputHint = (
  result: Result<unknown, Error>,
  shouldHintStructuredInput: boolean,
  usedStructuredInput: boolean
): Result<unknown, Error> => {
  if (
    !shouldHintStructuredInput ||
    result.isOk() ||
    !(result.error instanceof ValidationError) ||
    usedStructuredInput ||
    result.error.message.includes(STRUCTURED_INPUT_HINT)
  ) {
    return result;
  }

  const message = result.error.message.replace(/\.$/, '');
  return Result.err(
    new ValidationError(`${message}. ${STRUCTURED_INPUT_HINT}`, {
      cause: result.error,
      ...(result.error.context === undefined
        ? {}
        : { context: result.error.context }),
    })
  );
};

const safeMergeInput = async (
  ...args: Parameters<typeof resolveMergedInput>
): Promise<
  Result<
    { mergedInput: Record<string, unknown>; usedStructuredInput: boolean },
    Error
  >
> => {
  try {
    return Result.ok(await resolveMergedInput(...args));
  } catch (error: unknown) {
    return Result.err(
      error instanceof Error ? error : new Error(String(error))
    );
  }
};

/** Strip the --all meta flag from input so the trail's implementation never sees it. */
const stripAllFlag = (
  input: Record<string, unknown>
): Record<string, unknown> => {
  if (!('all' in input)) {
    return input;
  }
  const { all: _ignored, ...rest } = input;
  return rest;
};

/** Where the admitted permit came from, reported by `auth status`. */
interface CliPermitSource {
  readonly kind: 'flag' | 'launch';
  readonly label: string;
}

const buildTrailResources = (
  graph: Topo,
  t: AnyTrail,
  options: DeriveCliCommandsOptions | undefined,
  permit: BasePermit | undefined,
  permitSource: CliPermitSource | undefined
): ResourceOverrideMap | undefined => {
  const auth = getAuthLoginConfiguration(t);
  if (!auth) {
    return options?.resources;
  }
  return {
    [authLoginHostResource.id]: createCliLoginHost(
      auth,
      options?.login,
      options?.configValues,
      options?.resources,
      graph
    ),
    [authLogoutHostResource.id]: createCliLogoutHost(
      auth,
      options?.login,
      options?.configValues,
      options?.resources,
      graph
    ),
    [authStatusHostResource.id]: createCliStatusHost(
      auth,
      options?.login,
      options?.configValues,
      {
        appName: graph.name,
        ...(permit !== undefined && permitSource !== undefined
          ? { [permitSource.kind]: { label: permitSource.label, permit } }
          : {}),
        graph,
        resources: options?.resources,
      }
    ),
    ...options?.resources,
  };
};

/**
 * Run the trail once via `executeTrail`, returning the trail's Result.
 * Used both for non-paginated commands and as the per-page runner for
 * paginated `--all` iteration.
 */
const runTrailOnce = async (
  graph: Topo,
  t: AnyTrail,
  ctxOverrides: Partial<TrailContext> | undefined,
  options: DeriveCliCommandsOptions | undefined,
  input: Record<string, unknown>,
  dryRun: boolean | undefined,
  permit: BasePermit | undefined,
  version: TrailVersionReference | undefined,
  layerInputs: Readonly<Record<string, unknown>> | undefined,
  permitSource?: CliPermitSource | undefined
): Promise<Result<unknown, Error>> => {
  const resources = buildTrailResources(
    graph,
    t,
    options,
    permit,
    permitSource
  );
  return await executeTrail(t, input, {
    configValues: options?.configValues,
    createContext: options?.createContext,
    ctx: withSurfaceLayerNames('cli', options?.layers ?? [], ctxOverrides),
    dryRun,
    ...(layerInputs === undefined || Object.keys(layerInputs).length === 0
      ? {}
      : { layerInputs }),
    ...(permit === undefined ? {} : { permit }),
    resources,
    surfaceLayers: options?.layers,
    topo: graph,
    topoLayers: graph.layers,
    ...(version === undefined ? {} : { version }),
  });
};

/**
 * Read the parsed `--dry-run` flag value.
 *
 * Accepts both the kebab-case (`'dry-run'`) and camelCase (`'dryRun'`)
 * forms so callers don't have to normalize before invoking `execute`.
 * Returns `undefined` when the flag is absent so custom context factories can
 * provide their own `ctx.dryRun` default.
 */
const readDryRunFlag = (
  parsedFlags: Record<string, unknown>,
  metaFlagNames: ReadonlySet<string>
): boolean | undefined => {
  if (!metaFlagNames.has('dryRun')) {
    return undefined;
  }
  if (parsedFlags['dryRun'] === true || parsedFlags['dry-run'] === true) {
    return true;
  }
  if (parsedFlags['dryRun'] === false || parsedFlags['dry-run'] === false) {
    return false;
  }
  return undefined;
};

/**
 * Decide whether `--dry-run` is the trail's own input field or a request to
 * the surface. Flags are derived from the current version, so a call that
 * selects another version asks that version's input instead.
 */
const resolveDryRunFlag = (
  t: AnyTrail,
  trailVersion: TrailVersionReference | undefined,
  parsedFlags: Record<string, unknown>,
  userSuppliedFlagKeys: ReadonlySet<string>,
  excludeKeys: ReadonlySet<string>
): {
  readonly dryRun: boolean | undefined;
  readonly excludeKeys: ReadonlySet<string>;
} => {
  const resolved = resolveTrailVersion(t, trailVersion);
  const owned = trailDeclaresInputField(t, 'dryRun', trailVersion);
  if (
    resolved.isErr() ||
    resolved.value.current ||
    owned !== excludeKeys.has('dryRun')
  ) {
    return { dryRun: readDryRunFlag(parsedFlags, excludeKeys), excludeKeys };
  }
  if (owned) {
    const inputKeys = new Set(excludeKeys);
    inputKeys.delete('dryRun');
    return { dryRun: undefined, excludeKeys: inputKeys };
  }
  // The current version's field may hold any type, so only `false` means no.
  const value = parsedFlags['dryRun'] ?? parsedFlags['dry-run'];
  return {
    dryRun:
      userSuppliedFlagKeys.has('dryRun') && value !== undefined
        ? value !== false
        : undefined,
    excludeKeys: new Set([...excludeKeys, 'dryRun']),
  };
};

/**
 * Decide whether the executor should iterate this invocation.
 *
 * Iteration kicks in when the trail's output schema matches the paginated
 * shape AND the user passed `--all`.
 */
const shouldIteratePages = (
  t: AnyTrail,
  parsedFlags: Record<string, unknown>,
  metaFlagNames: ReadonlySet<string>
): boolean =>
  metaFlagNames.has('all') &&
  isPaginatedOutput(t) &&
  parsedFlags['all'] === true;

interface IterationOutcome {
  readonly aggregated: boolean;
  readonly result: Result<unknown, Error>;
  readonly streamed: boolean;
}

/**
 * Drain a paginated trail across pages and return the aggregated/streamed
 * outcome. The base input is what the user provided (after merging args +
 * flags); the iteration helper rewrites the cursor field per page.
 */
const runPaginatedIteration = async (
  graph: Topo,
  t: AnyTrail,
  ctxOverrides: Partial<TrailContext> | undefined,
  options: DeriveCliCommandsOptions | undefined,
  baseInput: Record<string, unknown>,
  jsonl: boolean,
  dryRun: boolean | undefined,
  permit: BasePermit | undefined,
  version: TrailVersionReference | undefined,
  layerInputs: Readonly<Record<string, unknown>> | undefined
): Promise<IterationOutcome> => {
  if (!inputHasCursorField(t)) {
    return {
      aggregated: false,
      result: Result.err(
        new ValidationError(
          `Trail '${t.id}' has paginated output but no 'cursor' field on its input schema; cannot iterate with --all.`,
          { context: { trailId: t.id } }
        )
      ),
      streamed: false,
    };
  }
  const result = await iteratePages({
    baseInput: stripAllFlag(baseInput),
    cursorField: 'cursor',
    onItem: jsonl ? writeJsonLine : undefined,
    runPage: (input) =>
      runTrailOnce(
        graph,
        t,
        ctxOverrides,
        options,
        input,
        dryRun,
        permit,
        version,
        layerInputs
      ),
  });
  const streamed = jsonl && result.isOk();
  return { aggregated: !jsonl && result.isOk(), result, streamed };
};

/**
 * Read the `--dev-permit` boolean flag, accepting either the kebab-case
 * (`'dev-permit'`) or camelCase (`'devPermit'`) form so callers don't
 * have to normalize.
 */
const readDevPermitFlag = (parsedFlags: Record<string, unknown>): boolean =>
  parsedFlags['devPermit'] === true || parsedFlags['dev-permit'] === true;

/**
 * Reconcile `--permit`, `--token`, and `--dev-permit` into a single
 * `BasePermit | undefined` for the execution pipeline.
 *
 * The CLI parses its flags into candidates and hands them to the shared
 * reconciliation in `@ontrails/permits` on the `in-process` posture: the
 * three flags are mutually exclusive (`ValidationError`, exit 1), `--token`
 * is verified through `resolvePermitFromToken` (failures map to `AuthError`,
 * exit 9), and `--permit` / `--dev-permit` are asserted kinds admitted under
 * the host policy (`assertedKinds`, derived from the topo when omitted) with
 * `asserted` or `synthetic` admission stamped on the permit. When none of the
 * three registered meta flags are supplied, the host's `launchCredentials` are
 * the candidates instead; without either the caller is anonymous. Parsed
 * values with the same names are ignored when the command did not render the
 * corresponding meta flag, allowing trails to own fields such as `token`.
 */
interface ResolvedCliPermit {
  readonly permitSource?: CliPermitSource | undefined;
  readonly permit?: BasePermit | undefined;
}

const LAUNCH_PERMIT_LABEL = 'launchCredentials.permit';
const LAUNCH_TOKEN_LABEL = 'launchCredentials.token';

const resolvePermitSource = (
  hasPermitFlag: boolean,
  hasTokenFlag: boolean,
  hasDevPermitFlag: boolean,
  launch: CliLaunchCredentials | undefined
): CliPermitSource | undefined => {
  if (hasPermitFlag) {
    return { kind: 'flag', label: '--permit' };
  }
  if (hasTokenFlag) {
    return { kind: 'flag', label: '--token' };
  }
  if (hasDevPermitFlag) {
    return { kind: 'flag', label: '--dev-permit' };
  }
  if (launch?.permit !== undefined) {
    return { kind: 'launch', label: LAUNCH_PERMIT_LABEL };
  }
  if (launch?.token !== undefined) {
    return { kind: 'launch', label: LAUNCH_TOKEN_LABEL };
  }
  return undefined;
};

const createTokenResolver =
  (
    ctxOverrides: Partial<TrailContext> | undefined
  ): ResolveCliPermitFromToken =>
  (input) =>
    resolvePermitFromBearerToken({
      bearerToken: input.token,
      configValues: input.configValues,
      env:
        ctxOverrides?.env ??
        (process.env as Record<string, string | undefined>),
      graph: input.graph,
      missingAuthResourceMessage:
        '--token requires an auth adapter. Register authResource from @ontrails/permits in your topo.',
      nullPermitMessage: 'Auth adapter did not produce a permit for --token',
      requestId: input.requestId,
      resources: input.resources,
      surface: 'cli',
    });

const SEEDED_PERMIT_DIAGNOSTIC =
  '[ontrails:cli] A createContext permit was discarded. createContext seeds execution context, never identity: a CLI host passes its permit or token in launchCredentials (see docs/migration/permit-identity.md).';

/** Whether this host can check a bearer token at all. */
const canVerifyToken = (
  graph: Topo,
  options: DeriveCliCommandsOptions | undefined
): boolean =>
  options?.resolvePermitFromToken !== undefined ||
  Object.hasOwn(options?.resources ?? {}, AUTH_RESOURCE_ID) ||
  graph.getResource(AUTH_RESOURCE_ID) !== undefined;

/**
 * The option that takes a token on this command: the flag when the command has
 * one, or the host's own setting when the host supplied the refused permit.
 */
const deriveTokenLabel = (
  graph: Topo,
  metaFlagNames: ReadonlySet<string>,
  permitSource: CliPermitSource | undefined,
  options: DeriveCliCommandsOptions | undefined
): string | undefined => {
  if (!canVerifyToken(graph, options)) {
    return undefined;
  }
  if (metaFlagNames.has('token')) {
    return '--token';
  }
  return permitSource?.kind === 'launch' ? LAUNCH_TOKEN_LABEL : undefined;
};

/** The permit flags that could satisfy a refusal for the given scopes. */
const deriveGrantFlags = (
  graph: Topo,
  metaFlagNames: ReadonlySet<string>,
  options: DeriveCliCommandsOptions | undefined
): ((scopes: readonly string[]) => readonly CliGrantFlag[]) => {
  const policy = deriveAssertedKindsPolicy(graph, options?.assertedKinds);
  const { maxScopes } = policy;
  return (scopes) => [
    ...(metaFlagNames.has('permit') &&
    policy.allow &&
    scopes.every((scope) => maxScopes?.includes(scope) ?? true)
      ? (['--permit'] as const)
      : []),
    ...(metaFlagNames.has('token') && canVerifyToken(graph, options)
      ? (['--token'] as const)
      : []),
  ];
};

/** The host's own candidates, reconciled only when no permit flag was given. */
const launchCandidates = (
  credentials: CliLaunchCredentials | undefined
): Result<PermitCandidates, ValidationError> => {
  const permit =
    credentials?.permit === undefined
      ? Result.ok<BasePermit | undefined>()
      : parsePermitShape(credentials.permit, LAUNCH_PERMIT_LABEL);
  if (permit.isErr()) {
    return permit;
  }
  // Keep the host's own fields, such as roles, which the base shape drops.
  return Result.ok({
    ...(permit.value === undefined
      ? {}
      : {
          inline: {
            label: LAUNCH_PERMIT_LABEL,
            permit: { ...credentials?.permit, ...permit.value },
          },
        }),
    ...(credentials?.token === undefined
      ? {}
      : {
          credential: {
            bearerToken: credentials.token,
            label: LAUNCH_TOKEN_LABEL,
          },
        }),
  });
};

const resolvePermitForExecution = async (
  graph: Topo,
  parsedFlags: Record<string, unknown>,
  metaFlagNames: ReadonlySet<string>,
  ctxOverrides: Partial<TrailContext> | undefined,
  options: DeriveCliCommandsOptions | undefined
): Promise<Result<ResolvedCliPermit, Error>> => {
  const permitParsed = metaFlagNames.has('permit')
    ? parsePermitFlag(parsedFlags['permit'])
    : Result.ok<BasePermit | undefined>();
  if (permitParsed.isErr()) {
    return permitParsed;
  }
  const tokenParsed = metaFlagNames.has('token')
    ? parseTokenFlag(parsedFlags['token'])
    : Result.ok<string | undefined>();
  if (tokenParsed.isErr()) {
    return tokenParsed;
  }
  const devPermit =
    metaFlagNames.has('devPermit') && readDevPermitFlag(parsedFlags);
  const permitSource = resolvePermitSource(
    Boolean(permitParsed.value),
    Boolean(tokenParsed.value),
    devPermit,
    options?.launchCredentials
  );
  const requestId = Bun.randomUUIDv7();
  const resolveFromToken =
    options?.resolvePermitFromToken ?? createTokenResolver(ctxOverrides);
  const flagCandidates: PermitCandidates = {
    ...(permitParsed.value === undefined
      ? {}
      : { inline: { label: '--permit', permit: permitParsed.value } }),
    ...(tokenParsed.value === undefined
      ? {}
      : { credential: { bearerToken: tokenParsed.value, label: '--token' } }),
    ...(devPermit ? { synthetic: { label: '--dev-permit' } } : {}),
  };
  const candidates =
    Object.keys(flagCandidates).length === 0
      ? launchCandidates(options?.launchCredentials)
      : Result.ok(flagCandidates);
  if (candidates.isErr()) {
    return candidates;
  }
  const reconciled = await reconcilePermit({
    candidates: candidates.value,
    graph,
    policy: options?.assertedKinds,
    posture: 'in-process',
    requestId,
    surface: 'cli',
    tokenLabel: deriveTokenLabel(graph, metaFlagNames, permitSource, options),
    verifierName: 'resolvePermitFromToken',
    verify: async (input) =>
      await resolveFromToken({
        configValues: options?.configValues,
        graph,
        requestId: input.requestId,
        resources: options?.resources,
        token: input.bearerToken ?? '',
      }),
  });
  if (reconciled.isErr()) {
    return reconciled;
  }
  return Result.ok({
    permit: reconciled.value,
    permitSource: reconciled.value === undefined ? undefined : permitSource,
  });
};

// ---------------------------------------------------------------------------
// Layer flag rendering (TRL-473)
// ---------------------------------------------------------------------------

/**
 * Per-layer flag rendering: the rendered flags plus the routing map that
 * sends parsed flag values back into the layer's runtime input slot.
 */
interface LayerFlagRendering {
  /** The rendered `CliFlag` set contributed by this layer. */
  readonly flags: readonly CliFlag[];
  /** The layer input schema, kept so omitted CLI flags can still materialize defaults. */
  readonly input: LayerInputSchema;
  /**
   * Map from camelCase parsed-flag key to the layer-input field the
   * value should be assigned to. Used by the executor to rebuild the
   * per-layer input record before calling `executeTrail`.
   */
  readonly routing: ReadonlyMap<string, Field>;
  readonly layerName: string;
}

/**
 * Collect every typed layer attached to a trail, in the same composition
 * order the executor uses (topo → surface → trail). Layers without an
 * `input` schema are skipped — they have nothing to render.
 *
 * Thin adapter over the surface-agnostic `collectAttachedTypedLayers`
 * helper from `@ontrails/core` so the CLI continues to operate on a flat
 * `readonly Layer[]` while every surface shares one collection rule.
 */
const collectAttachedTypedLayers = (
  graph: Topo,
  t: AnyTrail,
  options?: DeriveCliCommandsOptions
): readonly Layer[] =>
  collectTypedLayers(graph, t, options?.layers).map(({ layer }) => layer);

/**
 * Emit the deprecation-style stderr warning fired when a layer flag is
 * renamed because of a collision. Using `process.stderr.write` follows
 * the same boundary used elsewhere in the CLI surface.
 */
const warnLayerFlagRenamed = (
  layerName: string,
  originalName: string,
  renamedName: string,
  reason: string
): void => {
  process.stderr.write(
    `[trails] layer "${layerName}" flag --${originalName} renamed to --${renamedName} (${reason})\n`
  );
};

/**
 * Render a single layer's `input` schema onto a CLI flag set, applying
 * the deterministic collision rename rule.
 *
 * Collision rule: if the layer's derived flag name (after kebab-casing)
 * conflicts with an already-claimed flag name (trail-derived flag,
 * meta flag, or a previous layer's flag), the field is renamed to
 * `<layerNameKebab>-<fieldKebab>`. Renames emit a one-line warning to
 * stderr so the operator can see the rendered name.
 */
const renderSingleLayerFlags = (
  layer: Layer,
  claimedFlagNames: Set<string>,
  warnOnRename = true
): LayerFlagRendering => {
  if (layer.input === undefined) {
    throw new Error(
      `Cannot render CLI flags for layer '${layer.name}' without an input schema.`
    );
  }
  const layerInput = layer.input;
  const layerFields = deriveFields(layer.input);
  const layerKebab = toKebab(layer.name);
  const flags: CliFlag[] = [];
  const routing = new Map<string, Field>();

  for (const field of layerFields) {
    const [flag] = toFlags([field]);
    if (flag === undefined) {
      continue;
    }
    const rendering = renderLayerFieldName(
      layer.name,
      flag.name,
      flag.name,
      `${layerKebab}-${flag.name}`,
      claimedFlagNames,
      LAYER_FIELD_RESERVED_NAMES_KEBAB
    );
    const claimedKebab = rendering.claimedName;
    const claimedCamel = kebabToCamel(claimedKebab);
    if (rendering.renamed) {
      if (warnOnRename) {
        const reason =
          rendering.reason === 'reserved-name'
            ? `--${rendering.originalName} collides with a CLI meta flag`
            : `--${rendering.originalName} collides with another flag`;
        warnLayerFlagRenamed(
          layer.name,
          rendering.originalName,
          rendering.claimedName,
          reason
        );
      }
      flags.push({ ...flag, name: claimedKebab });
    } else {
      flags.push(flag);
    }
    routing.set(claimedCamel, field);
  }

  return { flags, input: layerInput, layerName: layer.name, routing };
};

/**
 * Render every attached layer's input schema onto the command's flag set.
 *
 * Returns the full list of layer-derived flags (in composition order) plus
 * the per-layer routing maps the executor needs to partition parsed flag
 * values back into per-layer input objects.
 */
const renderLayerFlags = (
  attachedLayers: readonly Layer[],
  trailDerivedFlagNames: ReadonlySet<string>,
  warnOnRename = true
): {
  readonly flags: readonly CliFlag[];
  readonly renderings: readonly LayerFlagRendering[];
} => {
  const claimed = new Set<string>(trailDerivedFlagNames);
  const allFlags: CliFlag[] = [];
  const renderings: LayerFlagRendering[] = [];
  for (const layer of attachedLayers) {
    const rendering = renderSingleLayerFlags(layer, claimed, warnOnRename);
    if (rendering.flags.length === 0) {
      continue;
    }
    allFlags.push(...rendering.flags);
    renderings.push(rendering);
  }
  return { flags: allFlags, renderings };
};

/**
 * Build the `layerInputs` map from parsed flags using each layer's
 * rendering routing table. Only includes layers that actually received
 * at least one parsed value, so tests can assert presence cleanly.
 */
const buildLayerInputs = (
  renderings: readonly LayerFlagRendering[],
  parsedFlags: Record<string, unknown>
): Record<string, unknown> => {
  const result: Record<string, unknown> = {};
  for (const rendering of renderings) {
    const layerInput: Record<string, unknown> = {};
    let received = false;
    for (const [parsedKey, field] of rendering.routing) {
      const value = parsedFlags[parsedKey];
      if (value === undefined) {
        continue;
      }
      layerInput[field.name] = toFieldInput(field, value);
      received = true;
    }
    if (received) {
      result[rendering.layerName] = layerInput;
      continue;
    }
    if (rendering.input.safeParse({}).success) {
      result[rendering.layerName] = {};
    }
  }
  return result;
};

/**
 * Collect every camelCase key that any layer rendering uses —
 * those are flag names the executor must keep out of the trail's input
 * record (alongside the existing meta flags).
 */
const collectLayerMappedKeys = (
  renderings: readonly LayerFlagRendering[]
): ReadonlySet<string> => {
  const keys = new Set<string>();
  for (const rendering of renderings) {
    for (const key of rendering.routing.keys()) {
      keys.add(key);
    }
  }
  return keys;
};

const resolveExecutedTrailVersion = (
  t: AnyTrail,
  trailVersion: TrailVersionReference | undefined
): ActionResultResolvedVersion | undefined => {
  if (t.version === undefined && trailVersion === undefined) {
    return undefined;
  }
  const resolved = resolveTrailVersion(t, trailVersion);
  if (resolved.isErr() || resolved.value.version === undefined) {
    return undefined;
  }
  return {
    current: resolved.value.current,
    ...(resolved.value.marker === undefined
      ? {}
      : { marker: resolved.value.marker }),
    version: resolved.value.version,
  };
};

/**
 * Apply the `--cwd` surface flag to the caller's context. A relative path
 * resolves against the directory the command would otherwise run in. The flag
 * belongs to a layer or to the selected trail version instead when that
 * declares its own `cwd` field.
 */
const resolveCwdFlag = (
  t: AnyTrail,
  trailVersion: TrailVersionReference | undefined,
  parsedFlags: Record<string, unknown>,
  excludeKeys: ReadonlySet<string>,
  layerRenderings: readonly LayerFlagRendering[],
  callerContext: Partial<TrailContext> | undefined,
  options: DeriveCliCommandsOptions | undefined,
  createContext: DeriveCliCommandsOptions['createContext']
): {
  readonly context: Result<Partial<TrailContext> | undefined, ValidationError>;
  readonly createContext: DeriveCliCommandsOptions['createContext'];
  readonly excludeKeys: ReadonlySet<string>;
} => {
  const isOffered =
    excludeKeys.has('cwd') ||
    options?.presets?.flat().some((flag) => flag.name === 'cwd') === true;
  const unchanged = {
    context: Result.ok(callerContext),
    createContext,
    excludeKeys: isOffered ? new Set([...excludeKeys, 'cwd']) : excludeKeys,
  };
  if (!isOffered || layerRenderings.some(({ routing }) => routing.has('cwd'))) {
    return unchanged;
  }
  if (trailDeclaresInputField(t, 'cwd', trailVersion)) {
    const inputKeys = new Set(excludeKeys);
    inputKeys.delete('cwd');
    return { ...unchanged, excludeKeys: inputKeys };
  }
  const { cwd } = parsedFlags;
  if (cwd === undefined) {
    return unchanged;
  }
  if (typeof cwd !== 'string' || cwd.trim() === '') {
    const error = new ValidationError('--cwd requires a directory path');
    return { ...unchanged, context: Result.err(error) };
  }
  if (callerContext?.cwd !== undefined) {
    const context = { ...callerContext, cwd: resolve(callerContext.cwd, cwd) };
    return { ...unchanged, context: Result.ok(context) };
  }
  // Only the context the command is about to create knows its directory.
  return {
    ...unchanged,
    createContext: async () => {
      const context = (await createContext?.()) ?? createTrailContext();
      return { ...context, cwd: resolve(context.cwd ?? process.cwd(), cwd) };
    },
  };
};

/** Create the execute function for a CLI command. */
const createExecute =
  (
    graph: Topo,
    t: AnyTrail,
    fields: readonly Field[],
    trailInputExcludeKeys: ReadonlySet<string>,
    defaultFlagValues: ReadonlyMap<string, unknown>,
    dateFields: readonly string[],
    dateFieldKinds: Readonly<Record<string, DateShortcutKind>>,
    shouldHintStructuredInput: boolean,
    layerRenderings: readonly LayerFlagRendering[],
    defaults?: DeriveCliCommandsOptions
  ) =>
  async (
    parsedArgs: Record<string, unknown>,
    parsedFlags: Record<string, unknown>,
    callerContext?: Partial<TrailContext>,
    executeOptions?: CliCommandExecuteOptions
  ): Promise<Result<unknown, Error>> => {
    const progress = executeOptions?.defaultProgress;
    const seedContext = withoutSeededPermit(
      defaults?.createContext,
      SEEDED_PERMIT_DIAGNOSTIC
    );
    const userSuppliedFlagKeys = normalizeFlagKeySet(
      executeOptions?.userSuppliedFlagKeys ?? new Set(Object.keys(parsedFlags))
    );
    const trailVersion = readTrailVersionFlag(
      parsedFlags,
      trailInputExcludeKeys
    );
    const dryRunFlag = resolveDryRunFlag(
      t,
      trailVersion,
      parsedFlags,
      userSuppliedFlagKeys,
      trailInputExcludeKeys
    );
    const { dryRun } = dryRunFlag;
    const {
      context: cwdContext,
      createContext,
      excludeKeys,
    } = resolveCwdFlag(
      t,
      trailVersion,
      parsedFlags,
      dryRunFlag.excludeKeys,
      layerRenderings,
      callerContext,
      defaults,
      seedContext
    );
    const options =
      progress === undefined
        ? { ...defaults, createContext }
        : {
            ...defaults,
            createContext: async () => {
              const context = (await createContext?.()) ?? createTrailContext();
              return context.progress === undefined
                ? { ...context, progress }
                : context;
            },
          };
    const ctxOverrides = cwdContext.isOk() ? cwdContext.value : callerContext;
    const merged = cwdContext.isErr()
      ? cwdContext
      : await safeMergeInput(
          fields,
          t,
          excludeKeys,
          defaultFlagValues,
          userSuppliedFlagKeys,
          dateFields,
          dateFieldKinds,
          parsedArgs,
          parsedFlags,
          graph.name,
          options
        );
    if (merged.isErr()) {
      await reportResult(options, executeOptions, {
        args: parsedArgs,
        flags: parsedFlags,
        input: { ...parsedArgs, ...parsedFlags },
        result: merged,
        topoName: graph.name,
        trail: t,
      });
      return merged;
    }
    const { mergedInput, usedStructuredInput } = merged.value;

    const permitResolution = await resolvePermitForExecution(
      graph,
      parsedFlags,
      excludeKeys,
      ctxOverrides,
      options
    );
    if (permitResolution.isErr()) {
      const errResult: Result<unknown, Error> = Result.err(
        permitResolution.error
      );
      await reportResult(options, executeOptions, {
        args: parsedArgs,
        flags: parsedFlags,
        input: mergedInput,
        result: errResult,
        topoName: graph.name,
        trail: t,
      });
      return errResult;
    }
    const { permit, permitSource } = permitResolution.value;

    // Partition parsed flags into per-layer input objects via the
    // rendering routing tables. Rendered camelCase keys are normalized
    // first because Commander emits camelCase-looking keys, but tests and
    // adapters may pass either kebab- or camelCase.
    const normalizedFlags = normalizeParsedFlags(parsedFlags);
    const layerInputs = buildLayerInputs(layerRenderings, normalizedFlags);

    const resolvedVersion = resolveExecutedTrailVersion(t, trailVersion);
    let result: Result<unknown, Error>;
    let streamed = false;
    let aggregated = false;
    if (shouldIteratePages(t, parsedFlags, excludeKeys)) {
      const outcome = await runPaginatedIteration(
        graph,
        t,
        ctxOverrides,
        options,
        mergedInput,
        deriveOutputMode(parsedFlags, graph.name).mode === 'jsonl',
        dryRun,
        permit,
        trailVersion,
        layerInputs
      );
      ({ aggregated, result, streamed } = outcome);
    } else {
      result = await runTrailOnce(
        graph,
        t,
        ctxOverrides,
        options,
        excludeKeys.has('all') ? stripAllFlag(mergedInput) : mergedInput,
        dryRun,
        permit,
        trailVersion,
        layerInputs,
        permitSource
      );
    }

    // Structured output keeps stderr quiet for the program reading it.
    if (
      dryRun === true &&
      result.isOk() &&
      deriveOutputMode(parsedFlags, graph.name).mode === 'text'
    ) {
      process.stderr.write('Dry run: nothing was changed.\n');
    }

    const finalResult = maybeAddStructuredInputHint(
      result,
      shouldHintStructuredInput,
      usedStructuredInput
    );

    // Pass validated (coerced/transformed) input to onResult on success,
    // raw merged input on validation failure.
    const reportInput = finalResult.isOk()
      ? (t.input.safeParse(mergedInput).data ?? mergedInput)
      : mergedInput;

    await reportResult(options, executeOptions, {
      ...(aggregated ? { aggregated: true } : {}),
      args: parsedArgs,
      flags: parsedFlags,
      input: reportInput,
      permit,
      ...(resolvedVersion === undefined ? {} : { resolvedVersion }),
      result: finalResult,
      streamed,
      topoName: graph.name,
      trail: t,
    });
    return finalResult;
  };

/** Fields of each older version that can still run. */
const olderVersionFields = (t: AnyTrail): readonly (readonly Field[])[] =>
  Object.keys(t.versions ?? {}).flatMap((version) => {
    const resolved = resolveTrailVersion(t, Number(version));
    return resolved.isErr() || resolved.value.current
      ? []
      : [deriveFields(resolved.value.entry.input)];
  });

/** Derive and merge flags for a trail. */
const buildFlags = (
  t: AnyTrail,
  fields: readonly Field[],
  graph: Topo | undefined,
  options?: DeriveCliCommandsOptions
): CliFlag[] => {
  let flags = withOlderChoices(
    toFlags(fields, t.fields),
    olderVersionFields(t)
  );
  if (supportsStructuredInput(t.input)) {
    flags = mergeStructuredInputFlags(flags);
  }
  if (isPaginatedOutput(t) && inputHasCursorField(t)) {
    flags = mergeFlags(paginatePreset(), flags);
  }
  if (
    (t.id === 'auth.status' || t.id === 'auth.logout') &&
    getAuthLoginConfiguration(t) !== undefined
  ) {
    flags = mergeFlags(outputModePreset(), flags);
  }
  if (options?.resolveInput) {
    // Keep the schema's noInput value available through structured input
    // without letting it capture Commander's prompt-control option.
    flags = flags.filter((flag) => kebabToCamel(flag.name) !== 'noInput');
    flags.push({
      description: 'Do not prompt for missing input',
      name: 'no-input',
      required: false,
      role: 'prompt-control',
      type: 'boolean',
      variadic: false,
    });
  }
  if (options?.presets) {
    flags = mergeFlags(options.presets.flat(), flags);
  }
  if (t.version !== undefined) {
    flags = mergeFlags(trailVersionPreset(), flags);
  }
  if (offersDryRun(t, graph)) {
    flags = mergeFlags(dryRunPreset(), flags);
  }
  return flags;
};

/** Convert a field to a positional CliArg. */
/** Convert a field to a positional CliArg. Always optional because the flag alias is an alternative. */
const fieldToArg = (field: Field): CliArg => ({
  description: field.label,
  name: field.name,
  required: false,
  variadic: false,
});

/**
 * Derive positional args from a trail's `args` declaration and fields.
 *
 * - `args: false` — explicit suppression, no positional args.
 * - `args: string[]` — use the declared order for strings and string enums.
 * - `args: undefined` — heuristic: if exactly one required string field with
 *   no default exists, auto-promote it to positional.
 *
 * Positional args preserve `trail.args` order (not alphabetical) because
 * position is semantically meaningful in CLI usage.
 */
const derivePositionalArgs = (
  trail: AnyTrail,
  fields: readonly Field[]
): { readonly args: CliArg[] } => {
  // Explicit suppression (false or empty array)
  if (
    trail.args === false ||
    (Array.isArray(trail.args) && trail.args.length === 0)
  ) {
    return { args: [] };
  }

  // Explicit args declaration — use the order from the array
  if (trail.args !== undefined && trail.args.length > 0) {
    const stringFieldNames = new Set(
      fields
        .filter((f) => f.type === 'string' || f.type === 'enum')
        .map((f) => f.name)
    );
    const validArgs = trail.args
      .filter((name) => stringFieldNames.has(name))
      .map((name) => fields.find((f) => f.name === name))
      .filter((f): f is Field => f !== undefined)
      .map(fieldToArg);
    return { args: validArgs };
  }

  // Heuristic: single required string with no default
  const candidates = fields.filter(
    (f) =>
      f.type === 'string' &&
      f.required &&
      f.nullable !== true &&
      f.default === undefined
  );
  if (candidates.length === 1 && candidates[0]) {
    return {
      args: [fieldToArg(candidates[0])],
    };
  }

  return { args: [] };
};

const addStructuredInlineJsonArg = (
  args: readonly CliArg[],
  shouldAdd: boolean
): CliArg[] => (shouldAdd ? [...args, STRUCTURED_INLINE_JSON_ARG] : [...args]);

const buildTrailCliFlagState = (
  graph: Topo | undefined,
  t: AnyTrail,
  options?: DeriveCliCommandsOptions,
  warnOnRename = true
): {
  readonly fields: readonly Field[];
  readonly flags: CliFlag[];
  readonly layerRendering: {
    readonly flags: readonly CliFlag[];
    readonly renderings: readonly LayerFlagRendering[];
  };
  readonly trailFlags: CliFlag[];
} => {
  const fields = deriveFields(t.input, t.fields);
  // All fields generate flags — positional fields keep their --flag alias
  const trailFlags = buildFlags(t, fields, graph, options);
  const attachedTypedLayers =
    graph === undefined ? [] : collectAttachedTypedLayers(graph, t, options);
  const claimedFlagKebabs = new Set<string>(trailFlags.map((f) => f.name));
  const layerRendering = renderLayerFlags(
    attachedTypedLayers,
    claimedFlagKebabs,
    warnOnRename
  );
  return {
    fields,
    flags: [...trailFlags, ...layerRendering.flags],
    layerRendering,
    trailFlags,
  };
};

/**
 * Derive the full effective CLI flag set for a trail, including startup presets and attached layer flags.
 *
 * @example
 * ```ts
 * import { Result, trail } from '@ontrails/core';
 * import { deriveTrailCliFlags } from '@ontrails/cli';
 * import { z } from 'zod';
 *
 * const itemCreate = trail('item.create', {
 *   implementation: () => Result.ok({ id: '1' }),
 *   input: z.object({ name: z.string() }),
 *   intent: 'write',
 *   output: z.object({ id: z.string() }),
 * });
 *
 * const flags = deriveTrailCliFlags(itemCreate);
 * ```
 */
export const deriveTrailCliFlags = (
  t: AnyTrail,
  options?: DeriveCliCommandsOptions & { readonly graph?: Topo | undefined }
): readonly CliFlag[] =>
  buildTrailCliFlagState(options?.graph, t, options, false).flags;

/** Convert a trail into a CLI command when it is publicly exposed. */
const toCliCommand = (
  graph: Topo,
  t: AnyTrail,
  surfaceBindings: ResolvedCliOverlayBindings,
  options?: DeriveCliCommandsOptions
): CliCommand => {
  const { fields, flags, layerRendering, trailFlags } = buildTrailCliFlagState(
    graph,
    t,
    options
  );
  const structuredInputReservedNames = supportsStructuredInput(t.input)
    ? RESERVED_STRUCTURED_INPUT_META_FLAGS
    : new Set<string>();
  const derivedFlagNames = new Set(
    toFlags(fields)
      .map((flag) => kebabToCamel(flag.name))
      .filter((name) => !structuredInputReservedNames.has(name))
  );
  const metaFlagNames = new Set([
    // Known even when the flag is not offered, so a dry run asked for anyway
    // reaches the executor and is refused rather than dropped.
    ...(derivedFlagNames.has('dryRun') ? [] : ['dryRun']),
    ...trailFlags
      .map((flag) => kebabToCamel(flag.name))
      .filter(
        (name) =>
          (options?.resolveInput !== undefined && name === 'noInput') ||
          ((name === 'cwd' || LAYER_FIELD_RESERVED_NAMES.has(name)) &&
            !derivedFlagNames.has(name))
      ),
  ]);
  const defaultFlagValues = collectDefaultFlagValues(flags);
  const layerMappedKeys = collectLayerMappedKeys(layerRendering.renderings);
  // The executor strips both meta flags and layer-mapped flag values from
  // the trail input so layer-only flags never reach trail validation.
  const trailInputExcludeKeys = new Set<string>([
    ...metaFlagNames,
    ...layerMappedKeys,
  ]);

  // A flag cannot spell null, so a nullable field still needs JSON input.
  const shouldHintStructuredInput = hasStructuredOnlyFields(
    t.input,
    fields.filter((field) => field.nullable !== true).length
  );
  const { args: derivedArgs } = derivePositionalArgs(t, fields);
  const args = addStructuredInlineJsonArg(
    derivedArgs,
    shouldHintStructuredInput
  );
  const dateFields = detectDateFields(t.input);
  const dateFieldKinds = detectDateFieldKinds(t.input);
  const versions = deriveSurfaceTrailVersionRenderings(t);
  const cliRendering = deriveTrailCliCommandRendering(t, {
    aliasSource: 'surface',
    aliases: surfaceBindings.aliases?.[t.id],
    ...(surfaceBindings.cliShortcuts === undefined
      ? {}
      : { cliShortcuts: surfaceBindings.cliShortcuts }),
  });

  return {
    args,
    description: t.description,
    execute: createExecute(
      graph,
      t,
      fields,
      trailInputExcludeKeys,
      defaultFlagValues,
      dateFields,
      dateFieldKinds,
      shouldHintStructuredInput,
      layerRendering.renderings,
      options
    ),
    flags,
    grantFlags: deriveGrantFlags(graph, metaFlagNames, options),
    idempotent: t.idempotent,
    intent: t.intent,
    layers: options?.layers,
    path: cliRendering.path,
    routes: cliRendering.routes,
    trail: t,
    ...(versions === undefined ? {} : { versions }),
  };
};

const collectCommands = (
  graph: Topo,
  surfaceBindings: ResolvedCliOverlayBindings,
  options?: DeriveCliCommandsOptions
): CliCommand[] =>
  filterSurfaceTrails(graph.list(), {
    exclude: options?.exclude,
    include: options?.include,
    intent: options?.intent,
    surface: 'cli',
  }).map((trail) => toCliCommand(graph, trail, surfaceBindings, options));

/**
 * Build an array of framework-agnostic CLI commands from a graph.
 *
 * @example
 * ```ts
 * import { deriveCliCommands } from '@ontrails/cli';
 *
 * const commands = deriveCliCommands(graph, { include: ['entity.**'] });
 * if (commands.isErr()) throw commands.error;
 *
 * for (const command of commands.value) {
 *   console.log(command.path.join(' '));
 * }
 * ```
 */
export const deriveCliCommands = (
  graph: Topo,
  options?: DeriveCliCommandsOptions
): Result<CliCommand[], Error> => {
  const validation = validateCliCommandBuild(graph, options);
  if (validation.isErr()) {
    return validation;
  }

  const surfaceAliases = resolveCliBindingAliases(graph, options);
  if (surfaceAliases.isErr()) {
    return surfaceAliases;
  }

  const commands = collectCommands(graph, surfaceAliases.value, options);
  try {
    validateCliCommands(commands);
    return Result.ok(commands);
  } catch (error: unknown) {
    return Result.err(
      error instanceof Error ? error : new Error(String(error))
    );
  }
};
