/**
 * Cloudflare lock facts.
 *
 * The adapter's `trails.lock` overlay: `derive` derives the topo's env-bound
 * resources (resources with a registered {@link EnvBindingSpec | env
 * binding}, such as every `cloudflareKv` definition) into
 * `overlays['deploy.cloudflare']`, listing the wrangler binding name each resource
 * resolves from, plus one fact per core `schedule()` source: the normalized
 * cron and the UTC-only realization Cron Triggers impose. The import from
 * `@ontrails/adapter-kit` is type-only — the adapter never depends on the
 * adapter kit at runtime.
 */

import type { Overlay } from '@ontrails/adapter-kit';
import type { AnyResource, Topo } from '@ontrails/core';
import {
  CLOUDFLARE_CRON_REALIZATION,
  cloudflareFactsSchema,
} from './deploy-schema.js';
import type {
  CloudflareLockFacts,
  CloudflareScheduleFact,
} from './deploy-schema.js';

import { normalizeCron } from './cron.js';
import { getEnvBinding } from './env.js';
import {
  collectDeployResources,
  deriveQueueConsumers,
  deriveSecretNames,
  resourceDeployRole,
} from './deploy-facts.js';
import { parseWorkersHostConfig } from './workers/host.js';
import type { WorkersHostConfig } from './workers/host.js';
import type { EnvBindingSpec } from './env.js';

/**
 * How Cloudflare realizes a cron: Cron Triggers evaluate in UTC only, so a
 * schedule that declares another timezone cannot run as declared.
 *
 * @example
 * ```ts
 * import { CLOUDFLARE_CRON_REALIZATION } from '@ontrails/cloudflare';
 *
 * // 'utc-only': every schedule fact in the overlay carries it
 * const realization = CLOUDFLARE_CRON_REALIZATION;
 * ```
 */
export { CLOUDFLARE_CRON_REALIZATION } from './deploy-schema.js';
export type {
  CloudflareLockFacts,
  CloudflareScheduleFact,
} from './deploy-schema.js';

/**
 * Every resource visible on the topo: module-registered resources plus
 * resources declared on trail contracts (including fork version entries),
 * which core executes with but `topo()` does not auto-register.
 */
const deriveBindings = (graph: Topo): CloudflareLockFacts['bindings'] =>
  collectDeployResources(graph)
    .map((definition) => ({
      definition,
      spec: getEnvBinding(definition),
    }))
    .filter(
      (entry): entry is { definition: AnyResource; spec: EnvBindingSpec } =>
        entry.spec !== undefined
    )
    .map((entry) => ({
      binding: entry.spec.binding,
      resourceId: entry.definition.id,
      ...(resourceDeployRole(entry.definition) === undefined
        ? {}
        : { role: resourceDeployRole(entry.definition) }),
      targetLocked: true,
    }))
    .toSorted(
      (a, b) =>
        a.resourceId.localeCompare(b.resourceId) ||
        a.binding.localeCompare(b.binding)
    );

const deriveSchedules = (graph: Topo): CloudflareLockFacts['schedules'] => {
  const facts: CloudflareScheduleFact[] = [];
  for (const graphTrail of graph.list()) {
    for (const activation of graphTrail.activationSources) {
      const { source } = activation;
      if (source.kind !== 'schedule' || typeof source.cron !== 'string') {
        continue;
      }
      facts.push({
        cron: normalizeCron(source.cron),
        realization: CLOUDFLARE_CRON_REALIZATION,
        sourceId: source.id,
        ...(source.timezone === undefined ? {} : { timezone: source.timezone }),
        trailId: graphTrail.id,
      });
    }
  }
  return facts.toSorted(
    (a, b) =>
      a.trailId.localeCompare(b.trailId) ||
      a.sourceId.localeCompare(b.sourceId) ||
      a.cron.localeCompare(b.cron)
  );
};

const derive = (
  graph: Topo,
  host: WorkersHostConfig = {}
): CloudflareLockFacts => ({
  bindings: deriveBindings(graph),
  host,
  queueConsumers: deriveQueueConsumers(graph),
  requiredSecrets: deriveSecretNames(collectDeployResources(graph)),
  schedules: deriveSchedules(graph),
});

/**
 * The Cloudflare adapter's `trails.lock` overlay.
 *
 * An app opts in by exporting `trailsOverlays` next to its topo export;
 * `trails compile` then validates `derive(topo)` against the facts schema
 * and embeds the result as `overlays['deploy.cloudflare']`, listing every env-bound
 * resource's wrangler binding and every `schedule()` source's normalized
 * cron with its UTC-only realization. Derivation is deterministic: the same
 * topo always yields the same facts, sorted by resource ID then binding, and
 * by trail ID, source ID then cron.
 *
 * @example
 * ```ts
 * import { cloudflareOverlay, cloudflareKv } from '@ontrails/cloudflare';
 * import { topo } from '@ontrails/core';
 *
 * export const flags = cloudflareKv('flags', { binding: 'FLAGS' });
 * export const app = topo('my-worker', { flags });
 * export const trailsOverlays = [cloudflareOverlay];
 * // `trails compile` embeds overlays['deploy.cloudflare']:
 * // bindings includes { binding: 'FLAGS', resourceId: 'flags', role: 'kv', targetLocked: true }
 * ```
 */
export const cloudflareOverlay = {
  derive,
  namespace: 'deploy.cloudflare',
  schema: cloudflareFactsSchema,
} satisfies Overlay;

/**
 * Derive deployment facts from the same host value passed to createWorkersHandler.
 * @example
 * ```ts
 * const host = { assets: { binding: 'ASSETS' }, mcp: { path: '/mcp' } };
 * export const trailsOverlays = [createCloudflareOverlay(host)];
 * ```
 */
export const createCloudflareOverlay = (
  host: WorkersHostConfig
): typeof cloudflareOverlay => {
  const parsed = parseWorkersHostConfig(host);
  return {
    ...cloudflareOverlay,
    derive: (graph: Topo) => derive(graph, parsed),
  };
};
