/**
 * Cloudflare rate limiting for Trails.
 *
 * `cloudflareRateLimit` authors an ordinary `resource()` definition wrapping one
 * Workers Rate Limiting binding. `rateLimitLayer` checks it before a trail runs
 * and fails with `RateLimitError`, so each surface reports the refusal in its
 * own way.
 */

import {
  InternalError,
  NetworkError,
  RateLimitError,
  Result,
  resource,
} from '@ontrails/core';
import type { AnyTrail, Layer, Resource, TrailContext } from '@ontrails/core';

import { registerEnvBinding } from '../env.js';

/**
 * The client {@link rateLimitLayer} consumes. A real Rate Limiting binding
 * satisfies this shape structurally, so the env bridge passes bindings through
 * unchanged.
 */
export interface CloudflareRateLimiter {
  /** Count one call for `key`, and say whether it is within the limit. */
  limit(options: { readonly key: string }): Promise<{
    readonly success: boolean;
  }>;
}

/**
 * Create an in-memory {@link CloudflareRateLimiter} that allows the first
 * `allowed` calls for each key and never resets. By default it allows them all.
 *
 * @example
 * ```ts
 * import { createMemoryRateLimiter } from '@ontrails/cloudflare/rate-limit';
 *
 * const limiter = createMemoryRateLimiter(1);
 * await limiter.limit({ key: 'ada' }); // { success: true }
 * await limiter.limit({ key: 'ada' }); // { success: false }
 * ```
 */
export const createMemoryRateLimiter = (
  allowed = Number.POSITIVE_INFINITY
): CloudflareRateLimiter => {
  const counts = new Map<string, number>();
  return {
    limit: ({ key }) => {
      const count = counts.get(key) ?? 0;
      const success = count < allowed;
      if (success) {
        counts.set(key, count + 1);
      }
      return Promise.resolve({ success });
    },
  };
};

/** Options for {@link cloudflareRateLimit}. */
export interface CloudflareRateLimitOptions {
  /** The name of the binding on the Worker's `env`. */
  readonly binding: string;
  readonly description?: string | undefined;
  /** How many calls one key may make in each period. */
  readonly limit: number;
  readonly meta?: Readonly<Record<string, unknown>> | undefined;
  /** The length of the period in seconds. Cloudflare supports these two. */
  readonly period: 10 | 60;
}

// A deployed binding may be a remote stub that answers to any property name, so
// `limit` is the only thing worth checking.
const isRateLimitBinding = (value: unknown): value is CloudflareRateLimiter =>
  typeof value === 'object' &&
  value !== null &&
  'limit' in value &&
  typeof value.limit === 'function';

/**
 * Author a Trails resource wrapping a Workers Rate Limiting binding.
 *
 * Cloudflare counts in each of its locations separately and approximately, so a
 * caller can go over the limit. Use this to protect an app from overload, not
 * to enforce a quota.
 *
 * @example
 * ```ts
 * import {
 *   cloudflareRateLimit,
 *   rateLimitLayer,
 * } from '@ontrails/cloudflare/rate-limit';
 * import { trail, Result } from '@ontrails/core';
 * import { z } from 'zod';
 *
 * const searches = cloudflareRateLimit('search.limit', {
 *   binding: 'SEARCH_LIMIT',
 *   limit: 20,
 *   period: 60,
 * });
 *
 * const search = trail('gear.search', {
 *   implementation: ({ term }) => Result.ok({ term }),
 *   input: z.object({ term: z.string() }),
 *   intent: 'read',
 *   layers: [rateLimitLayer(searches)],
 *   output: z.object({ term: z.string() }),
 *   resources: [searches],
 * });
 * ```
 */
export const cloudflareRateLimit = (
  id: string,
  options: CloudflareRateLimitOptions
): Resource<CloudflareRateLimiter> => {
  const { binding, limit, period } = options;
  const context = { binding, resourceId: id };
  const definition = resource<CloudflareRateLimiter>(id, {
    // A dry run does the same reads as a real call, so it counts as one. If it
    // did not, anyone could avoid the limit by asking for a dry run.
    access: 'readonly',
    create: () =>
      Result.err(
        new InternalError(
          `Resource "${id}" wraps Cloudflare Rate Limiting binding "${binding}", which only exists on a Workers env. Serve the topo with createWorkersHandler from @ontrails/cloudflare/workers, or rely on the in-memory mock in tests.`,
          { context }
        )
      ),
    description:
      options.description ??
      `Cloudflare rate limit bound to "${binding}": ${limit} calls in ${period} seconds`,
    meta: {
      ...options.meta,
      'cloudflare.binding': binding,
      'cloudflare.rateLimit': { limit, period },
      'cloudflare.service': 'rate-limit',
    },
    mock: () => createMemoryRateLimiter(),
  });
  registerEnvBinding(definition, {
    binding,
    fromEnv: (value) =>
      isRateLimitBinding(value)
        ? Result.ok(value)
        : Result.err(
            new InternalError(
              `Worker env binding "${binding}" for resource "${id}" is not a rate limiter. Check the binding in your Worker configuration.`,
              { context }
            )
          ),
  });
  return definition;
};

/** One call that {@link rateLimitLayer} is about to count. */
export interface RateLimitCall {
  readonly ctx: TrailContext;
  readonly input: unknown;
  readonly trail: AnyTrail;
}

/** Options for {@link rateLimitLayer}. */
export interface RateLimitLayerOptions {
  /**
   * Choose what is counted together. By default each caller has a separate
   * count for each trail, and callers without a permit share one.
   */
  readonly key?: ((call: RateLimitCall) => string) | undefined;
}

const isWithinLimit = async (
  limiter: Resource<CloudflareRateLimiter>,
  ctx: TrailContext,
  key: string
): Promise<Result<boolean, Error>> => {
  const binding = limiter.from(ctx);
  try {
    const { success } = await binding.limit({ key });
    return Result.ok(success);
  } catch (error) {
    // Retryable, so a queue delivers the message again.
    return Result.err(
      new NetworkError(`Rate limit "${limiter.id}" could not be checked.`, {
        ...(error instanceof Error ? { cause: error } : {}),
        context: { resourceId: limiter.id },
      })
    );
  }
};

const deriveCallerKey = ({ ctx: { permit }, trail }: RateLimitCall): string =>
  JSON.stringify(
    permit === undefined
      ? [trail.id]
      : [trail.id, permit.issuer ?? null, permit.tenantId ?? null, permit.id]
  );

/**
 * Refuse a trail with `RateLimitError` once its caller is over the limit.
 *
 * Trails checks permits first, so a refused caller is not counted. The trail
 * must also list the limiter in `resources`; without it every call fails. Each
 * fork in the trail's `versions` runs with the same layers, so it must list the
 * limiter too.
 *
 * @example
 * ```ts
 * import { rateLimitLayer } from '@ontrails/cloudflare/rate-limit';
 *
 * // One count for the whole app, whoever calls.
 * const layer = rateLimitLayer(searches, { key: () => 'all' });
 * ```
 */
export const rateLimitLayer = (
  limiter: Resource<CloudflareRateLimiter>,
  { key = deriveCallerKey }: RateLimitLayerOptions = {}
): Layer => ({
  description: `Refuses calls over the rate limit "${limiter.id}"`,
  name: `rate-limit:${limiter.id}`,
  wrap: (trail, implementation) => async (input, ctx) => {
    if (!trail.resources.some(({ id }) => id === limiter.id)) {
      return Result.err(
        new InternalError(
          `Trail "${trail.id}" has a rate limit layer but does not declare its limiter. Add "${limiter.id}" to the resources of the trail, and of each fork in its versions.`,
          { context: { resourceId: limiter.id, trailId: trail.id } }
        )
      );
    }
    const within = await isWithinLimit(
      limiter,
      ctx,
      key({ ctx, input, trail })
    );
    if (within.isErr()) {
      return within;
    }
    return within.value
      ? await implementation(input, ctx)
      : Result.err(
          new RateLimitError(
            `Too many calls to "${trail.id}". Try again later.`,
            {
              context: { resourceId: limiter.id, trailId: trail.id },
            }
          )
        );
  },
});
