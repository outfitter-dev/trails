/**
 * Per-trail human-readable text renderer contract for CLI surfaces.
 */

import type { AnyTrail, TrailOutput } from '@ontrails/core';

import type { ActionResultContext } from './build.js';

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

/** Resolve the active text renderer for a trail, favoring explicit overrides. */
export const resolveTextRenderer = (
  trailId: string,
  overrideRenderers?: CliTextRendererMap | undefined,
  contextRenderers?: CliTextRendererMap | undefined
): CliTextRendererEntry | undefined => {
  if (
    overrideRenderers !== undefined &&
    Object.hasOwn(overrideRenderers, trailId)
  ) {
    return overrideRenderers[trailId];
  }
  if (
    contextRenderers !== undefined &&
    Object.hasOwn(contextRenderers, trailId)
  ) {
    return contextRenderers[trailId];
  }
  return undefined;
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
