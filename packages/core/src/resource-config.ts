/**
 * Resource resolution pipeline.
 *
 * Handles config validation, dependency-graph resolution, singleton caching,
 * concurrent-creation dedup, scope-owned uncached cleanup, and reverse-order
 * draining for declared resources.
 */

import type {
  AnyResource,
  DryRunInstance,
  ResourceOverrideMap,
} from './resource.js';
import type { SurfaceConfigValues } from './surface-derivation.js';
import type { AnyTrail } from './trail.js';
import type { TrailContext } from './types.js';

import { InternalError, ValidationError } from './errors.js';
import {
  createResourceLookup,
  getResourceDependencies,
  getResourceDependencyEntries,
} from './resource.js';
import { resolveResourceGraph } from './resource-graph.js';
import { Result } from './result.js';
import { sha256Hex } from './sha256.js';

type MutableTrailContext = {
  -readonly [K in keyof TrailContext]: TrailContext[K];
};

/** Config values for resources, keyed by resource ID. */
export type ResourceConfigValues = SurfaceConfigValues;

type ConfigValues = ResourceConfigValues;

// ---------------------------------------------------------------------------
// Singleton caches
// ---------------------------------------------------------------------------

interface RetainedUpstreamRef {
  readonly depKey: string;
  readonly key: string;
  readonly resource: AnyResource;
  readonly value: unknown;
}

interface SingletonResourceEntry {
  readonly dependents: Set<SingletonResourceEntry>;
  readonly retainedUpstreams: readonly RetainedUpstreamRef[];
  readonly value: unknown;
  activeLeases: number;
}

interface ResourceLease {
  readonly key: string;
  readonly resource: AnyResource;
  readonly value: unknown;
}

const singletonResources = new WeakMap<
  AnyResource,
  Map<string, SingletonResourceEntry>
>();

interface PendingCreation {
  readonly promise: Promise<Result<unknown, Error>>;
  waiters: number;
}

/** In-flight resource creation promises, keyed by resource x context. */
const pendingCreations = new WeakMap<
  AnyResource,
  Map<string, PendingCreation>
>();

// ---------------------------------------------------------------------------
// Context helpers
// ---------------------------------------------------------------------------

interface RuntimeResourceContext {
  readonly config: unknown;
  readonly cwd: TrailContext['cwd'];
  readonly env: TrailContext['env'];
  readonly resources?: Readonly<Record<string, unknown>> | undefined;
  readonly workspaceRoot: TrailContext['workspaceRoot'];
}

const toResourceContext = (
  ctx: TrailContext,
  config?: unknown,
  resolvedResources?: Readonly<Record<string, unknown>>
): RuntimeResourceContext => ({
  config,
  cwd: ctx.cwd,
  env: ctx.env,
  ...(resolvedResources === undefined ? {} : { resources: resolvedResources }),
  workspaceRoot: ctx.workspaceRoot,
});

/**
 * Members of a Set or Map as sorted key strings, so two collections with the
 * same members in a different order give the same key.
 */
const stableMemberKeys = (members: Iterable<unknown>): string[] =>
  Array.from(
    members,
    // oxlint-disable-next-line no-use-before-define -- the replacer and this helper call each other
    (member) => JSON.stringify(member, stableKeyJsonReplacer) ?? 'undefined'
  ).toSorted();

const KEY_TAG_PREFIX = '__trails';

/** Whether an ordinary object could be mistaken for one of the tags below. */
const looksLikeKeyTag = (value: unknown): value is object =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.keys(value).some((key) => key.startsWith(KEY_TAG_PREFIX));

/**
 * Tag the values JSON would drop or merge, so configs that differ only in one
 * of them do not share a key. Sets, Maps and patterns are compared by content.
 * An ordinary object with a field named like a tag is written as entries under
 * a tag of its own, so it never matches a tagged value.
 * Functions stay out of the key: a schema can hand back a new function on
 * every parse, so their identity says nothing about the config.
 * The key lives in memory only.
 */
const stableKeyJsonReplacer = (_key: string, value: unknown): unknown => {
  if (typeof value === 'bigint') {
    return { __trailsBigInt: value.toString() };
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return { __trailsNumber: String(value) };
  }
  if (value instanceof Set) {
    return { __trailsSet: stableMemberKeys(value) };
  }
  if (value instanceof Map) {
    return { __trailsMap: stableMemberKeys(value) };
  }
  if (value instanceof RegExp) {
    return { __trailsRegExp: String(value) };
  }
  if (looksLikeKeyTag(value)) {
    return { __trailsObject: Object.entries(value) };
  }
  return value;
};

const toResourceContextKey = (
  ctx: RuntimeResourceContext,
  dependencyKeys?: Readonly<Record<string, string>>
): string => {
  const sortedDependencyDigests =
    dependencyKeys === undefined
      ? []
      : Object.entries(dependencyKeys)
          .toSorted(([left], [right]) => left.localeCompare(right))
          .map(([depKey, upstreamKey]) => [depKey, sha256Hex(upstreamKey)]);
  return JSON.stringify(
    {
      config: ctx.config,
      cwd: ctx.cwd,
      env: Object.entries(ctx.env ?? {}).toSorted(([left], [right]) =>
        left.localeCompare(right)
      ),
      ...(sortedDependencyDigests.length === 0
        ? {}
        : { resources: sortedDependencyDigests }),
      workspaceRoot: ctx.workspaceRoot,
    },
    stableKeyJsonReplacer
  );
};

const safeResourceContextKey = (
  resourceId: string,
  ctx: RuntimeResourceContext,
  dependencyKeys?: Readonly<Record<string, string>>
): Result<string, Error> => {
  try {
    return Result.ok(toResourceContextKey(ctx, dependencyKeys));
  } catch (error: unknown) {
    const cause = error instanceof Error ? error : undefined;
    const message = cause?.message ?? String(error);
    return Result.err(
      new InternalError(
        `Resource "${resourceId}" context key serialization failed: ${message}`,
        {
          ...(cause ? { cause } : {}),
          context: { resourceId },
        }
      )
    );
  }
};

// ---------------------------------------------------------------------------
// Config validation
// ---------------------------------------------------------------------------

/** Validate and resolve a resource's config from the provided configValues map. */
export const resolveResourceConfig = (
  declaredResource: AnyResource,
  configValues?: ConfigValues
): Result<unknown, Error> => {
  if (declaredResource.config === undefined) {
    return Result.ok();
  }
  const raw = configValues?.[declaredResource.id];
  if (raw === undefined) {
    const parsed = declaredResource.config.safeParse(raw);
    if (parsed.success) {
      return Result.ok(parsed.data);
    }
    return Result.err(
      new ValidationError(
        `Resource "${declaredResource.id}" declares a config schema but no config was provided`
      )
    );
  }
  const parsed = declaredResource.config.safeParse(raw);
  if (!parsed.success) {
    return Result.err(
      new ValidationError(
        `Resource "${declaredResource.id}" config validation failed: ${parsed.error.message}`
      )
    );
  }
  return Result.ok(parsed.data);
};

// ---------------------------------------------------------------------------
// Override / cache lookups
// ---------------------------------------------------------------------------

const hasOwnResourceOverride = (
  overrides: ResourceOverrideMap | undefined,
  id: string
): overrides is ResourceOverrideMap =>
  overrides !== undefined && Object.hasOwn(overrides, id);

const RESOURCE_SCOPE_KEY = '__trails_resource_scope';

/**
 * Cache keys of the singletons a scope resolved, by resource id. The context
 * carries only an empty token, because a cache key holds config and `env`
 * values that must not show up where a context is logged.
 */
const scopeCacheKeys = new WeakMap<object, ReadonlyMap<string, string>>();

/** The cache key under which the composing trail's scope resolved a resource. */
const inheritedCacheKey = (
  ctx: TrailContext,
  id: string
): string | undefined => {
  const token = ctx.extensions?.[RESOURCE_SCOPE_KEY];
  return typeof token === 'object' && token !== null
    ? scopeCacheKeys.get(token)?.get(id)
    : undefined;
};

/**
 * Find the cache entry that holds `value`, if Trails created it as a
 * singleton of this resource. Two configs can give the same value, so the key
 * the composing trail used comes first.
 *
 * A trail's resolved resources travel to the trails it composes through
 * `ctx.extensions`, the same place a caller puts an override. A value found
 * here is one Trails resolved itself, so it is still a cached singleton and
 * not an override.
 */
const findCachedSingletonKey = (
  declaredResource: AnyResource,
  value: unknown,
  preferredKey: string | undefined
): string | undefined => {
  const cache = singletonResources.get(declaredResource);
  if (cache === undefined) {
    return undefined;
  }
  const preferred =
    preferredKey === undefined ? undefined : cache.get(preferredKey);
  if (preferred !== undefined && Object.is(preferred.value, value)) {
    return preferredKey;
  }
  for (const [key, entry] of cache) {
    if (Object.is(entry.value, value)) {
      return key;
    }
  }
  return undefined;
};

type ExplicitResource =
  | { readonly kind: 'override'; readonly value: unknown }
  | { readonly kind: 'inherited'; readonly lease: ResourceLease };

/**
 * Look for an instance supplied from outside this resolution: a caller
 * override, or a singleton inherited from the composing trail's scope.
 */
const getExplicitOverrideOrExtension = (
  ctx: TrailContext,
  overrides: ResourceOverrideMap | undefined,
  declaredResource: AnyResource
): ExplicitResource | undefined => {
  const { id } = declaredResource;
  if (hasOwnResourceOverride(overrides, id)) {
    return { kind: 'override', value: overrides[id] };
  }

  if (!Object.hasOwn(ctx.extensions ?? {}, id)) {
    return undefined;
  }
  const value = ctx.extensions?.[id];
  const key = findCachedSingletonKey(
    declaredResource,
    value,
    inheritedCacheKey(ctx, id)
  );
  const entry =
    key === undefined
      ? undefined
      : singletonResources.get(declaredResource)?.get(key);
  if (key === undefined || entry === undefined) {
    return { kind: 'override', value };
  }
  entry.activeLeases += 1;
  return {
    kind: 'inherited',
    lease: { key, resource: declaredResource, value: entry.value },
  };
};

interface CreatedResourceInstance {
  readonly entry?: SingletonResourceEntry | undefined;
  readonly key?: string | undefined;
  readonly lease?: ResourceLease | undefined;
  readonly resource: AnyResource;
  readonly sharedDuringCreation: boolean;
  readonly value: unknown;
}

interface ResourceResolution {
  readonly created?: CreatedResourceInstance | undefined;
  readonly lease?: ResourceLease | undefined;
  readonly value: unknown;
}

interface ResolvedContainerNode {
  readonly cacheKey?: string | undefined;
  readonly overridden: boolean;
  readonly value: unknown;
}

/** Outcome from draining cached resource singletons. */
export interface ResourceDrainReport {
  /** Resource IDs whose cached singleton entries were disposed successfully. */
  readonly disposed: readonly string[];
  /** Resource IDs removed from the singleton cache before disposal. */
  readonly evicted: readonly string[];
  /**
   * Resource IDs that had cached or pending singleton entries, but not for the
   * stable context/config key supplied to `drainResources`.
   */
  readonly missed?: readonly string[] | undefined;
}

interface MutableResourceDrainReport {
  readonly disposed: string[];
  readonly evicted: string[];
  missed?: string[] | undefined;
}

// ---------------------------------------------------------------------------
// Instance creation
// ---------------------------------------------------------------------------

const toInternalResourceError = (id: string, error: unknown): InternalError => {
  const cause = error instanceof Error ? error : undefined;
  const message = cause?.message ?? String(error);
  return new InternalError(`Resource "${id}" failed to resolve: ${message}`, {
    ...(cause ? { cause } : {}),
    context: { resourceId: id },
  });
};

const getSingletonResourceCache = (
  declaredResource: AnyResource
): Map<string, SingletonResourceEntry> => {
  const existing = singletonResources.get(declaredResource);
  if (existing !== undefined) {
    return existing;
  }

  const created = new Map<string, SingletonResourceEntry>();
  singletonResources.set(declaredResource, created);
  return created;
};

const matchesExpectedUpstreams = (
  entry: SingletonResourceEntry,
  expectedDeps: Readonly<Record<string, unknown>> | undefined
): boolean => {
  if (entry.retainedUpstreams.length === 0) {
    return true;
  }
  return entry.retainedUpstreams.every((ref) =>
    Object.is(expectedDeps?.[ref.depKey], ref.value)
  );
};

const acquireCachedSingletonResourceByKey = (
  declaredResource: AnyResource,
  key: string,
  expectedDeps?: Readonly<Record<string, unknown>>
): ResourceLease | undefined => {
  const entry = singletonResources.get(declaredResource)?.get(key);
  if (entry === undefined || !matchesExpectedUpstreams(entry, expectedDeps)) {
    return undefined;
  }

  entry.activeLeases += 1;
  return { key, resource: declaredResource, value: entry.value };
};

const releaseResourceLease = (lease: ResourceLease): number => {
  const entry = singletonResources.get(lease.resource)?.get(lease.key);
  if (entry === undefined || entry.value !== lease.value) {
    return 0;
  }

  entry.activeLeases = Math.max(0, entry.activeLeases - 1);
  return entry.activeLeases;
};

const countActiveResourceLeases = (lease: ResourceLease): number => {
  const entry = singletonResources.get(lease.resource)?.get(lease.key);
  return entry === undefined || entry.value !== lease.value
    ? 0
    : entry.activeLeases;
};

const countCachedDependents = (lease: ResourceLease): number => {
  const entry = singletonResources.get(lease.resource)?.get(lease.key);
  return entry === undefined || entry.value !== lease.value
    ? 0
    : entry.dependents.size;
};

const releaseResourceLeases = (leases: readonly ResourceLease[]): void => {
  for (const lease of leases.toReversed()) {
    releaseResourceLease(lease);
  }
};

const detachFromUpstreams = (entry: SingletonResourceEntry): void => {
  for (const ref of entry.retainedUpstreams) {
    const upstreamEntry = singletonResources.get(ref.resource)?.get(ref.key);
    if (
      upstreamEntry !== undefined &&
      Object.is(upstreamEntry.value, ref.value)
    ) {
      upstreamEntry.dependents.delete(entry);
    }
  }
};

const attachToUpstreams = (entry: SingletonResourceEntry): void => {
  for (const ref of entry.retainedUpstreams) {
    const upstreamEntry = singletonResources.get(ref.resource)?.get(ref.key);
    if (
      upstreamEntry !== undefined &&
      Object.is(upstreamEntry.value, ref.value)
    ) {
      upstreamEntry.dependents.add(entry);
    }
  }
};

const deleteCachedSingletonResource = (
  declaredResource: AnyResource,
  key: string,
  value: unknown
): boolean => {
  const cache = singletonResources.get(declaredResource);
  const entry = cache?.get(key);
  if (entry === undefined || entry.value !== value) {
    return false;
  }

  cache?.delete(key);
  detachFromUpstreams(entry);
  return true;
};

const disposeResourceInstance = async (
  resource: AnyResource,
  value: unknown
): Promise<Result<void, Error>> => {
  if (resource.dispose === undefined) {
    return Result.ok();
  }

  try {
    await resource.dispose(value);
    return Result.ok();
  } catch (error: unknown) {
    const cause = error instanceof Error ? error : undefined;
    const message = cause?.message ?? String(error);
    return Result.err(
      new InternalError(
        `Resource "${resource.id}" failed to dispose: ${message}`,
        {
          ...(cause ? { cause } : {}),
          context: { resourceId: resource.id },
        }
      )
    );
  }
};

const toResourceLifecycleError = (
  message: string,
  errors: readonly Error[],
  cause?: Error,
  context?: Record<string, unknown>
): InternalError =>
  new InternalError(message, {
    ...(cause ? { cause } : {}),
    context: {
      ...context,
      failures: errors.map((error) => ({
        message: error.message,
        name: error.name,
        ...(error instanceof InternalError && error.context !== undefined
          ? { context: error.context }
          : {}),
      })),
    },
  });

const doCreateResourceInstance = async (
  declaredResource: AnyResource,
  resourceContext: RuntimeResourceContext,
  key: string,
  retainedUpstreams: readonly RetainedUpstreamRef[]
): Promise<Result<unknown, Error>> => {
  try {
    const created = await declaredResource.create(resourceContext as never);
    if (created.isErr()) {
      return created;
    }

    const instance = created.unwrap();
    const entry: SingletonResourceEntry = {
      activeLeases: 1,
      dependents: new Set(),
      retainedUpstreams,
      value: instance,
    };
    const cache = getSingletonResourceCache(declaredResource);
    const previous = cache.get(key);
    if (previous !== undefined) {
      detachFromUpstreams(previous);
    }
    cache.set(key, entry);
    attachToUpstreams(entry);
    return Result.ok(instance);
  } catch (error: unknown) {
    return Result.err(toInternalResourceError(declaredResource.id, error));
  }
};

const trackPendingCreation = (
  declaredResource: AnyResource,
  key: string,
  promise: Promise<Result<unknown, Error>>
): PendingCreation => {
  const entry: PendingCreation = { promise, waiters: 0 };
  const pending = pendingCreations.get(declaredResource);
  if (pending) {
    pending.set(key, entry);
  } else {
    pendingCreations.set(declaredResource, new Map([[key, entry]]));
  }
  return entry;
};

const createUncachedResourceInstance = async (
  declaredResource: AnyResource,
  resourceContext: RuntimeResourceContext
): Promise<Result<unknown, Error>> => {
  try {
    return await declaredResource.create(resourceContext as never);
  } catch (error: unknown) {
    return Result.err(toInternalResourceError(declaredResource.id, error));
  }
};

/**
 * Deduplicates concurrent creation of the same resource singleton.
 * If a creation is already in flight for this resource x context key,
 * returns the existing promise instead of spawning a second factory call.
 */
const createResourceInstance = async (
  declaredResource: AnyResource,
  resourceContext: RuntimeResourceContext,
  key: string,
  retainedUpstreams: readonly RetainedUpstreamRef[]
): Promise<Result<ResourceResolution, Error>> => {
  const inflight = pendingCreations.get(declaredResource)?.get(key);
  if (inflight) {
    inflight.waiters += 1;
    const resolved = await inflight.promise;
    if (resolved.isErr()) {
      return resolved;
    }
    const lease = acquireCachedSingletonResourceByKey(
      declaredResource,
      key,
      resourceContext.resources
    );
    return lease === undefined
      ? Result.err(
          new InternalError(
            `Resource "${declaredResource.id}" was created but is no longer cached`,
            { context: { resourceId: declaredResource.id } }
          )
        )
      : Result.ok({ lease, value: lease.value });
  }

  const promise = doCreateResourceInstance(
    declaredResource,
    resourceContext,
    key,
    retainedUpstreams
  );
  const pending = trackPendingCreation(declaredResource, key, promise);

  try {
    const resolved = await promise;
    if (resolved.isErr()) {
      return resolved;
    }
    const { value } = resolved;
    const lease = { key, resource: declaredResource, value };
    return Result.ok({
      created: {
        entry: singletonResources.get(declaredResource)?.get(key),
        key,
        lease,
        resource: declaredResource,
        sharedDuringCreation: pending.waiters > 0,
        value,
      },
      lease,
      value,
    });
  } finally {
    pendingCreations.get(declaredResource)?.delete(key);
  }
};

const rollbackCreatedResources = async (
  created: readonly CreatedResourceInstance[]
): Promise<Result<void, Error>> => {
  const failures: Error[] = [];

  for (const entry of created.toReversed()) {
    if (entry.lease !== undefined && entry.key !== undefined) {
      const activeLeases = countActiveResourceLeases(entry.lease);
      if (
        activeLeases > 0 ||
        countCachedDependents(entry.lease) > 0 ||
        entry.sharedDuringCreation
      ) {
        continue;
      }
      const deleted = deleteCachedSingletonResource(
        entry.resource,
        entry.key,
        entry.value
      );
      if (!deleted) {
        continue;
      }
    }
    const disposed = await disposeResourceInstance(entry.resource, entry.value);
    if (disposed.isErr()) {
      failures.push(disposed.error);
    }
  }

  return failures.length === 0
    ? Result.ok()
    : Result.err(
        toResourceLifecycleError(
          'Resource rollback failed during resource resolution',
          failures
        )
      );
};

interface ResourceContainerState {
  readonly acquiredLeases: ResourceLease[];
  readonly configValues: ConfigValues | undefined;
  readonly createdResources: CreatedResourceInstance[];
  readonly ctx: TrailContext;
  readonly overrides: ResourceOverrideMap | undefined;
  readonly resolvedById: Map<string, ResolvedContainerNode>;
}

const resolveNodeDependencies = async (
  declaredResource: AnyResource,
  resolveDependency: (
    depResource: AnyResource
  ) => Promise<Result<ResolvedContainerNode, Error>>
): Promise<
  Result<
    {
      readonly dependencyKeys: Readonly<Record<string, string>>;
      readonly hasOverriddenDep: boolean;
      readonly resolvedDeps: Readonly<Record<string, unknown>> | undefined;
      readonly retainedUpstreams: readonly RetainedUpstreamRef[];
    },
    Error
  >
> => {
  if (declaredResource.resources === undefined) {
    return Result.ok({
      dependencyKeys: {},
      hasOverriddenDep: false,
      resolvedDeps: undefined,
      retainedUpstreams: [],
    });
  }

  const resolvedDeps: Record<string, unknown> = {};
  const dependencyKeys: Record<string, string> = {};
  const retainedUpstreams: RetainedUpstreamRef[] = [];
  let hasOverriddenDep = false;

  for (const [depKey, depResource] of getResourceDependencyEntries(
    declaredResource
  )) {
    const depResult = await resolveDependency(depResource);
    if (depResult.isErr()) {
      return depResult;
    }
    resolvedDeps[depKey] = depResult.value.value;
    if (depResult.value.overridden || depResult.value.cacheKey === undefined) {
      hasOverriddenDep = true;
    } else {
      dependencyKeys[depKey] = depResult.value.cacheKey;
      retainedUpstreams.push({
        depKey,
        key: depResult.value.cacheKey,
        resource: depResource,
        value: depResult.value.value,
      });
    }
  }

  return Result.ok({
    dependencyKeys,
    hasOverriddenDep,
    resolvedDeps: Object.freeze(resolvedDeps),
    retainedUpstreams,
  });
};

const resolveNodeInContainer = async (
  declaredResource: AnyResource,
  state: ResourceContainerState
): Promise<Result<ResolvedContainerNode, Error>> => {
  const existing = state.resolvedById.get(declaredResource.id);
  if (existing !== undefined) {
    return Result.ok(existing);
  }

  const explicit = getExplicitOverrideOrExtension(
    state.ctx,
    state.overrides,
    declaredResource
  );
  if (explicit?.kind === 'override') {
    const node: ResolvedContainerNode = {
      overridden: true,
      value: explicit.value,
    };
    state.resolvedById.set(declaredResource.id, node);
    return Result.ok(node);
  }
  if (explicit?.kind === 'inherited') {
    // Hold the composing trail's singleton for this scope too. It keeps its
    // cache key, so resources that depend on it stay cached singletons.
    state.acquiredLeases.push(explicit.lease);
    const node: ResolvedContainerNode = {
      cacheKey: explicit.lease.key,
      overridden: false,
      value: explicit.lease.value,
    };
    state.resolvedById.set(declaredResource.id, node);
    return Result.ok(node);
  }

  const depsResult = await resolveNodeDependencies(
    declaredResource,
    (depResource) => resolveNodeInContainer(depResource, state)
  );
  if (depsResult.isErr()) {
    return depsResult;
  }

  const configResult = resolveResourceConfig(
    declaredResource,
    state.configValues
  );
  if (configResult.isErr()) {
    return configResult;
  }

  const resourceContext = toResourceContext(
    state.ctx,
    configResult.value,
    depsResult.value.resolvedDeps
  );

  if (depsResult.value.hasOverriddenDep) {
    const created = await createUncachedResourceInstance(
      declaredResource,
      resourceContext
    );
    if (created.isErr()) {
      return created;
    }
    const value = created.unwrap();
    state.createdResources.push({
      resource: declaredResource,
      sharedDuringCreation: false,
      value,
    });
    const node: ResolvedContainerNode = { overridden: true, value };
    state.resolvedById.set(declaredResource.id, node);
    return Result.ok(node);
  }

  const keyResult = safeResourceContextKey(
    declaredResource.id,
    resourceContext,
    depsResult.value.dependencyKeys
  );
  if (keyResult.isErr()) {
    return keyResult;
  }
  const key = keyResult.value;
  const cachedLease = acquireCachedSingletonResourceByKey(
    declaredResource,
    key,
    depsResult.value.resolvedDeps
  );
  if (cachedLease !== undefined) {
    state.acquiredLeases.push(cachedLease);
    const node: ResolvedContainerNode = {
      cacheKey: key,
      overridden: false,
      value: cachedLease.value,
    };
    state.resolvedById.set(declaredResource.id, node);
    return Result.ok(node);
  }

  const created = await createResourceInstance(
    declaredResource,
    resourceContext,
    key,
    depsResult.value.retainedUpstreams
  );
  if (created.isErr()) {
    return created;
  }

  const resolution = created.unwrap();
  if (resolution.lease !== undefined) {
    state.acquiredLeases.push(resolution.lease);
  }
  if (resolution.created !== undefined) {
    state.createdResources.push(resolution.created);
  }
  const node: ResolvedContainerNode = {
    cacheKey: key,
    overridden: false,
    value: resolution.value,
  };
  state.resolvedById.set(declaredResource.id, node);
  return Result.ok(node);
};

// ---------------------------------------------------------------------------
// Full trail resource resolution
// ---------------------------------------------------------------------------

const withResolvedResources = (
  ctx: TrailContext,
  resolvedResources: Record<string, unknown>,
  resolvedNodes: ReadonlyMap<string, ResolvedContainerNode>
): TrailContext => {
  // Keys from an outer scope stay: its resources are still on the context.
  const outer = ctx.extensions?.[RESOURCE_SCOPE_KEY];
  const cacheKeys = new Map(
    typeof outer === 'object' && outer !== null
      ? scopeCacheKeys.get(outer)
      : undefined
  );
  for (const id of Object.keys(resolvedResources)) {
    const cacheKey = resolvedNodes.get(id)?.cacheKey;
    if (cacheKey === undefined) {
      cacheKeys.delete(id);
    } else {
      cacheKeys.set(id, cacheKey);
    }
  }
  const scope = Object.freeze({});
  scopeCacheKeys.set(scope, cacheKeys);
  const extensions = {
    ...ctx.extensions,
    ...resolvedResources,
    [RESOURCE_SCOPE_KEY]: scope,
  };
  const resolvedCtx = { ...ctx, extensions } as MutableTrailContext;
  const lookup = createResourceLookup(() => resolvedCtx);
  resolvedCtx.resource = lookup;
  return resolvedCtx;
};

/**
 * Resolved trail context plus lease release for resources used by the run.
 */
export interface ResolvedResourceScope {
  readonly ctx: TrailContext;
  /**
   * Release this scope and drain only cached singletons created by it.
   * Retry after other scopes release their leases and drain their dependents.
   */
  drain(): Promise<Result<ResourceDrainReport, Error>>;
  release(): void | Promise<void>;
}

const createScopeRelease = (
  acquiredLeases: readonly ResourceLease[],
  ownedUncached: readonly CreatedResourceInstance[]
): (() => void | Promise<void>) => {
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    if (ownedUncached.length === 0) {
      releaseResourceLeases(acquiredLeases);
      return;
    }
    return (async () => {
      const failures: Error[] = [];
      try {
        for (const entry of ownedUncached.toReversed()) {
          const disposed = await disposeResourceInstance(
            entry.resource,
            entry.value
          );
          if (disposed.isErr()) {
            failures.push(disposed.error);
          }
        }
      } finally {
        releaseResourceLeases(acquiredLeases);
      }
      if (failures.length > 0) {
        throw toResourceLifecycleError(
          'Resource release failed while disposing uncached resources',
          failures
        );
      }
    })();
  };
};

const releaseNoResources = (): undefined => undefined;
const drainNoResources = async (): Promise<
  Result<ResourceDrainReport, Error>
> => Result.ok({ disposed: [], evicted: [] });

const createScopeDrain = (
  release: () => void | Promise<void>,
  created: readonly CreatedResourceInstance[]
): (() => Promise<Result<ResourceDrainReport, Error>>) => {
  let completed: Result<ResourceDrainReport, Error> | undefined;
  let pending: Promise<Result<ResourceDrainReport, Error>> | undefined;
  return async () => {
    if (completed !== undefined) {
      return completed;
    }
    pending ??= (async () => {
      const report: MutableResourceDrainReport = { disposed: [], evicted: [] };
      const failures: Error[] = [];
      try {
        await release();
      } catch (error: unknown) {
        failures.push(
          error instanceof Error ? error : new Error(String(error))
        );
      }
      for (const owned of created.toReversed()) {
        if (owned.key === undefined || owned.entry === undefined) {
          continue;
        }
        const entry = singletonResources.get(owned.resource)?.get(owned.key);
        // A retry may encounter the same value under a new owner's cache entry.
        if (entry !== owned.entry) {
          continue;
        }
        // Global drains may retain shared upstreams. A scope still owns these
        // entries and must stay retryable until their dependents are gone.
        if (entry.activeLeases === 0 && entry.dependents.size > 0) {
          const resourceId = owned.resource.id;
          failures.push(
            new InternalError(
              `Resource "${resourceId}" still has cached dependents`,
              {
                context: { dependents: entry.dependents.size, resourceId },
              }
            )
          );
          continue;
        }
        // eslint-disable-next-line no-use-before-define -- scope drains run after module initialization
        await drainCachedEntry(
          owned.resource,
          owned.key,
          entry,
          report,
          failures
        );
      }
      return failures.length === 0
        ? Result.ok(report)
        : Result.err(
            toResourceLifecycleError(
              'Resource scope drain failed',
              failures,
              undefined,
              { disposed: report.disposed, evicted: report.evicted }
            )
          );
    })();
    const result = await pending;
    pending = undefined;
    if (result.isOk()) {
      completed = result;
    }
    return result;
  };
};

/** Undo a failed resolution and return the error that caused it. */
const rollbackResolution = async (
  resourceId: string,
  state: ResourceContainerState,
  error: Error
): Promise<Result<never, Error>> => {
  releaseResourceLeases(state.acquiredLeases);
  const rolledBack = await rollbackCreatedResources(state.createdResources);
  return rolledBack.isErr()
    ? Result.err(
        toResourceLifecycleError(
          `Resource resolution failed for "${resourceId}" and rollback also failed`,
          [rolledBack.error],
          error
        )
      )
    : Result.err(error);
};

/**
 * Resolve all declared resources for a resource-bearing declaration.
 *
 * Validates per-resource config, checks overrides and caches, and creates
 * new instances as needed. Returns an enriched context with all resource
 * instances injected into extensions. Callers own the returned `release`.
 *
 * @example
 * ```ts
 * const scope = await createResources(
 *   { resources: [secretsStore] },
 *   createTrailContext()
 * );
 * if (scope.isOk()) {
 *   const secrets = secretsStore.from(scope.value.ctx);
 *   await scope.value.release();
 * }
 * ```
 */
export const createResources = async (
  trail: Pick<AnyTrail, 'resources'>,
  ctx: TrailContext,
  overrides?: ResourceOverrideMap,
  configValues?: ConfigValues
): Promise<Result<ResolvedResourceScope, Error>> => {
  const resources = [...new Set(trail.resources)];
  if (resources.length === 0) {
    return Result.ok({
      ctx,
      drain: drainNoResources,
      release: releaseNoResources,
    });
  }

  const graphResult = resolveResourceGraph(resources);
  if (graphResult.isErr()) {
    return graphResult;
  }

  const state: ResourceContainerState = {
    acquiredLeases: [],
    configValues,
    createdResources: [],
    ctx,
    overrides,
    resolvedById: new Map(),
  };
  const resolvedResources: Record<string, unknown> = {};

  for (const declaredResource of resources) {
    const resolved = await resolveNodeInContainer(declaredResource, state);
    if (resolved.isErr()) {
      return await rollbackResolution(
        declaredResource.id,
        state,
        resolved.error
      );
    }
    resolvedResources[declaredResource.id] = resolved.value.value;
  }

  const ownedUncached = state.createdResources.filter(
    (entry) => entry.lease === undefined
  );
  const release = createScopeRelease(state.acquiredLeases, ownedUncached);
  return Result.ok({
    ctx: withResolvedResources(ctx, resolvedResources, state.resolvedById),
    drain: createScopeDrain(release, state.createdResources),
    release,
  });
};

// ---------------------------------------------------------------------------
// Dry runs
// ---------------------------------------------------------------------------

/**
 * Resources shared by everything one dry run executes.
 *
 * Each resource gets one dry-run instance, so a composed trail reads what the
 * trails before it staged. Nothing is disposed until the whole dry run ends,
 * because a dry-run instance may still read through its live one.
 */
export interface DryRunSession {
  resolve(
    trail: Pick<AnyTrail, 'resources'>,
    ctx: TrailContext,
    overrides?: ResourceOverrideMap,
    configValues?: ConfigValues
  ): Promise<Result<TrailContext, Error>>;
  release(): Promise<void>;
}

const toDryRunInstance = async (
  declaredResource: AnyResource,
  live: unknown
): Promise<Result<DryRunInstance<unknown>, Error>> => {
  if (declaredResource.dryRun === undefined) {
    return Result.ok({ instance: live });
  }
  try {
    return await declaredResource.dryRun(live);
  } catch (error: unknown) {
    return Result.err(toInternalResourceError(declaredResource.id, error));
  }
};

/** Start a dry run. The invocation that creates the session releases it. */
export const createDryRunSession = (): DryRunSession => {
  const acquiredLeases: ResourceLease[] = [];
  const createdResources: CreatedResourceInstance[] = [];
  const liveById = new Map<string, ResolvedContainerNode>();
  const instancesById = new Map<string, DryRunInstance<unknown>>();
  let queue: Promise<unknown> = Promise.resolve();
  let released = false;

  const resolveInstance = async (
    declaredResource: AnyResource,
    ctx: TrailContext,
    overrides: ResourceOverrideMap | undefined,
    configValues: ConfigValues | undefined
  ): Promise<Result<DryRunInstance<unknown>, Error>> => {
    const existing = instancesById.get(declaredResource.id);
    if (existing !== undefined) {
      return Result.ok(existing);
    }
    // Resolve into a scratch state, so a failure rolls back only its own work.
    const state: ResourceContainerState = {
      acquiredLeases: [],
      configValues,
      createdResources: [],
      ctx,
      overrides,
      resolvedById: new Map(liveById),
    };
    const live = await resolveNodeInContainer(declaredResource, state);
    const instance = live.isErr()
      ? live
      : await toDryRunInstance(declaredResource, live.value.value);
    if (instance.isErr()) {
      return await rollbackResolution(
        declaredResource.id,
        state,
        instance.error
      );
    }
    acquiredLeases.push(...state.acquiredLeases);
    createdResources.push(...state.createdResources);
    for (const [id, node] of state.resolvedById) {
      liveById.set(id, node);
    }
    instancesById.set(declaredResource.id, instance.value);
    return instance;
  };

  const resolveTrailResources: DryRunSession['resolve'] = async (
    trail,
    ctx,
    overrides,
    configValues
  ) => {
    const resources = [...new Set(trail.resources)];
    const graph = resolveResourceGraph(resources);
    if (graph.isErr()) {
      return graph;
    }
    const resolved: Record<string, unknown> = {};
    for (const declaredResource of resources) {
      const instance = await resolveInstance(
        declaredResource,
        ctx,
        overrides,
        configValues
      );
      if (instance.isErr()) {
        return instance;
      }
      resolved[declaredResource.id] = instance.value.instance;
    }
    return Result.ok(
      resources.length === 0
        ? ctx
        : withResolvedResources(ctx, resolved, liveById)
    );
  };

  return {
    async release() {
      if (released) {
        return;
      }
      released = true;
      await queue;
      const failures: Error[] = [];
      const attempt = async (
        dispose: () => void | Promise<void>
      ): Promise<void> => {
        try {
          await dispose();
        } catch (error: unknown) {
          failures.push(
            error instanceof Error ? error : new Error(String(error))
          );
        }
      };
      for (const { dispose } of [...instancesById.values()].toReversed()) {
        if (dispose !== undefined) {
          await attempt(dispose);
        }
      }
      await attempt(
        createScopeRelease(
          acquiredLeases,
          createdResources.filter((entry) => entry.lease === undefined)
        )
      );
      if (failures.length > 0) {
        throw toResourceLifecycleError(
          'Dry run release failed while disposing resources',
          failures
        );
      }
    },
    // Concurrent branches take turns, so two of them never build an instance
    // for the same resource.
    async resolve(trail, ctx, overrides, configValues) {
      const previous = queue;
      const turn = Promise.withResolvers<true>();
      queue = turn.promise;
      await previous;
      try {
        return await resolveTrailResources(trail, ctx, overrides, configValues);
      } finally {
        turn.resolve(true);
      }
    },
  };
};

const toResourceInUseError = (
  resource: AnyResource,
  activeLeases: number
): InternalError =>
  new InternalError(`Resource "${resource.id}" is still in use`, {
    context: { activeLeases, resourceId: resource.id },
  });

const drainCachedEntry = async (
  resource: AnyResource,
  key: string,
  entry: SingletonResourceEntry,
  report: MutableResourceDrainReport,
  failures: Error[]
): Promise<void> => {
  if (entry.activeLeases > 0) {
    failures.push(toResourceInUseError(resource, entry.activeLeases));
    return;
  }
  if (entry.dependents.size > 0) {
    return;
  }

  const deleted = deleteCachedSingletonResource(resource, key, entry.value);
  if (!deleted) {
    return;
  }
  report.evicted.push(resource.id);

  const result = await disposeResourceInstance(resource, entry.value);
  if (result.isErr()) {
    failures.push(result.error);
  } else if (resource.dispose !== undefined) {
    report.disposed.push(resource.id);
  }
};

const recordDrainMiss = (
  resource: AnyResource,
  report: MutableResourceDrainReport
): void => {
  report.missed ??= [];
  if (report.missed.includes(resource.id)) {
    return;
  }
  report.missed.push(resource.id);
};

const hasKeyOtherThan = <T>(
  entries: ReadonlyMap<string, T> | undefined,
  key: string
): boolean => {
  if (entries === undefined) {
    return false;
  }
  for (const existingKey of entries.keys()) {
    if (existingKey !== key) {
      return true;
    }
  }
  return false;
};

const hasOtherSingletonKeys = (
  key: string,
  cache: ReadonlyMap<string, SingletonResourceEntry> | undefined,
  pending: ReadonlyMap<string, PendingCreation> | undefined
): boolean => hasKeyOtherThan(cache, key) || hasKeyOtherThan(pending, key);

/**
 * Evict and dispose cached resource singletons for a stable resource context.
 *
 * Call this from surface or test shutdown paths with the same `ctx` and
 * `configValues` used for execution. The returned report lists resources
 * removed from the singleton cache and resources whose `dispose` hook ran
 * successfully. On partial failure, the `InternalError` context still includes
 * the report arrays so callers can tell what cleanup already happened.
 */
const hasActiveSingletonState = (resource: AnyResource): boolean => {
  const cache = singletonResources.get(resource);
  const pending = pendingCreations.get(resource);
  return (
    (cache !== undefined && cache.size > 0) ||
    (pending !== undefined && pending.size > 0)
  );
};

const collectResourcesNeededForDrainKeys = (
  ordered: readonly AnyResource[]
): ReadonlySet<AnyResource> => {
  const needed = new Set<AnyResource>();
  for (const resource of ordered.toReversed()) {
    if (hasActiveSingletonState(resource) || needed.has(resource)) {
      needed.add(resource);
      for (const dependency of getResourceDependencies(resource)) {
        needed.add(dependency);
      }
    }
  }
  return needed;
};

const computeDrainKeys = (
  ordered: readonly AnyResource[],
  needed: ReadonlySet<AnyResource>,
  ctx: TrailContext,
  configValues: ConfigValues | undefined
): {
  readonly keyFailures: ReadonlyMap<string, Error>;
  readonly resolvedKeys: ReadonlyMap<string, string>;
  readonly upstreamFailures: ReadonlyMap<string, Error>;
} => {
  const resolvedKeys = new Map<string, string>();
  const keyFailures = new Map<string, Error>();
  const upstreamFailures = new Map<string, Error>();

  for (const resource of ordered) {
    if (!needed.has(resource)) {
      continue;
    }

    let missingUpstreamError: Error | undefined;
    const dependencyKeys: Record<string, string> = {};
    for (const [depKey, depResource] of getResourceDependencyEntries(
      resource
    )) {
      const upstreamKey = resolvedKeys.get(depResource.id);
      if (upstreamKey === undefined) {
        missingUpstreamError =
          keyFailures.get(depResource.id) ??
          upstreamFailures.get(depResource.id);
        break;
      }
      dependencyKeys[depKey] = upstreamKey;
    }

    const configResult = resolveResourceConfig(resource, configValues);
    if (configResult.isErr()) {
      keyFailures.set(resource.id, configResult.error);
      continue;
    }
    if (missingUpstreamError !== undefined) {
      upstreamFailures.set(resource.id, missingUpstreamError);
      continue;
    }

    const keyResult = safeResourceContextKey(
      resource.id,
      toResourceContext(ctx, configResult.value),
      dependencyKeys
    );
    if (keyResult.isErr()) {
      keyFailures.set(resource.id, keyResult.error);
      continue;
    }

    resolvedKeys.set(resource.id, keyResult.value);
  }

  return { keyFailures, resolvedKeys, upstreamFailures };
};

const drainAllCachedEntries = async (
  resource: AnyResource,
  cache: ReadonlyMap<string, SingletonResourceEntry> | undefined,
  report: MutableResourceDrainReport,
  failures: Error[]
): Promise<void> => {
  if (cache === undefined) {
    return;
  }
  for (const [key, entry] of [...cache.entries()].toReversed()) {
    await drainCachedEntry(resource, key, entry, report, failures);
  }
};

/** Evict cached resource instances and dispose them, dependents first. */
export const drainResources = async (
  resources: readonly AnyResource[],
  ctx: TrailContext,
  configValues?: ConfigValues
): Promise<Result<ResourceDrainReport, Error>> => {
  const uniqueRoots = [...new Set(resources)];
  if (uniqueRoots.length === 0) {
    return Result.ok({ disposed: [], evicted: [] });
  }

  const graphResult = resolveResourceGraph(uniqueRoots);
  if (graphResult.isErr()) {
    return graphResult;
  }

  const ordered = graphResult.value;
  const needed = collectResourcesNeededForDrainKeys(ordered);
  if (needed.size === 0) {
    return Result.ok({ disposed: [], evicted: [] });
  }

  const { keyFailures, resolvedKeys, upstreamFailures } = computeDrainKeys(
    ordered,
    needed,
    ctx,
    configValues
  );
  const report: MutableResourceDrainReport = { disposed: [], evicted: [] };
  const failures: Error[] = [];
  const reportedFailures = new Set<Error>();

  const recordFailureOnce = (error: Error): void => {
    if (!reportedFailures.has(error)) {
      reportedFailures.add(error);
      failures.push(error);
    }
  };

  for (const resource of ordered.toReversed()) {
    const cache = singletonResources.get(resource);
    const pending = pendingCreations.get(resource);
    if (
      (cache === undefined || cache.size === 0) &&
      (pending === undefined || pending.size === 0)
    ) {
      continue;
    }

    const configFailure = keyFailures.get(resource.id);
    if (configFailure !== undefined) {
      recordFailureOnce(configFailure);
      await drainAllCachedEntries(resource, cache, report, failures);
      continue;
    }

    const key = resolvedKeys.get(resource.id);
    if (key === undefined) {
      const upstreamFailure = upstreamFailures.get(resource.id);
      if (upstreamFailure !== undefined) {
        recordFailureOnce(upstreamFailure);
      }
      await drainAllCachedEntries(resource, cache, report, failures);
      continue;
    }

    const hasAdditionalKeys = hasOtherSingletonKeys(key, cache, pending);
    const pendingForKey = pending?.get(key);
    if (pendingForKey !== undefined) {
      if (hasAdditionalKeys) {
        recordDrainMiss(resource, report);
      }
      failures.push(toResourceInUseError(resource, pendingForKey.waiters + 1));
      continue;
    }

    const entry = cache?.get(key);
    if (entry === undefined) {
      recordDrainMiss(resource, report);
      continue;
    }

    if (hasAdditionalKeys) {
      recordDrainMiss(resource, report);
    }
    await drainCachedEntry(resource, key, entry, report, failures);
  }

  return failures.length === 0
    ? Result.ok(report)
    : Result.err(
        toResourceLifecycleError('Resource drain failed', failures, undefined, {
          disposed: report.disposed,
          evicted: report.evicted,
          ...(report.missed === undefined ? {} : { missed: report.missed }),
        })
      );
};
