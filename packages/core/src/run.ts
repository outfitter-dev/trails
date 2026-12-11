/**
 * Headless trail execution without surface registration.
 *
 * Looks up a trail by ID in a topo, then delegates to `executeTrail`.
 * Returns a `Result` and never throws.
 */

import type { Topo } from './topo.js';
import { executeTrail } from './execute.js';
import type { ExecuteTrailOptions } from './execute.js';
import { parseTrailIdVersionReference } from './version-resolution.js';
import { NotFoundError, ValidationError } from './errors.js';
import { Result } from './result.js';

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

/** Options forwarded to `executeTrail` from `run`. */
export type RunOptions = ExecuteTrailOptions;

// ---------------------------------------------------------------------------
// run()
// ---------------------------------------------------------------------------

/**
 * Execute a trail by ID from a topo without registering it on a surface.
 *
 * Resolves the trail from the topo, then runs it through the standard
 * `executeTrail` pipeline with `topo` and `topo.layers` (unless overridden via
 * `options.topoLayers`) threaded so `ctx.fire()` and topo-scoped layers apply
 * consistently without changing `executeTrail`'s explicit options contract.
 * Returns `Result.err(NotFoundError)` if the trail ID is not registered. Never
 * throws — unexpected exceptions are returned as `Result.err(InternalError)`.
 *
 * @example
 * ```typescript
 * const result = await run(myTopo, 'greet', { name: 'Alice' });
 * if (result.isOk()) console.log(result.value);
 * ```
 */
export const run = (
  topo: Topo,
  id: string,
  input: unknown,
  options?: RunOptions
): Promise<Result<unknown, Error>> => {
  const parsed = parseTrailIdVersionReference(id);
  if (parsed.isErr()) {
    return Promise.resolve(Result.err(parsed.error));
  }
  if (parsed.value.version !== undefined && options?.version !== undefined) {
    return Promise.resolve(
      Result.err(
        new ValidationError(
          `Trail "${parsed.value.id}" cannot combine an @version suffix with options.version`
        )
      )
    );
  }

  const trail = topo.get(parsed.value.id);
  if (trail === undefined) {
    return Promise.resolve(
      Result.err(
        new NotFoundError(`Trail "${id}" not found in topo "${topo.name}"`)
      )
    );
  }
  return executeTrail(trail, input, {
    ...options,
    topo,
    topoLayers: options?.topoLayers ?? topo.layers,
    ...(parsed.value.version === undefined
      ? {}
      : { version: parsed.value.version }),
  });
};
