import { InternalError } from './errors.js';
import type { Result } from './result.js';
import type { AnySignal } from './signal.js';
import type { ResourceLookup, TrailContext } from './types.js';
import type { z } from 'zod';

/** Map of upstream resource dependencies declared on a resource. */
export type ResourceDependencyMap = Readonly<Record<string, AnyResource>>;

/** Extract the resolved runtime instance type from a `Resource` definition. */
export type ResourceOutput<R> =
  // oxlint-disable-next-line no-explicit-any -- existential type parameter matching Resource<T, C, Deps>
  R extends Resource<infer T, any, any> ? T : never;

/** Map a declared `resources` dependency record to its resolved runtime instances. */
export type ResolvedResourceMap<R extends ResourceDependencyMap> = {
  readonly [K in keyof R]: ResourceOutput<R[K]>;
};

/**
 * Stable process-scoped fields available when constructing a resource.
 *
 * Resources are app-level singletons, so they intentionally do not receive
 * the full per-request TrailContext. When a resource declares a `config` schema,
 * the validated config is passed as `resourceCtx.config`. When a resource
 * declares upstream `resources`, their resolved instances are passed as
 * `resourceCtx.resources`.
 */
export type ResourceContext<
  C = unknown,
  R extends ResourceDependencyMap | undefined = undefined,
> = Pick<TrailContext, 'cwd' | 'env' | 'workspaceRoot'> & {
  readonly config: C;
} & (R extends ResourceDependencyMap
    ? { readonly resources: ResolvedResourceMap<R> }
    : { readonly resources?: Readonly<Record<string, never>> | undefined });

/** Explicit marker for resources that intentionally cannot provide a mock. */
export interface ResourceUnmockable {
  readonly reason: string;
}

/** What an instance can do to the world behind a resource. */
export type ResourceAccess = 'readonly' | 'readwrite';

/** A stand-in instance used for one dry run. */
export interface DryRunInstance<T> {
  /** Instance handed to trails in place of the live one. */
  readonly instance: T;
  /** Drop whatever the stand-in staged. Runs once, when the dry run ends. */
  readonly dispose?: (() => void | Promise<void>) | undefined;
}

/**
 * Everything needed to describe a resource before a factory is introduced.
 *
 * When `config` is a Zod schema, the `create` callback receives
 * `ResourceContext<C, R>` with the validated config value. When `resources`
 * declares upstream resource dependencies, their resolved instances are passed
 * on `resourceCtx.resources` in topological order.
 */
export interface ResourceSpec<
  T,
  C = unknown,
  R extends ResourceDependencyMap | undefined = undefined,
> {
  /**
   * Create the resource instance from stable process-scoped context.
   *
   * May connect or open, but must not change anything behind the resource: a
   * dry run also creates the live instance before standing in for it.
   */
  readonly create: (
    resourceCtx: ResourceContext<C, R>
  ) => Result<T, Error> | Promise<Result<T, Error>>;
  /** Config schema — when present, config is validated and passed to `create`. */
  readonly config?: z.ZodType<C> | undefined;
  /** Upstream resources that must be created before this resource and drained after it. */
  readonly resources?: R | undefined;
  /**
   * What an instance can do. `'readonly'` instances are safe to use as they
   * are in a dry run. Omitted means unknown, which counts as able to write.
   */
  readonly access?: ResourceAccess | undefined;
  /**
   * Build a stand-in for one dry run. Writes stay in the stand-in, and later
   * reads through it see them. The live instance must not change.
   *
   * Every trail that declares only resources with a dry run, or `'readonly'`
   * ones, supports dry run without declaring it.
   */
  readonly dryRun?:
    | ((
        live: T
      ) =>
        | Result<DryRunInstance<T>, Error>
        | Promise<Result<DryRunInstance<T>, Error>>)
    | undefined;
  /** Optional cleanup performed when the host application shuts down. */
  readonly dispose?: ((resource: T) => void | Promise<void>) | undefined;
  /** Optional operational readiness probe for introspection tooling. */
  readonly health?:
    | ((
        resource: T
      ) => Result<unknown, Error> | Promise<Result<unknown, Error>>)
    | undefined;
  /** Optional test factory used by higher-level helpers. */
  readonly mock?: (() => T | Promise<T>) | undefined;
  /** Document why this resource intentionally cannot provide a test mock. */
  readonly unmockable?: ResourceUnmockable | undefined;
  /** Human-readable description. */
  readonly description?: string | undefined;
  /** Arbitrary meta for tooling and filtering. */
  readonly meta?: Readonly<Record<string, unknown>> | undefined;
  /** Signals derived or owned by this resource. */
  readonly signals?: readonly AnySignal[] | undefined;
  /** Reserved for future resource-specific design; trail versioning is trail-only. */
  readonly version?: never;
}

type ResourceSpecWithConfig<T, S extends z.ZodTypeAny> = Omit<
  ResourceSpec<T, z.infer<S>>,
  'config' | 'resources'
> & {
  readonly config: S;
  readonly resources?: undefined;
};

type ResourceSpecWithConfigAndResources<
  T,
  S extends z.ZodTypeAny,
  R extends ResourceDependencyMap,
> = Omit<ResourceSpec<T, z.infer<S>, R>, 'config' | 'resources'> & {
  readonly config: S;
  readonly resources: R;
};

/** A typed resource definition. */
export interface Resource<
  T,
  C = unknown,
  R extends ResourceDependencyMap | undefined = undefined,
> extends ResourceSpec<T, C, R> {
  readonly kind: 'resource';
  readonly id: string;
  /** Read the resolved resource instance from a trail context. */
  from(ctx: TrailContext): T;
}

/**
 * Existential type for heterogeneous resource collections.
 *
 * `Resource<T>` includes function parameters in `dispose`/`health`, so
 * `unknown` is too narrow for mixed resource arrays. `any` is the correct
 * existential here.
 */
// oxlint-disable-next-line no-explicit-any -- existential type for heterogeneous resource collections
export type AnyResource = Resource<any, any, any>;

/** Explicit runtime overrides keyed by resource ID. */
export type ResourceOverrideMap = Readonly<Record<string, unknown>>;

const getResourceId = <T>(
  resourceOrId: string | Pick<Resource<T>, 'id'>
): string =>
  typeof resourceOrId === 'string' ? resourceOrId : resourceOrId.id;

const getResourceInstance = <T>(
  ctx: Pick<TrailContext, 'extensions'>,
  resourceOrId: string | Pick<Resource<T>, 'id'>
): T => {
  const id = getResourceId(resourceOrId);
  return ctx.extensions?.[id] as T;
};

const hasResourceInstance = (
  ctx: Pick<TrailContext, 'extensions'>,
  resourceOrId: string | Pick<AnyResource, 'id'>
): boolean => Object.hasOwn(ctx.extensions ?? {}, getResourceId(resourceOrId));

/** Create a `ctx.resource(...)` accessor bound to a concrete context snapshot. */
export const createResourceLookup = (
  getContext: () => Pick<TrailContext, 'extensions'>
): ResourceLookup =>
  ((resourceOrId: string | Pick<AnyResource, 'id'>) => {
    const id = getResourceId(resourceOrId);
    const ctx = getContext();
    if (!hasResourceInstance(ctx, id)) {
      throw new InternalError(`Resource "${id}" not provisioned in context`);
    }
    return getResourceInstance(ctx, id);
  }) as ResourceLookup;

/**
 * Create a typed resource definition.
 *
 * The resource object is inert until a later execution branch resolves concrete
 * instances into TrailContext extensions.
 */
export function resource<
  T,
  S extends z.ZodTypeAny,
  const R extends ResourceDependencyMap,
>(
  id: string,
  spec: ResourceSpecWithConfigAndResources<T, S, R>
): Resource<T, z.infer<S>, R>;
export function resource<T, S extends z.ZodTypeAny>(
  id: string,
  spec: ResourceSpecWithConfig<T, S>
): Resource<T, z.infer<S>>;
export function resource<
  T,
  C = unknown,
  const R extends ResourceDependencyMap | undefined = undefined,
>(id: string, spec: ResourceSpec<T, C, R>): Resource<T, C, R>;
export function resource<
  T,
  C = unknown,
  R extends ResourceDependencyMap | undefined = undefined,
>(
  id: string,
  spec: Omit<ResourceSpec<T, C, R>, 'config' | 'create' | 'resources'> & {
    readonly config?: z.ZodTypeAny | undefined;
    readonly create: (
      resourceCtx: never
    ) => Result<T, Error> | Promise<Result<T, Error>>;
    readonly resources?: ResourceDependencyMap | undefined;
  }
): Resource<T, C, R> {
  if (id.includes(':')) {
    throw new InternalError(
      `Resource "${id}" is invalid because resource ids may not contain ":"`
    );
  }
  if (spec.mock !== undefined && spec.unmockable !== undefined) {
    throw new InternalError(
      `Resource "${id}" cannot define both mock and unmockable`
    );
  }
  if (
    spec.unmockable !== undefined &&
    spec.unmockable.reason.trim().length === 0
  ) {
    throw new InternalError(
      `Resource "${id}" is invalid because unmockable.reason must not be empty`
    );
  }

  if (spec.access === 'readonly' && spec.dryRun !== undefined) {
    throw new InternalError(
      `Resource "${id}" cannot define both access 'readonly' and dryRun`
    );
  }

  return Object.freeze({
    ...spec,
    ...(spec.resources === undefined
      ? {}
      : { resources: Object.freeze({ ...spec.resources }) as R }),
    from(ctx: TrailContext): T {
      const lookup = ctx.resource ?? createResourceLookup(() => ctx);
      return lookup(this);
    },
    id,
    kind: 'resource' as const,
  }) as Resource<T, C, R>;
}

/**
 * Return declared `[key, dependency]` entries on a resource definition.
 */
export const getResourceDependencyEntries = (
  definition: Pick<AnyResource, 'resources'>
): readonly (readonly [string, AnyResource])[] => {
  const resources = definition.resources as ResourceDependencyMap | undefined;
  if (resources === undefined) {
    return [];
  }
  return Object.entries(resources);
};

/**
 * Return the unique upstream resources declared on a resource definition,
 * preserving first-seen declaration order.
 */
export const getResourceDependencies = (
  definition: Pick<AnyResource, 'resources'>
): readonly AnyResource[] => {
  const entries = getResourceDependencyEntries(definition);
  if (entries.length === 0) {
    return [];
  }
  const seen = new Set<AnyResource>();
  const dependencies: AnyResource[] = [];
  for (const [, dependency] of entries) {
    if (!seen.has(dependency)) {
      seen.add(dependency);
      dependencies.push(dependency);
    }
  }
  return dependencies;
};

/** Narrow unknown values to resource definitions during topo discovery. */
export const isResource = (value: unknown): value is AnyResource => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const v = value as { kind?: unknown; id?: unknown };
  return v.kind === 'resource' && typeof v.id === 'string';
};

/**
 * Return the first duplicate resource ID in a collection, if any.
 *
 * This supports later topo registration without each caller duplicating the
 * same scan logic.
 */
export const findDuplicateResourceId = (
  resources: readonly Pick<AnyResource, 'id'>[]
): string | undefined => {
  const seen = new Set<string>();
  for (const candidate of resources) {
    if (seen.has(candidate.id)) {
      return candidate.id;
    }
    seen.add(candidate.id);
  }
  return undefined;
};
