/**
 * Default result handler for CLI commands.
 */

import { renderPublicSurfaceError } from '@ontrails/core';
import type { ActionResultContext, DeriveCliCommandsOptions } from './build.js';
import type { CliCommandExecuteOptions } from './command.js';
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
 * - With trace and JSON output, write one envelope including the trace and set the failure exit code.
 * - On other errors, throw at the CLI presentation boundary, where Commander maps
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
  const { mode } = deriveOutputMode(ctx.flags, ctx.topoName);
  const tracing = ctx.traceRecords?.() ?? ctx.tracing;
  if (
    tracing &&
    mode === 'json' &&
    ctx.flags['quiet'] !== true &&
    !ctx.streamed
  ) {
    if (ctx.result.isErr()) {
      const { code, message, name } = renderPublicSurfaceError(
        'cli',
        ctx.result.error
      );
      process.exitCode = code;
      await output({ error: { message, name }, ok: false, tracing }, mode);
    } else {
      await output({ ok: true, tracing, value: ctx.result.value }, mode);
    }
    return;
  }
  if (ctx.result.isErr()) {
    throw ctx.result.error;
  }

  // Iteration helpers (e.g. paginated `--all --jsonl`) may have already
  // streamed the items to stdout. Skip re-writing in that case.
  if (ctx.streamed) {
    return;
  }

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

/** Enrich results once for early validation, admission and execution alike. */
export const reportResult = async (
  options: DeriveCliCommandsOptions | undefined,
  execution: CliCommandExecuteOptions | undefined,
  ctx: ActionResultContext
): Promise<void> => {
  const handler =
    options?.onResult ?? (options?.textRenderers ? defaultOnResult : undefined);
  if (handler) {
    await handler({
      ...ctx,
      ...(options?.textRenderers
        ? { textRenderers: options.textRenderers }
        : {}),
      ...(execution?.traceRecords ? { tracing: execution.traceRecords() } : {}),
      ...(execution?.traceRecords
        ? { traceRecords: execution.traceRecords }
        : {}),
    });
  }
};
