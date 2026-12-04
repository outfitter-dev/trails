import { deriveConfigSecretFields } from '@ontrails/config';
import { isLiveTrailVersionEntry, ValidationError } from '@ontrails/core';
import type { AnyResource, Topo } from '@ontrails/core';

/** Portable infrastructure role named by the deployment facts. */
export type CloudflareResourceRole = 'blob' | 'kv' | 'queue' | 'store';
const serviceRoles: Readonly<Record<string, CloudflareResourceRole>> = {
  d1: 'store',
  kv: 'kv',
  queues: 'queue',
  r2: 'blob',
};

export const resourceDeployRole = (
  definition: AnyResource
): CloudflareResourceRole | undefined => {
  const service = definition.meta?.['cloudflare.service'];
  return typeof service === 'string' ? serviceRoles[service] : undefined;
};

/** Every resource visible to runtime, including declarations on live versions. */
export const collectDeployResources = (graph: Topo): readonly AnyResource[] => {
  const definitions = new Map(
    graph.listResources().map((item) => [item.id, item])
  );
  for (const graphTrail of graph.list()) {
    for (const definition of [
      ...graphTrail.resources,
      ...Object.values(graphTrail.versions ?? {})
        .filter(isLiveTrailVersionEntry)
        .flatMap((entry) => entry.resources ?? []),
    ]) {
      if (!definitions.has(definition.id)) {
        definitions.set(definition.id, definition);
      }
    }
  }
  return [...definitions.values()].toSorted((left, right) =>
    left.id.localeCompare(right.id)
  );
};

export const deriveQueueConsumers = (graph: Topo) =>
  graph
    .list()
    .flatMap((graphTrail) =>
      graphTrail.activationSources.flatMap(({ source }) =>
        source.kind === 'queue' && typeof source.queue === 'string'
          ? [
              {
                queue: source.queue.trim(),
                sourceId: source.id,
                trailId: graphTrail.id,
              },
            ]
          : []
      )
    )
    .toSorted(
      (left, right) =>
        left.trailId.localeCompare(right.trailId) ||
        left.sourceId.localeCompare(right.sourceId)
    );

export const deriveSecretNames = (resources: readonly AnyResource[]) =>
  resources
    .flatMap((definition) => {
      if (definition.config === undefined) {
        return [];
      }
      const derived = deriveConfigSecretFields(definition.config);
      if (!derived.complete) {
        throw new ValidationError(
          `Cannot derive secret names for resource "${definition.id}": ${derived.reason} at ${derived.path}`
        );
      }
      return derived.fields.flatMap((field) =>
        field.env !== undefined &&
        field.required &&
        field.ancestors.every(
          (ancestor) => !ancestor.optional && !ancestor.defaulted
        )
          ? [{ name: field.env, resourceId: definition.id }]
          : []
      );
    })
    .toSorted(
      (left, right) =>
        left.resourceId.localeCompare(right.resourceId) ||
        left.name.localeCompare(right.name)
    );
