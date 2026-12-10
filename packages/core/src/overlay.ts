/**
 * Runtime overlay contract and module export resolution.
 *
 * Adapters and apps can author `Overlay` registrations (exported from an app
 * module as `trailsOverlays`) that `trails compile`, Warden, and runtime surface
 * entrypoints read through {@link resolveTrailsOverlays} with zero AST or
 * parser dependencies.
 */

import type { z } from 'zod';

import { ValidationError } from './errors.js';
import type { OverlayProvenance } from './surface-overlay.js';
import type { Topo } from './topo.js';

/**
 * One adapter-owned or app-authored namespaced fact overlay for `trails.lock`.
 *
 * An overlay is authored by an adapter package or app: the app module exports
 * `trailsOverlays` next to its topo export, and `trails compile` runs each
 * overlay's {@link derive} over the compiled topo, validates the result against
 * {@link schema}, and embeds it as `overlays.<namespace>` in the committed lock.
 *
 * @example
 * ```ts
 * import type { Overlay } from '@ontrails/core';
 * import { z } from 'zod';
 *
 * const factsSchema = z.object({ regions: z.array(z.string()) }).strict();
 *
 * export const overlay = {
 *   namespace: 'acme',
 *   schema: factsSchema,
 *   derive: (topo) => ({
 *     regions: topo
 *       .listResources()
 *       .map((definition) => definition.id)
 *       .toSorted(),
 *   }),
 * } satisfies Overlay;
 * ```
 */
export interface Overlay {
  /**
   * The lock overlay namespace this overlay owns.
   *
   * Dotted kebab-case: `/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/`. Each
   * overlay owns exactly one namespace, and the facts land at
   * `overlays.<namespace>` in `trails.lock`.
   */
  readonly namespace: string;
  /**
   * Who authored this overlay. Absent means adapter-derived.
   *
   * Surfaces obey app-authored overlays only: the well-known `surfaces`
   * namespace requires `provenance: 'app-authored'` (authored via
   * `surfaceOverlay()` in the app module), and the compile path rejects
   * adapter-derived envelopes that claim it.
   */
  readonly provenance?: OverlayProvenance | undefined;
  /**
   * The elevated fact schema.
   */
  readonly schema: z.ZodType;
  /**
   * Derive the topo into this overlay's facts.
   *
   * Must be deterministic and return JSON-plain data.
   */
  readonly derive: (topo: Topo) => unknown;
}

const isFunction = (value: unknown): value is (...args: unknown[]) => unknown =>
  typeof value === 'function';

/**
 * Structurally recognize an {@link Overlay}.
 *
 * Checks for a string `namespace`, a schema object exposing a `safeParse`
 * function, and a `derive` function so recognizing overlays needs no zod
 * runtime call or AST parser dependency.
 *
 * @example
 * ```ts
 * import { isOverlay } from '@ontrails/core';
 *
 * const recognized = candidates.filter(isOverlay);
 * ```
 */
export const isOverlay = (value: unknown): value is Overlay => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Partial<Record<keyof Overlay, unknown>>;
  return (
    typeof candidate.namespace === 'string' &&
    typeof candidate.schema === 'object' &&
    candidate.schema !== null &&
    isFunction((candidate.schema as { safeParse?: unknown }).safeParse) &&
    isFunction(candidate.derive)
  );
};

/**
 * Read an app module's `trailsOverlays` export as validated overlays.
 *
 * This is the one shared collection channel for app-module overlays: runtime
 * surface entrypoints, the compile path's fresh app lease, and Warden's fresh
 * topo loading all read the export through this function with zero AST or
 * parser dependencies. An absent export returns `undefined`; a present export
 * that is not an array of {@link Overlay} values throws a fix-forward
 * `ValidationError` naming `sourceLabel`.
 *
 * @example
 * ```ts
 * import { resolveTrailsOverlays } from '@ontrails/core';
 *
 * const mod = await import(appModulePath);
 * const overlays = resolveTrailsOverlays(
 *   mod as Record<string, unknown>,
 *   appModulePath
 * );
 * ```
 */
export const resolveTrailsOverlays = (
  moduleExports: Record<string, unknown>,
  sourceLabel: string
): readonly Overlay[] | undefined => {
  const value = moduleExports['trailsOverlays'];
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value) || !value.every(isOverlay)) {
    throw new ValidationError(
      `trailsOverlays export in "${sourceLabel}" must be an array of overlays ({ namespace, schema, derive }). Fix the app module export and rerun \`trails compile\`.`
    );
  }

  return value;
};
