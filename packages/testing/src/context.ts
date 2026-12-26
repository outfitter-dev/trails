/**
 * Test context factory for creating TrailContext instances suitable for testing.
 */

import type {
  BasePermit,
  ComposeFn,
  ResourceOverrideMap,
  Topo,
  TrailContext,
} from '@ontrails/core';
import {
  Result,
  buildComposeValidationSchema,
  createResourceLookup,
  passthroughTrace,
} from '@ontrails/core';

import { createTestLogger } from './logger.js';
import type { TestTrailContextOptions } from './types.js';

type MutableTrailContext = {
  -readonly [K in keyof TrailContext]: TrailContext[K];
};

// ---------------------------------------------------------------------------
// createTestContext
// ---------------------------------------------------------------------------

/**
 * Create a TrailContext with deterministic, test-friendly defaults.
 *
 * - `requestId`: `"test-request-001"` (deterministic)
 * - `logger`: a `TestLogger` that captures entries
 * - `abortSignal`: a non-aborted AbortController signal
 */
export const createTestContext = (
  overrides?: TestTrailContextOptions
): TrailContext => {
  const cwd = overrides?.cwd ?? process.cwd();
  const ctx = {
    abortSignal: overrides?.abortSignal ?? new AbortController().signal,
    cwd,
    env: overrides?.env ?? { TRAILS_ENV: 'test' },
    extensions: undefined,
    logger: overrides?.logger ?? createTestLogger(),
    requestId: overrides?.requestId ?? 'test-request-001',
    trace: overrides?.trace ?? passthroughTrace,
    workspaceRoot: cwd,
  } as MutableTrailContext;
  const lookup = createResourceLookup(() => ctx);
  ctx.resource = lookup;
  return ctx;
};

// ---------------------------------------------------------------------------
// createComposeContext
// ---------------------------------------------------------------------------

/** Mock results for `createComposeContext`, keyed by trail ID. */
export interface CreateComposeContextOptions {
  readonly responses?: Record<string, Result<unknown, Error>> | undefined;
}

/** Minimal permit shape returned by the create function. */
export type MinimalPermit = Pick<BasePermit, 'actors' | 'id' | 'scopes'>;

/** Trail shape consumed by the create function — avoids importing permits. */
export interface PermittedTrail {
  readonly permit?:
    | { readonly scopes: readonly string[] }
    | 'public'
    | undefined;
}

/** Context, resource and permit settings for tests that run trails. */
export interface TestExecutionOptions {
  readonly ctx?: Partial<TrailContext> | undefined;
  readonly resources?: ResourceOverrideMap | undefined;
  /**
   * When true, disables automatic permit creation. Tests must provide
   * explicit permits.
   */
  readonly strictPermits?: boolean | undefined;
  /**
   * Optional function to create a test permit for a trail. When provided,
   * called for each trail with a non-public `permit` requirement.
   * Returning `undefined` skips creation for that trail.
   *
   * A default inline implementation is used when this is not provided,
   * keeping the testing package free of a hard dependency on `@ontrails/permits`.
   */
  readonly createPermit?: (trail: PermittedTrail) => MinimalPermit | undefined;
}

/**
 * Create a mock `ComposeFn` for testing composite trails.
 *
 * Returns preconfigured `Result` values keyed by trail ID. Calls to
 * unregistered IDs return `Result.err` with a descriptive message.
 *
 * @example
 * ```ts
 * const compose = createComposeContext({
 *   responses: { 'entity.add': Result.ok({ id: '1', name: 'Alpha' }) },
 * });
 * const ctx = { ...createTestContext(), compose };
 * ```
 */
export const createComposeContext = (
  options?: CreateComposeContextOptions
): ComposeFn => {
  const responses = options?.responses ?? {};
  const respondToCompose = <O>(
    idOrTrail: string | { readonly id: string }
  ): Promise<Result<O, Error>> => {
    const id = typeof idOrTrail === 'string' ? idOrTrail : idOrTrail.id;
    const response = responses[id];
    if (response === undefined) {
      return Promise.resolve(
        Result.err(
          new Error(`No mock response for compose("${id}")`)
        ) as Result<O, Error>
      );
    }
    return Promise.resolve(response as Result<O, Error>);
  };
  const compose = (async (
    idOrTrail:
      | string
      | { readonly id: string }
      | readonly (readonly [string | { readonly id: string }, unknown])[],
    _input?: unknown
  ) => {
    if (Array.isArray(idOrTrail)) {
      return await Promise.all(
        idOrTrail.map(([target]) => respondToCompose(target))
      );
    }

    return await respondToCompose(
      idOrTrail as string | { readonly id: string }
    );
  }) as ComposeFn;
  return compose;
};

/**
 * Default permit creator — reads `trail.permit.scopes` and produces a
 * minimal permit object. No dependency on `@ontrails/permits`.
 */
export const defaultCreatePermit = (
  trail: PermittedTrail
): MinimalPermit | undefined => {
  if (!trail.permit || trail.permit === 'public') {
    return undefined;
  }
  return { actors: [], id: 'test-permit', scopes: trail.permit.scopes };
};

/**
 * Apply auto-permit: if the trail declares scoped permits and the context
 * doesn't already have a permit, create one and merge it into the context.
 */
export const applyAutoPermit = (
  ctx: TrailContext,
  trailDef: PermittedTrail,
  opts: TestExecutionOptions
): TrailContext => {
  if (opts.strictPermits) {
    return ctx;
  }
  if (ctx.permit !== undefined) {
    return ctx;
  }
  const create = opts.createPermit ?? defaultCreatePermit;
  const permit = create(trailDef);
  if (!permit) {
    return ctx;
  }
  return { ...ctx, permit };
};

const isTestExecutionOptions = (
  input: Partial<TrailContext> | TestExecutionOptions | undefined
): input is TestExecutionOptions =>
  input !== undefined &&
  (Object.hasOwn(input, 'ctx') ||
    Object.hasOwn(input, 'resources') ||
    Object.hasOwn(input, 'strictPermits') ||
    Object.hasOwn(input, 'createPermit'));

export const normalizeTestExecutionOptions = (
  input?: Partial<TrailContext> | TestExecutionOptions
): TestExecutionOptions =>
  isTestExecutionOptions(input) ? input : { ctx: input };

export const mergeResourceOverrides = (
  autoResolved: ResourceOverrideMap,
  ctx: Partial<TrailContext> | undefined,
  explicit: ResourceOverrideMap | undefined
): ResourceOverrideMap => ({
  ...autoResolved,
  ...ctx?.extensions,
  ...explicit,
});

const buildMockResources = async (app: Topo): Promise<ResourceOverrideMap> => {
  const resources: Record<string, unknown> = {};
  for (const declaredResource of app.listResources()) {
    if (declaredResource.unmockable !== undefined) {
      continue;
    }
    if (!declaredResource.mock) {
      continue;
    }
    resources[declaredResource.id] = await declaredResource.mock();
  }
  return resources;
};

export const createMockResources = async (
  app: Topo
): Promise<ResourceOverrideMap> => await buildMockResources(app);

// Re-export from core so existing consumers of this module continue to work.
export { buildComposeValidationSchema };

/**
 * Merge a Partial<TrailContext> into a test context.
 * Used internally when the public API accepts Partial<TrailContext>.
 */
export const mergeTestContext = (
  ctx?: Partial<TrailContext>,
  resources?: ResourceOverrideMap
): TrailContext => {
  const base = createTestContext();
  const extensions = {
    ...base.extensions,
    ...ctx?.extensions,
    ...resources,
  };
  const merged = {
    ...base,
    ...ctx,
    extensions: Object.keys(extensions).length === 0 ? undefined : extensions,
  } as MutableTrailContext;
  const lookup = createResourceLookup(() => merged);
  merged.resource = lookup;
  return merged;
};
