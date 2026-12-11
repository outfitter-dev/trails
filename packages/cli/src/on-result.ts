/**
 * Default result handler for CLI commands.
 */

import type { ActionResultContext } from './build.js';
import { output, deriveOutputMode } from './output.js';
import type { CliTextRendererMap } from './text-renderer.js';
import {
  invokeTextRenderer,
  isSchemaConformingTextValue,
  resolveEffectiveTrailVersion,
  resolveTextRenderer,
} from './text-renderer.js';

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

/** Options for {@link defaultOnResult} and {@link createOnResult}. */
export interface DefaultOnResultOptions {
  /** Per-trail text renderers used in `text` mode, keyed by `trail.id`. */
  readonly textRenderers?: CliTextRendererMap | undefined;
}

// ---------------------------------------------------------------------------
// defaultOnResult
// ---------------------------------------------------------------------------

/**
 * The batteries-included result handler.
 *
 * - On error: throws at the CLI presentation boundary, where Commander maps
 *   the error to process output and an exit code.
 * - On success: resolves output mode from flags/env; in `text` mode invokes any
 *   registered per-trail text renderer instead of default `output()` formatting,
 *   while `--json` and `--jsonl` emit raw structured output unchanged.
 *
 * @remarks Trail logic should return `Result.err(...)` instead of throwing.
 * This host-boundary throw is intentionally outside trail execution.
 *
 * @example
 * ```ts
 * import { Result } from '@ontrails/core';
 * import { defaultOnResult, type ActionResultContext } from '@ontrails/cli';
 *
 * const ctx = {
 *   args: {},
 *   flags: { json: true },
 *   input: {},
 *   result: Result.ok({ id: 'example' }),
 *   topoName: 'demo',
 *   trail: { id: 'demo.example', kind: 'trail' },
 * } as ActionResultContext;
 *
 * await defaultOnResult(ctx);
 * ```
 */
export const defaultOnResult = async (
  ctx: ActionResultContext,
  options?: DefaultOnResultOptions | undefined
): Promise<void> => {
  if (ctx.result.isErr()) {
    throw ctx.result.error;
  }

  // Iteration helpers (e.g. paginated `--all --jsonl`) may have already
  // streamed the items to stdout. Skip re-writing in that case.
  if (ctx.streamed) {
    return;
  }

  const { mode } = deriveOutputMode(ctx.flags, ctx.topoName);
  if (mode === 'text') {
    const effectiveVersion = resolveEffectiveTrailVersion(ctx);
    if (isSchemaConformingTextValue(ctx, effectiveVersion)) {
      const renderer = resolveTextRenderer(
        ctx,
        options?.textRenderers,
        effectiveVersion
      );
      if (renderer !== undefined) {
        await invokeTextRenderer(renderer, ctx.result.value, ctx);
        return;
      }
    }
  }

  await output(ctx.result.value, mode);
};

/**
 * Create an `onResult` callback pre-bound with {@link DefaultOnResultOptions}.
 *
 * @example
 * ```ts
 * import { createOnResult } from '@ontrails/cli';
 *
 * const onResult = createOnResult({
 *   textRenderers: {
 *     doctor: (report: { ok: boolean }) => (report.ok ? 'Healthy' : 'Unhealthy'),
 *   },
 * });
 * ```
 */
export const createOnResult =
  (options?: DefaultOnResultOptions | undefined) =>
  async (ctx: ActionResultContext): Promise<void> => {
    await defaultOnResult(ctx, options);
  };
