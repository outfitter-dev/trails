/**
 * Per-trail human-readable text renderer contract for CLI surfaces.
 */

import { resolveTrailVersion } from '@ontrails/core';
import type { AnyTrail, TrailOutput } from '@ontrails/core';

import type {
  ActionResultContext,
  ActionResultResolvedVersion,
} from './build.js';

/** Return value produced by a per-trail CLI text renderer. */
export type CliTextRenderResult =
  | string
  | undefined
  | Promise<string | undefined>;

/**
 * Format a trail's successful output for human-readable `text` CLI mode.
 *
 * Return a string to write to stdout (with a trailing newline ensured when
 * non-empty), or `undefined` / `void` when the renderer handled output directly
 * or chose to emit nothing.
 */
export type CliTextRenderer<TOutput = unknown> =
  | ((value: TOutput, ctx: ActionResultContext) => CliTextRenderResult)
  | ((value: TOutput, ctx: ActionResultContext) => void | Promise<void>);

/**
 * Bivariant text renderer entry accepted by {@link CliTextRendererMap}.
 *
 * Uses a method signature so renderers with narrowed output parameters
 * assign cleanly without `any` or type assertions while unannotated inline
 * callbacks still infer `unknown`.
 */
export type CliTextRendererEntry =
  | {
      render(value: unknown, ctx: ActionResultContext): CliTextRenderResult;
    }['render']
  | {
      render(value: unknown, ctx: ActionResultContext): void | Promise<void>;
    }['render'];

/** Per-trail text renderers keyed by canonical trail ID (`trail.id`). */
export type CliTextRendererMap = Readonly<
  Record<string, CliTextRendererEntry | undefined>
>;

type ResolvedTrailOutput<TTrail extends AnyTrail> = [
  TrailOutput<TTrail>,
] extends [never]
  ? unknown
  : unknown extends TrailOutput<TTrail>
    ? unknown
    : TrailOutput<TTrail>;

/**
 * Create a per-trail CLI text renderer typed against the trail's output contract.
 *
 * @example
 * ```ts
 * import { Result, trail } from '@ontrails/core';
 * import { textRenderer } from '@ontrails/cli';
 * import { z } from 'zod';
 *
 * const doctor = trail('doctor', {
 *   input: z.object({}),
 *   output: z.object({ ok: z.boolean(), summary: z.string() }),
 *   implementation: () => Result.ok({ ok: true, summary: 'All checks passed' }),
 * });
 *
 * const renderers = {
 *   [doctor.id]: textRenderer(doctor, (report) =>
 *     `${report.ok ? 'OK' : 'FAIL'}: ${report.summary}`
 *   ),
 * };
 * ```
 */
export const textRenderer = <TTrail extends AnyTrail>(
  _trail: TTrail,
  renderer: CliTextRenderer<ResolvedTrailOutput<TTrail>>
): CliTextRenderer<ResolvedTrailOutput<TTrail>> => renderer;

/** Resolve the active execution version for a result context. */
export const resolveEffectiveTrailVersion = (
  ctx: ActionResultContext
): ActionResultResolvedVersion | undefined => {
  if (ctx.resolvedVersion !== undefined) {
    return ctx.resolvedVersion;
  }
  if (ctx.trail.version === undefined) {
    return undefined;
  }
  const rawVersion = ctx.flags['trailVersion'] ?? ctx.flags['trail-version'];
  const reference =
    typeof rawVersion === 'string' || typeof rawVersion === 'number'
      ? rawVersion
      : undefined;
  const resolved = resolveTrailVersion(ctx.trail, reference);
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
 * Guard `--all` aggregated page summaries so trails with required extra fields
 * (such as `paginatedOutput()`'s `total`) fall back instead of handing a
 * non-conforming aggregate to a `TrailOutput`-typed renderer.
 */
export const isSchemaConformingTextValue = (
  ctx: ActionResultContext,
  effectiveVersion = resolveEffectiveTrailVersion(ctx)
): boolean => {
  if (ctx.aggregated !== true) {
    return true;
  }
  const outputSchema =
    effectiveVersion !== undefined && !effectiveVersion.current
      ? ctx.trail.versions?.[effectiveVersion.version]?.output
      : ctx.trail.output;
  if (outputSchema === undefined) {
    return true;
  }
  if (ctx.result.isErr()) {
    return false;
  }
  return outputSchema.safeParse(ctx.result.value).success;
};

const lookupRendererEntry = (
  key: string,
  overrideRenderers?: CliTextRendererMap | undefined,
  contextRenderers?: CliTextRendererMap | undefined
):
  | {
      readonly found: true;
      readonly renderer: CliTextRendererEntry | undefined;
    }
  | { readonly found: false } => {
  if (
    overrideRenderers !== undefined &&
    Object.hasOwn(overrideRenderers, key)
  ) {
    return { found: true, renderer: overrideRenderers[key] };
  }
  if (contextRenderers !== undefined && Object.hasOwn(contextRenderers, key)) {
    return { found: true, renderer: contextRenderers[key] };
  }
  return { found: false };
};

/**
 * Resolve the active text renderer for a result context.
 *
 * Historical `--trail-version` executions only match an explicit
 * `<trailId>@<version>` renderer and never fall back to the current-contract
 * renderer registered under `<trailId>`.
 */
export const resolveTextRenderer = (
  ctx: ActionResultContext,
  overrideRenderers?: CliTextRendererMap | undefined,
  effectiveVersion = resolveEffectiveTrailVersion(ctx)
): CliTextRendererEntry | undefined => {
  const trailId = ctx.trail.id;
  if (effectiveVersion !== undefined) {
    const versionMatch = lookupRendererEntry(
      `${trailId}@${effectiveVersion.version}`,
      overrideRenderers,
      ctx.textRenderers
    );
    if (versionMatch.found) {
      return versionMatch.renderer;
    }
    if (!effectiveVersion.current) {
      return undefined;
    }
  }

  const match = lookupRendererEntry(
    trailId,
    overrideRenderers,
    ctx.textRenderers
  );
  return match.found ? match.renderer : undefined;
};

/** Invoke a per-trail text renderer and write any non-empty string output. */
export const invokeTextRenderer = async (
  renderer: CliTextRendererEntry,
  value: unknown,
  ctx: ActionResultContext
): Promise<void> => {
  const rendered = await renderer(value, ctx);
  if (typeof rendered === 'string' && rendered.length > 0) {
    process.stdout.write(rendered.endsWith('\n') ? rendered : `${rendered}\n`);
  }
};
