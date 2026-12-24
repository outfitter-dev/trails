import { Result } from './result.js';
import type { Layer } from './layer.js';
import type { Intent } from './trail.js';
import type { Topo } from './topo.js';
import type { SurfaceName } from './transport-error-map.js';
import type { TrailContextInit } from './types.js';
import { SURFACE_KEY, SURFACE_LAYER_NAMES_KEY } from './types.js';
import { validateEstablishedTopo } from './validate-established-topo.js';

/** Config values for resources, keyed by resource ID. */
export type SurfaceConfigValues = Readonly<
  Record<string, Record<string, unknown>>
>;

/**
 * Filters that choose which trails a surface exposes, by ID pattern and intent.
 */
export interface SurfaceSelectionOptions {
  /** Glob patterns that remove matching trail IDs. */
  readonly exclude?: readonly string[] | undefined;
  /** Glob patterns that keep only matching trail IDs when provided. */
  readonly include?: readonly string[] | undefined;
  /** Allowed intents for exposed surfaces. Empty arrays act as no filter. */
  readonly intent?: readonly Intent[] | undefined;
}

/** Option that turns topo validation on or off for a surface. */
export interface SurfaceValidationOptions {
  /** Set to `false` to skip established-topo validation during derivation. */
  readonly validate?: boolean | undefined;
}

/**
 * Options shared by surfaces: trail selection, topo validation and resource
 * config values.
 */
export interface BaseSurfaceOptions
  extends SurfaceSelectionOptions, SurfaceValidationOptions {
  /** Config values for resources that declare a `config` schema, keyed by resource ID. */
  readonly configValues?: SurfaceConfigValues | undefined;
}

/**
 * Check whether a surface should validate its topo. True unless `validate` is
 * `false`.
 */
export const shouldValidateSurfaceTopo = (
  options?: SurfaceValidationOptions
): boolean => options?.validate !== false;

/**
 * Validate the topo before a surface renders it, unless the options turn
 * validation off.
 */
export const validateSurfaceTopo = (
  graph: Topo,
  options?: SurfaceValidationOptions
): Result<void, Error> => {
  if (!shouldValidateSurfaceTopo(options)) {
    return Result.ok();
  }

  const validated = validateEstablishedTopo(graph);
  return validated.isErr() ? Result.err(validated.error) : Result.ok();
};

/** Partial trail context whose `extensions` record the invoking surface. */
export type SurfaceMarkedContext = Partial<TrailContextInit> & {
  readonly extensions: Readonly<Record<string, unknown>>;
};

/** Add the surface name to the context extensions. */
export const withSurfaceMarker = (
  surface: SurfaceName | 'tui',
  ctx: Partial<TrailContextInit> = {}
): SurfaceMarkedContext => ({
  ...ctx,
  extensions: {
    ...ctx.extensions,
    [SURFACE_KEY]: surface,
  },
});

const readSurfaceLayerNameRecord = (
  value: unknown
): Record<string, readonly string[]> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, readonly string[]>)
    : {};

/**
 * Add the surface name and the names of its layers to the context extensions.
 * Layer names recorded for other surfaces are kept.
 */
export const withSurfaceLayerNames = (
  surface: SurfaceName | 'tui',
  layers: readonly Layer[],
  ctx: Partial<TrailContextInit> = {}
): SurfaceMarkedContext => {
  const existing = readSurfaceLayerNameRecord(
    ctx.extensions?.[SURFACE_LAYER_NAMES_KEY]
  );
  return {
    ...ctx,
    extensions: {
      ...ctx.extensions,
      [SURFACE_KEY]: surface,
      [SURFACE_LAYER_NAMES_KEY]: {
        ...existing,
        [surface]: layers.map((layer) => layer.name),
      },
    },
  };
};
