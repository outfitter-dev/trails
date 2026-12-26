import { deriveConfigSecretFields } from '@ontrails/config/secret-fields';
import {
  getResourceDependencies,
  isLiveTrailVersionEntry,
  ValidationError,
} from '@ontrails/core';
import type {
  ActivationSource,
  AnyResource,
  Topo,
  WebhookSource,
} from '@ontrails/core';

import { deployRoles } from './schema.js';
import type { DeployFacts, DeployRole } from './schema.js';

/**
 * Read a resource's infrastructure role from its `role` field.
 *
 * Returns undefined for a resource no deploy provider binds, such as an API
 * client.
 *
 * @example
 * ```ts
 * import { deriveResourceRole } from '@ontrails/deploy';
 * import { kv } from '@ontrails/kv';
 *
 * const role = deriveResourceRole(kv('flags')); // 'kv'
 * ```
 */
export const deriveResourceRole = (
  definition: AnyResource
): DeployRole | undefined => {
  const role = 'role' in definition ? definition.role : undefined;
  return deployRoles.find((known) => known === role);
};

/** Resources a webhook's `verify` reads, which its trail need not declare. */
const deriveVerifierResources = (
  source: ActivationSource
): readonly AnyResource[] =>
  source.kind === 'webhook' ? ((source as WebhookSource).resources ?? []) : [];

/**
 * List every resource the running app can reach, sorted by ID.
 *
 * Includes resources declared only on a trail contract, on a live older
 * version, on a webhook source, or as another resource's dependency, which
 * `topo()` does not register itself.
 *
 * @example
 * ```ts
 * import { collectDeployResources } from '@ontrails/deploy';
 *
 * const ids = collectDeployResources(app).map((definition) => definition.id);
 * ```
 */
export const collectDeployResources = (graph: Topo): readonly AnyResource[] => {
  const definitions = new Map<string, AnyResource>();
  // Registered resources go first, so they win over a same-ID declaration.
  const pending: AnyResource[] = [
    ...graph.listResources(),
    ...graph.list().flatMap((graphTrail) => [
      ...graphTrail.resources,
      ...Object.values(graphTrail.versions ?? {})
        .filter(isLiveTrailVersionEntry)
        .flatMap((entry) => entry.resources ?? []),
      ...graphTrail.activationSources.flatMap(({ source }) =>
        deriveVerifierResources(source)
      ),
    ]),
  ];
  // The loop also visits the dependencies it appends.
  for (const definition of pending) {
    if (!definitions.has(definition.id)) {
      definitions.set(definition.id, definition);
      pending.push(...getResourceDependencies(definition));
    }
  }
  return [...definitions.values()].toSorted((left, right) =>
    left.id.localeCompare(right.id)
  );
};

export const deriveResources = (
  definitions: readonly AnyResource[]
): DeployFacts['resources'] =>
  definitions.flatMap((definition) => {
    const role = deriveResourceRole(definition);
    if (role === undefined) {
      return [];
    }
    const provider =
      'targetLocked' in definition ? definition.targetLocked : undefined;
    return [
      {
        resourceId: definition.id,
        role,
        ...(typeof provider === 'string' ? { targetLocked: { provider } } : {}),
      },
    ];
  });

/** One fact per activation source that `read` recognizes, in a stable order. */
const collectTriggers = <Fact extends object>(
  graph: Topo,
  read: (source: ActivationSource) => Fact | undefined
): (Fact & { sourceId: string; trailId: string })[] =>
  graph
    .list()
    .flatMap((graphTrail) =>
      graphTrail.activationSources.flatMap(({ source }) => {
        const fact = read(source);
        return fact === undefined
          ? []
          : [{ ...fact, sourceId: source.id, trailId: graphTrail.id }];
      })
    )
    .toSorted(
      (left, right) =>
        left.trailId.localeCompare(right.trailId) ||
        left.sourceId.localeCompare(right.sourceId)
    );

/**
 * List the queues that activate a trail, sorted by trail then source ID.
 *
 * @example
 * ```ts
 * import { deriveQueueTriggers } from '@ontrails/deploy';
 *
 * const queues = deriveQueueTriggers(app).map((trigger) => trigger.queue);
 * ```
 */
export const deriveQueueTriggers = (
  graph: Topo
): DeployFacts['triggers']['queues'] =>
  collectTriggers(graph, (source) =>
    source.kind === 'queue' && typeof source.queue === 'string'
      ? { queue: source.queue.trim() }
      : undefined
  );

/**
 * List the schedules that activate a trail, sorted by trail then source ID.
 *
 * Crons are recorded trimmed and single-spaced, with the timezone as declared.
 *
 * @example
 * ```ts
 * import { deriveScheduleTriggers } from '@ontrails/deploy';
 *
 * const crons = deriveScheduleTriggers(app).map((trigger) => trigger.cron);
 * ```
 */
export const deriveScheduleTriggers = (
  graph: Topo
): DeployFacts['triggers']['schedules'] =>
  collectTriggers(graph, (source) =>
    source.kind === 'schedule' && typeof source.cron === 'string'
      ? {
          cron: source.cron.trim().replaceAll(/\s+/g, ' '),
          ...(source.timezone === undefined
            ? {}
            : { timezone: source.timezone }),
        }
      : undefined
  );

export const deriveWebhookTriggers = (
  graph: Topo
): DeployFacts['triggers']['webhooks'] =>
  collectTriggers(graph, (source) =>
    source.kind === 'webhook' && typeof source.path === 'string'
      ? {
          method: (source.method ?? 'POST').toUpperCase(),
          path: source.path,
        }
      : undefined
  );

/**
 * Secret names stated by the app, by resource ID.
 *
 * Use it for a resource whose config schema cannot be read, such as one that
 * picks an adapter when it starts. An empty list says the resource needs none.
 */
export type DeclaredSecretNames = Readonly<Record<string, readonly string[]>>;

const readSecretNames = (definition: AnyResource): readonly string[] => {
  if (definition.config === undefined) {
    return [];
  }
  const derived = deriveConfigSecretFields(definition.config);
  if (!derived.complete) {
    throw new ValidationError(
      `Cannot derive secret names for resource "${definition.id}": ${derived.reason} at ${derived.path || 'the config root'}. Name them in the deploy overlay options, as { secrets: { "${definition.id}": ["NAME"] } }, or use [] when it needs none.`,
      { context: { resourceId: definition.id } }
    );
  }
  return derived.fields.flatMap((field) =>
    field.env !== undefined &&
    field.required &&
    field.ancestors.every(
      (ancestor) => !ancestor.optional && !ancestor.defaulted
    )
      ? [field.env]
      : []
  );
};

/** Reject a value pasted where its name belongs, before it reaches the lock. */
const parseDeclaredNames = (
  resourceId: string,
  names: readonly string[]
): readonly string[] => {
  if (names.some((name) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))) {
    throw new ValidationError(
      `Deploy secrets for resource "${resourceId}" must be environment variable names, such as "AUTH_SECRET"`
    );
  }
  return [...new Set(names)];
};

/**
 * List the environment variables that must hold a secret, by resource.
 *
 * Only names are read, never values. Names in `declared` replace what the
 * config schema says for that resource. Throws a `ValidationError` when a
 * schema cannot be read and nothing is declared, because a partial list would
 * let a deploy go out without a secret.
 *
 * @example
 * ```ts
 * import { collectDeployResources, deriveSecretNames } from '@ontrails/deploy';
 *
 * const secrets = deriveSecretNames(collectDeployResources(app), {
 *   auth: ['AUTH_SECRET'],
 * });
 * ```
 */
export const deriveSecretNames = (
  resources: readonly AnyResource[],
  declared: DeclaredSecretNames = {}
): DeployFacts['secrets'] => {
  const known = new Set(resources.map((definition) => definition.id));
  const unknown = Object.keys(declared).filter((id) => !known.has(id));
  if (unknown.length > 0) {
    throw new ValidationError(
      `Deploy secrets name resources the app does not have: ${unknown.join(', ')}`
    );
  }
  return resources
    .flatMap((definition) => {
      const names = Object.hasOwn(declared, definition.id)
        ? parseDeclaredNames(definition.id, declared[definition.id] ?? [])
        : readSecretNames(definition);
      return names.map((name) => ({ name, resourceId: definition.id }));
    })
    .toSorted(
      (left, right) =>
        left.resourceId.localeCompare(right.resourceId) ||
        left.name.localeCompare(right.name)
    );
};
