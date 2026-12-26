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
  collectDeployResources,
  deriveDeployProviderNamespace,
  deriveQueueTriggers,
  deriveResourceRole,
  deriveScheduleTriggers,
  deriveSecretNames,
} from '@ontrails/deploy';
import type { DeployOverlayOptions, DeployRole } from '@ontrails/deploy';
import {
  CLOUDFLARE_CRON_REALIZATION,
  cloudflareFactsSchema,
} from './deploy-schema.js';
import type { CloudflareLockFacts } from './deploy-schema.js';

import { getEnvBinding } from './env.js';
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

/** Roles named by the `cloudflare.service` metadata that came before `role`. */
const serviceRoles = new Map<unknown, DeployRole>([
  ['d1', 'store'],
  ['kv', 'kv'],
  ['queues', 'queue'],
  ['r2', 'blob'],
]);

const deriveBindingRole = (definition: AnyResource): DeployRole | undefined =>
  deriveResourceRole(definition) ??
  serviceRoles.get(definition.meta?.['cloudflare.service']);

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
    .map((entry) => {
      const role = deriveBindingRole(entry.definition);
      return {
        binding: entry.spec.binding,
        resourceId: entry.definition.id,
        ...(role === undefined ? {} : { role }),
        targetLocked: true,
      };
    })
    .toSorted(
      (a, b) =>
        a.resourceId.localeCompare(b.resourceId) ||
        a.binding.localeCompare(b.binding)
    );

const deriveSchedules = (graph: Topo): CloudflareLockFacts['schedules'] =>
  deriveScheduleTriggers(graph).map((trigger) => ({
    ...trigger,
    realization: CLOUDFLARE_CRON_REALIZATION,
  }));

const derive = (
  graph: Topo,
  host: WorkersHostConfig = {},
  options: DeployOverlayOptions = {}
): CloudflareLockFacts => ({
  bindings: deriveBindings(graph),
  host,
  queueConsumers: deriveQueueTriggers(graph),
  requiredSecrets: deriveSecretNames(
    collectDeployResources(graph),
    options.secrets
  ),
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
  namespace: deriveDeployProviderNamespace('cloudflare'),
  schema: cloudflareFactsSchema,
} satisfies Overlay;

/**
 * Derive deployment facts from the same host value passed to createWorkersHandler.
 *
 * Name a resource's secrets in `options` when its config schema cannot be read.
 * @example
 * ```ts
 * const host = { assets: { binding: 'ASSETS' }, mcp: { path: '/mcp' } };
 * export const trailsOverlays = [createCloudflareOverlay(host)];
 * ```
 */
export const createCloudflareOverlay = (
  host: WorkersHostConfig,
  options: DeployOverlayOptions = {}
): typeof cloudflareOverlay => {
  const parsed = parseWorkersHostConfig(host);
  return {
    ...cloudflareOverlay,
    derive: (graph: Topo) => derive(graph, parsed, options),
  };
};
