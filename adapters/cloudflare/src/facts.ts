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
import { ValidationError } from '@ontrails/core';
import type { AnyResource, Topo } from '@ontrails/core';
import {
  collectDeployResources,
  deriveDeployProviderNamespace,
  deriveQueueTriggers,
  deriveResourceRole,
  deriveScheduleTriggers,
  deriveSecretNames,
} from '@ontrails/deploy';
import type {
  DeployOverlayOptions,
  DeployProviderOverlay,
  DeployRole,
} from '@ontrails/deploy';
import {
  CLOUDFLARE_CRON_REALIZATION,
  cloudflareFactsSchema,
  emailFactSchema,
  rateLimitFactSchema,
} from './deploy-schema.js';
import type { CloudflareLockFacts } from './deploy-schema.js';

import { cloudflareDeployProvider } from './deploy-provider/index.js';
import { getEnvBinding } from './env.js';
import { parseWorkersHostConfig } from './workers/host.js';
import type { WorkersHostConfig } from './workers/host.js';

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

const deriveSecretsStoreName = (
  definition: AnyResource
): string | undefined => {
  const secretName = definition.meta?.['cloudflare.secret'];
  return definition.meta?.['cloudflare.service'] === 'secrets-store' &&
    typeof secretName === 'string'
    ? secretName
    : undefined;
};

const deriveRateLimit = (
  definition: AnyResource
): CloudflareLockFacts['bindings'][number]['rateLimit'] => {
  if (definition.meta?.['cloudflare.service'] !== 'rate-limit') {
    return undefined;
  }
  const parsed = rateLimitFactSchema.safeParse(
    definition.meta['cloudflare.rateLimit']
  );
  if (!parsed.success) {
    throw new ValidationError(
      `Rate limit "${definition.id}" needs a "limit" that is a positive whole number and a "period" of 10 or 60 seconds.`,
      { cause: parsed.error, context: { resourceId: definition.id } }
    );
  }
  return parsed.data;
};

const deriveEmail = (
  definition: AnyResource
): CloudflareLockFacts['bindings'][number]['email'] => {
  if (definition.meta?.['cloudflare.service'] !== 'email') {
    return undefined;
  }
  const parsed = emailFactSchema.safeParse(definition.meta['cloudflare.email']);
  if (!parsed.success) {
    throw new ValidationError(
      `Email resource "${definition.id}" has an empty list of allowed addresses. Name at least one, or leave the option out.`,
      { cause: parsed.error, context: { resourceId: definition.id } }
    );
  }
  return parsed.data;
};

/** What the app states because the topo cannot. */
export interface CloudflareOverlayOptions extends DeployOverlayOptions {
  /**
   * The Worker binding behind each portable resource, by resource ID, as read
   * in `createWorkersHandler`'s `resources(env)`. Native Cloudflare resources
   * already name theirs.
   */
  readonly bindings?: Readonly<Record<string, string>> | undefined;
}

const assertAuthoredBindings = (
  definitions: readonly AnyResource[],
  authored: Readonly<Record<string, string>>
): void => {
  const known = new Map(definitions.map((item) => [item.id, item]));
  for (const [resourceId, binding] of Object.entries(authored)) {
    const definition = known.get(resourceId);
    if (definition === undefined) {
      throw new ValidationError(
        `Cloudflare bindings name a resource the app does not have: "${resourceId}"`
      );
    }
    if (getEnvBinding(definition) !== undefined) {
      throw new ValidationError(
        `Resource "${resourceId}" already names its Cloudflare binding. Remove it from the overlay's bindings.`
      );
    }
    if (deriveResourceRole(definition) === undefined) {
      throw new ValidationError(
        `Resource "${resourceId}" has no infrastructure role, so it takes no Cloudflare binding.`
      );
    }
    if (!/^[A-Za-z_$][\w$]*$/.test(binding)) {
      throw new ValidationError(
        `Cloudflare binding for resource "${resourceId}" must be a name such as "FLAGS"`
      );
    }
  }
};

/**
 * Every resource visible on the topo: module-registered resources plus
 * resources declared on trail contracts (including fork version entries),
 * which core executes with but `topo()` does not auto-register.
 */
const deriveBindings = (
  graph: Topo,
  authored: Readonly<Record<string, string>>
): CloudflareLockFacts['bindings'] => {
  const definitions = collectDeployResources(graph);
  assertAuthoredBindings(definitions, authored);
  return definitions
    .flatMap((definition) => {
      const native = getEnvBinding(definition)?.binding;
      const binding =
        native ??
        (Object.hasOwn(authored, definition.id)
          ? authored[definition.id]
          : undefined);
      const role = deriveBindingRole(definition);
      const secretName = deriveSecretsStoreName(definition);
      const email = deriveEmail(definition);
      const rateLimit = deriveRateLimit(definition);
      return binding === undefined
        ? []
        : [
            {
              binding,
              ...(email === undefined ? {} : { email }),
              ...(rateLimit === undefined ? {} : { rateLimit }),
              resourceId: definition.id,
              ...(role === undefined ? {} : { role }),
              ...(secretName === undefined ? {} : { secretName }),
              targetLocked: native !== undefined,
            },
          ];
    })
    .toSorted(
      (a, b) =>
        a.resourceId.localeCompare(b.resourceId) ||
        a.binding.localeCompare(b.binding)
    );
};

const deriveSchedules = (graph: Topo): CloudflareLockFacts['schedules'] =>
  deriveScheduleTriggers(graph).map((trigger) => ({
    ...trigger,
    realization: CLOUDFLARE_CRON_REALIZATION,
  }));

const derive = (
  graph: Topo,
  host: WorkersHostConfig = {},
  options: CloudflareOverlayOptions = {}
): CloudflareLockFacts => ({
  bindings: deriveBindings(graph, options.bindings ?? {}),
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
  deployProvider: cloudflareDeployProvider,
  derive,
  namespace: deriveDeployProviderNamespace('cloudflare'),
  schema: cloudflareFactsSchema,
} satisfies Overlay & DeployProviderOverlay;

/**
 * Derive deployment facts from the same host value passed to createWorkersHandler.
 *
 * Name a resource's secrets in `options` when its config schema cannot be read,
 * and the binding behind each portable resource, such as one made with `kv()`.
 * @example
 * ```ts
 * const host = { assets: { binding: 'ASSETS' }, mcp: { path: '/mcp' } };
 * export const trailsOverlays = [createCloudflareOverlay(host)];
 * ```
 */
export const createCloudflareOverlay = (
  host: WorkersHostConfig,
  options: CloudflareOverlayOptions = {}
): typeof cloudflareOverlay => {
  const parsed = parseWorkersHostConfig(host);
  return {
    ...cloudflareOverlay,
    derive: (graph: Topo) => derive(graph, parsed, options),
  };
};
