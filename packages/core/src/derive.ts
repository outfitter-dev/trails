/**
 * Schema-driven field derivation for @ontrails/core
 *
 * Introspects Zod v4 schemas to produce a runtime-agnostic Field[] descriptor
 * that UI consumers (CLI prompts, web forms, etc.) can consume.
 */

import type { z } from 'zod';

import { ValidationError } from './errors.js';
import { enumValues } from './internal/enum-values.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** A runtime-agnostic field descriptor derived from a Zod schema. */
export interface Field {
  readonly name: string;
  readonly type:
    | 'string'
    | 'number'
    | 'boolean'
    | 'enum'
    | 'multiselect'
    | 'string[]'
    | 'number[]';
  readonly label: string;
  readonly required: boolean;
  /** Whether the schema also accepts null, which a flag cannot spell. */
  readonly nullable?: boolean | undefined;
  /** A write-only string requests masked entry on interactive surfaces. */
  readonly writeOnly?: boolean | undefined;
  readonly default?: unknown | undefined;
  readonly options?:
    | readonly {
        value: string;
        /** The number the schema accepts, when `value` is its text form. */
        input?: number | undefined;
        label?: string | undefined;
        hint?: string | undefined;
      }[]
    | undefined;
}

/** Per-field overrides supplied by trail authors. */
export interface FieldOverride {
  readonly label?: string | undefined;
  readonly message?: string | undefined;
  readonly hint?: string | undefined;
  readonly options?:
    | readonly {
        value: string;
        label: string;
        hint?: string | undefined;
      }[]
    | undefined;
}

// ---------------------------------------------------------------------------
// CLI command route rendering
// ---------------------------------------------------------------------------

/** Authored CLI command path shape. Strings are split on whitespace. */
export type CliCommandPathInput = string | readonly string[];

/**
 * Authored CLI command alias shape.
 *
 * String aliases are sibling leaf aliases. Array aliases are absolute command
 * paths.
 */
export type CliCommandAliasInput = string | readonly string[];

/** Source that produced a resolved CLI command route. */
export type CliCommandRouteSource = 'derived' | 'trail' | 'surface';

/** Whether a resolved CLI command route is canonical or an alias. */
export type CliCommandRouteKind = 'alias' | 'canonical';

/** Trail-authored CLI rendering metadata. */
export interface TrailCliRendering {
  readonly aliases?: readonly CliCommandAliasInput[] | undefined;
  readonly path?: CliCommandPathInput | undefined;
}

/** A resolved command path accepted by a CLI surface for one trail. */
export interface CliCommandRoute {
  readonly kind: CliCommandRouteKind;
  readonly path: readonly string[];
  readonly source: CliCommandRouteSource;
  readonly target: string;
}

/** Resolved CLI rendering for one trail. */
export interface TrailCliCommandRendering {
  readonly path: readonly string[];
  readonly routes: readonly CliCommandRoute[];
}

/** Metadata key marking trails contributed by the static remote-login factory. */
export const AUTH_LOGIN_META_KEY = 'authLogin';

const AUTH_SHORTCUT_ROUTES: Readonly<Record<string, readonly string[]>> = {
  'auth.login': ['login'],
  'auth.logout': ['logout'],
};

interface TrailCliRenderingInput {
  readonly cli?: CliCommandPathInput | TrailCliRendering | undefined;
  readonly id: string;
  readonly meta?: Readonly<Record<string, unknown>> | undefined;
}

/**
 * Extra aliases and shortcut settings for `deriveTrailCliCommandRendering`.
 *
 * Set `cliShortcuts` to false to drop the default login and logout shortcuts.
 */
export interface DeriveTrailCliCommandOptions {
  readonly aliases?: readonly CliCommandAliasInput[] | undefined;
  readonly aliasSource?: Extract<CliCommandRouteSource, 'surface' | 'trail'>;
  readonly cliShortcuts?: boolean | undefined;
}

// ---------------------------------------------------------------------------
// Zod v4 internals accessor
// ---------------------------------------------------------------------------

interface ZodInternals {
  readonly meta?: () => Readonly<Record<string, unknown>> | undefined;
  readonly _zod: {
    readonly def: Readonly<Record<string, unknown>>;
    readonly traits: ReadonlySet<string>;
  };
  readonly description?: string | undefined;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Convert camelCase / PascalCase to "Title Case" label. */
const humanize = (str: string): string =>
  str
    .replaceAll(/([a-z])([A-Z])/g, '$1 $2')
    .replaceAll(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/^./, (ch) => ch.toUpperCase());

interface UnwrapResult {
  defaultValue: unknown;
  description: string | undefined;
  inner: ZodInternals;
  nullable: boolean;
  required: boolean;
}

/** Get the inner type from a wrapper. */
const getInnerType = (current: ZodInternals): ZodInternals =>
  current._zod.def['innerType'] as ZodInternals;

/** Propagate description from inner to state if present. */
const propagateDescription = (
  inner: ZodInternals,
  state: { description: string | undefined }
): void => {
  if (inner.description) {
    state.description = inner.description;
  }
};

/** Step one level of transparent wrapper unwrapping. Returns null if not a wrapper type. */
const unwrapStep = (
  current: ZodInternals,
  state: {
    defaultValue: unknown;
    description: string | undefined;
    nullable: boolean;
    required: boolean;
  }
): ZodInternals | null => {
  const defType = current._zod.def['type'] as string;
  if (
    defType !== 'optional' &&
    defType !== 'default' &&
    defType !== 'nullable' &&
    defType !== 'readonly'
  ) {
    return null;
  }
  if (defType === 'optional' || defType === 'default') {
    state.required = false;
  }
  if (defType === 'nullable') {
    state.nullable = true;
  }
  if (defType === 'default') {
    state.defaultValue = current._zod.def['defaultValue'];
  }
  const inner = getInnerType(current);
  propagateDescription(inner, state);
  return inner;
};

/** Unwrap optional, default, nullable and readonly, collecting metadata. */
const unwrap = (s: ZodInternals): UnwrapResult => {
  const state = {
    defaultValue: undefined as unknown,
    description: s.description,
    nullable: false,
    required: true,
  };
  let current = s;

  while (true) {
    const next = unwrapStep(current, state);
    if (next === null) {
      break;
    }
    current = next;
  }

  return { ...state, inner: current };
};

interface DerivedFieldType {
  options: readonly (number | string)[] | undefined;
  type: Field['type'];
}

const fieldTypeByDef: Record<
  string,
  (s: ZodInternals) => DerivedFieldType | null
> = {
  array: (s) => {
    const element = s._zod.def['element'] as unknown as ZodInternals;
    const { inner } = unwrap(element);
    const elementType = inner._zod.def['type'] as string;
    if (elementType === 'enum') {
      const entries = inner._zod.def['entries'] as Record<
        string,
        number | string
      >;
      return { options: enumValues(entries), type: 'multiselect' };
    }
    if (elementType !== 'number' && elementType !== 'string') {
      return null;
    }
    return {
      options: undefined,
      type: elementType === 'number' ? 'number[]' : 'string[]',
    };
  },
  boolean: () => ({ options: undefined, type: 'boolean' }),
  enum: (s) => {
    const entries = s._zod.def['entries'] as Record<string, number | string>;
    return { options: enumValues(entries), type: 'enum' };
  },
  number: () => ({ options: undefined, type: 'number' }),
  string: () => ({ options: undefined, type: 'string' }),
};

/** Derive field type and raw options from the unwrapped Zod def. */
const deriveFieldType = (s: ZodInternals): DerivedFieldType | null => {
  const defType = s._zod.def['type'] as string;
  const derive = fieldTypeByDef[defType];
  return derive ? derive(s) : null;
};

const toFieldOption = (value: number | string) =>
  typeof value === 'number'
    ? { input: value, value: String(value) }
    : { value };

/** Build options array, merging with overrides when present. */
const buildOptions = (
  rawOptions: readonly (number | string)[] | undefined,
  overrideOptions: FieldOverride['options'] | undefined
): Field['options'] | undefined => {
  if (!rawOptions) {
    return undefined;
  }

  if (!overrideOptions) {
    return rawOptions.map(toFieldOption);
  }

  const overrideMap = new Map(overrideOptions.map((o) => [o.value, o]));
  return rawOptions.map((raw) => {
    const option = toFieldOption(raw);
    const ov = overrideMap.get(option.value);
    return ov ? { hint: ov.hint, label: ov.label, ...option } : option;
  });
};

/**
 * Derive the canonical ordered CLI path from a trail ID.
 *
 * @throws {ValidationError} if the trail ID contains empty segments (e.g. consecutive dots).
 */
export const deriveCliPath = (trailId: string): string[] => {
  const segments = trailId.split('.');
  const emptyIndex = segments.findIndex((s) => s.length === 0);
  if (emptyIndex !== -1) {
    throw new ValidationError(
      `Trail ID "${trailId}" contains an empty segment at position ${emptyIndex}`
    );
  }
  return segments;
};

const hasWhitespace = (value: string): boolean => /\s/.test(value);

const validateCliSegment = (segment: string, context: string): string => {
  const normalized = segment.trim();
  if (normalized.length === 0) {
    throw new ValidationError(`${context} cannot contain empty segments`);
  }
  if (hasWhitespace(normalized)) {
    throw new ValidationError(
      `${context} segment "${segment}" cannot contain whitespace`
    );
  }
  return normalized;
};

const splitCliPathString = (value: string, context: string): string[] => {
  const segments = value
    .trim()
    .split(/\s+/)
    .filter((segment) => segment.length > 0);
  if (segments.length === 0) {
    throw new ValidationError(`${context} cannot be empty`);
  }
  return segments.map((segment) => validateCliSegment(segment, context));
};

/** Normalize an authored CLI command path. */
export const normalizeCliCommandPath = (
  value: CliCommandPathInput,
  context = 'CLI command path'
): readonly string[] =>
  typeof value === 'string'
    ? splitCliPathString(value, context)
    : value.map((segment) => validateCliSegment(segment, context));

const isTrailCliRendering = (
  value: CliCommandPathInput | TrailCliRendering
): value is TrailCliRendering =>
  typeof value !== 'string' &&
  !Array.isArray(value) &&
  value !== null &&
  typeof value === 'object';

const trailCliRenderingFor = (
  trail: TrailCliRenderingInput
): TrailCliRendering | undefined => {
  if (trail.cli === undefined) {
    return undefined;
  }
  return isTrailCliRendering(trail.cli) ? trail.cli : { path: trail.cli };
};

const deriveCanonicalCliRoute = (
  trail: TrailCliRenderingInput
): CliCommandRoute => {
  const rendering = trailCliRenderingFor(trail);
  const path =
    rendering?.path === undefined
      ? deriveCliPath(trail.id)
      : normalizeCliCommandPath(
          rendering.path,
          `CLI command path for trail "${trail.id}"`
        );
  return {
    kind: 'canonical',
    path,
    source: rendering?.path === undefined ? 'derived' : 'trail',
    target: trail.id,
  };
};

const normalizeCliAlias = ({
  alias,
  canonicalPath,
  source,
  target,
}: {
  readonly alias: CliCommandAliasInput;
  readonly canonicalPath: readonly string[];
  readonly source: Extract<CliCommandRouteSource, 'surface' | 'trail'>;
  readonly target: string;
}): CliCommandRoute => {
  const context = `CLI command alias for trail "${target}"`;
  if (typeof alias === 'string') {
    const segment = alias.trim();
    if (segment.length === 0) {
      throw new ValidationError(`${context} cannot be empty`);
    }
    if (hasWhitespace(segment)) {
      throw new ValidationError(
        `${context} must be a single command segment; use a string array for absolute paths`
      );
    }
    return {
      kind: 'alias',
      path: [
        ...canonicalPath.slice(0, -1),
        validateCliSegment(segment, context),
      ],
      source,
      target,
    };
  }
  return {
    kind: 'alias',
    path: normalizeCliCommandPath(alias, context),
    source,
    target,
  };
};

/**
 * Convert app name + trail ID to an MCP-safe tool name.
 *
 * MCP tool names must be `[a-z0-9_]+`: the app name prefixes the trail id,
 * dots and hyphens collapse to underscores, and everything lowercases. This
 * is the one owner for the rendering — the MCP surface renders tools with
 * it and Warden checks binding-name collisions against it, so the two
 * readers cannot drift.
 *
 * @example
 * ```ts
 * deriveMcpToolName('myapp', 'entity.show'); // "myapp_entity_show"
 * deriveMcpToolName('dispatch', 'patch.search'); // "dispatch_patch_search"
 * ```
 */
export const deriveMcpToolName = (appName: string, trailId: string): string => {
  const prefix = appName.toLowerCase().replaceAll(/[.-]/g, '_');
  const suffix = trailId.toLowerCase().replaceAll(/[.-]/g, '_');
  return `${prefix}_${suffix}`;
};

const cliPathsEqual = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((segment, index) => segment === b[index]);

const deriveDefaultAuthShortcuts = (
  trail: TrailCliRenderingInput,
  canonicalPath: readonly string[],
  existingAliasPaths: readonly (readonly string[])[],
  options?: DeriveTrailCliCommandOptions
): readonly CliCommandRoute[] => {
  if (
    options?.cliShortcuts === false ||
    trail.meta?.[AUTH_LOGIN_META_KEY] === undefined
  ) {
    return [];
  }
  const shortcutPath = Object.hasOwn(AUTH_SHORTCUT_ROUTES, trail.id)
    ? AUTH_SHORTCUT_ROUTES[trail.id]
    : undefined;
  if (
    shortcutPath === undefined ||
    cliPathsEqual(canonicalPath, shortcutPath) ||
    existingAliasPaths.some((path) => cliPathsEqual(path, shortcutPath))
  ) {
    return [];
  }
  return [
    {
      kind: 'alias',
      path: shortcutPath,
      source: 'derived',
      target: trail.id,
    },
  ];
};

/** Derive resolved CLI command routes for one trail. */
export const deriveTrailCliCommandRendering = (
  trail: TrailCliRenderingInput,
  options?: DeriveTrailCliCommandOptions
): TrailCliCommandRendering => {
  const canonical = deriveCanonicalCliRoute(trail);
  const rendering = trailCliRenderingFor(trail);
  const trailAliases =
    rendering?.aliases?.map((alias) =>
      normalizeCliAlias({
        alias,
        canonicalPath: canonical.path,
        source: 'trail',
        target: trail.id,
      })
    ) ?? [];
  const surfaceAliases =
    options?.aliases?.map((alias) =>
      normalizeCliAlias({
        alias,
        canonicalPath: canonical.path,
        source: options.aliasSource ?? 'surface',
        target: trail.id,
      })
    ) ?? [];
  const existingAliasPaths = [...trailAliases, ...surfaceAliases].map(
    (route) => route.path
  );
  const derivedShortcuts = deriveDefaultAuthShortcuts(
    trail,
    canonical.path,
    existingAliasPaths,
    options
  );

  return {
    path: canonical.path,
    routes: [
      canonical,
      ...derivedShortcuts,
      ...trailAliases,
      ...surfaceAliases,
    ],
  };
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Derive a single field from a shape entry. */
const deriveField = (
  key: string,
  value: ZodInternals,
  overrides?: Record<string, FieldOverride>
): Field | null => {
  const { inner, nullable, required, defaultValue, description } =
    unwrap(value);
  const derived = deriveFieldType(inner);
  if (!derived) {
    return null;
  }
  const { type, options: rawOptions } = derived;
  const override = overrides?.[key];
  const label = override?.label ?? description ?? humanize(key);
  const options = buildOptions(rawOptions, override?.options);
  const writeOnly =
    type === 'string' &&
    (value.meta?.()?.['writeOnly'] === true ||
      inner.meta?.()?.['writeOnly'] === true);
  return {
    default: defaultValue,
    label,
    name: key,
    options,
    required,
    type,
    ...(nullable ? { nullable: true } : {}),
    ...(writeOnly ? { writeOnly: true } : {}),
  };
};

/**
 * Derive a runtime-agnostic Field[] from a Zod object schema.
 *
 * Uses Zod v4's `_zod.def` for introspection. Returns fields sorted by name.
 */
export const deriveFields = (
  schema: z.ZodType,
  overrides?: Record<string, FieldOverride>
): Field[] => {
  const { inner: s } = unwrap(schema as unknown as ZodInternals);
  if ((s._zod.def['type'] as string) !== 'object') {
    return [];
  }

  const shape = s._zod.def['shape'] as Record<string, ZodInternals> | undefined;
  if (!shape) {
    return [];
  }

  const fields = Object.entries(shape).map(([key, value]) =>
    deriveField(key, value, overrides)
  );
  return fields
    .filter((field): field is Field => field !== null)
    .toSorted((a, b) => a.name.localeCompare(b.name));
};
