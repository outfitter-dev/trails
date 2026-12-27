import { ValidationError } from '@ontrails/core';
import type { Overlay, Topo } from '@ontrails/core';
import { z } from 'zod';

import {
  collectDeployResources,
  deriveQueueTriggers,
  deriveResources,
  deriveScheduleTriggers,
  deriveSecretNames,
  deriveWebhookTriggers,
} from './derive.js';
import { deployFactsSchema, deployHostShapes } from './schema.js';
import type { DeclaredSecretNames } from './derive.js';
import type { DeployFacts } from './schema.js';

const deployHostSchema = z.strictObject({
  analytics: z.looseObject({}).optional(),
  assets: z.union([z.boolean(), z.looseObject({})]).optional(),
  mcp: z.looseObject({ path: z.string().startsWith('/') }).optional(),
  shape: z.enum(deployHostShapes).optional(),
});

/**
 * What the topo cannot say about the host: how it runs, whether it serves
 * static assets, and where MCP answers.
 *
 * A provider's own host value fits here, such as the one passed to
 * `createWorkersHandler`, so an app states it once.
 */
export interface DeployHostConfig {
  /** Where one provider records trail runs. Accepted here, but not recorded. */
  readonly analytics?: object | undefined;
  readonly assets?: boolean | object | undefined;
  readonly mcp?: { readonly path: string } | undefined;
  /** Defaults to `fetch`: the app runs per request. */
  readonly shape?: DeployFacts['host']['shape'] | undefined;
}

/** What the app states because the topo cannot. */
export interface DeployOverlayOptions {
  readonly secrets?: DeclaredSecretNames | undefined;
}

const derive = (
  graph: Topo,
  host: z.infer<typeof deployHostSchema> = {},
  options: DeployOverlayOptions = {}
): DeployFacts => {
  const resources = collectDeployResources(graph);
  return {
    endpoints: host.mcp === undefined ? {} : { mcp: { path: host.mcp.path } },
    host: {
      assets: host.assets !== undefined && host.assets !== false,
      shape: host.shape ?? 'fetch',
    },
    resources: deriveResources(resources),
    secrets: deriveSecretNames(resources, options.secrets),
    triggers: {
      queues: deriveQueueTriggers(graph),
      schedules: deriveScheduleTriggers(graph),
      webhooks: deriveWebhookTriggers(graph),
    },
  };
};

/**
 * Overlay that records what an app needs from any deploy provider.
 *
 * Export it in `trailsOverlays` next to the topo, and `trails compile` writes
 * the facts to `overlays.deploy` in `trails.lock`. Use
 * {@link createDeployOverlay} when the app serves MCP or static assets.
 *
 * @example
 * ```ts
 * import { topo } from '@ontrails/core';
 * import { deployOverlay } from '@ontrails/deploy';
 * import { kv } from '@ontrails/kv';
 *
 * export const flags = kv('flags');
 * export const app = topo('my-app', { flags });
 * export const trailsOverlays = [deployOverlay];
 * ```
 */
export const deployOverlay = {
  derive: (graph: Topo) => derive(graph),
  namespace: 'deploy',
  schema: deployFactsSchema,
} satisfies Overlay;

/**
 * Create the deploy overlay for an app with a described host.
 *
 * Name a resource's secrets in `options` when its config schema cannot be read.
 * Throws a `ValidationError` when the host value is not valid.
 *
 * @example
 * ```ts
 * import { createCloudflareOverlay } from '@ontrails/cloudflare';
 * import { createDeployOverlay } from '@ontrails/deploy';
 *
 * const host = { assets: { binding: 'ASSETS' }, mcp: { path: '/mcp' } };
 * export const trailsOverlays = [
 *   createDeployOverlay(host),
 *   createCloudflareOverlay(host),
 * ];
 * ```
 */
export const createDeployOverlay = (
  host: DeployHostConfig,
  options: DeployOverlayOptions = {}
): typeof deployOverlay => {
  const parsed = deployHostSchema.safeParse(host);
  if (!parsed.success) {
    throw new ValidationError('Invalid deploy host configuration', {
      cause: parsed.error,
    });
  }
  return {
    ...deployOverlay,
    derive: (graph: Topo) => derive(graph, parsed.data, options),
  };
};

/**
 * Name the lock namespace a deploy provider owns.
 *
 * Facts any provider needs belong in `deploy`; everything under
 * `deploy.<provider>` belongs to that provider alone.
 *
 * @example
 * ```ts
 * import { deriveDeployProviderNamespace } from '@ontrails/deploy';
 *
 * const namespace = deriveDeployProviderNamespace('cloudflare'); // 'deploy.cloudflare'
 * ```
 */
export const deriveDeployProviderNamespace = <const Provider extends string>(
  provider: Provider
): `deploy.${Provider}` => {
  if (!/^[a-z][a-z0-9-]*$/.test(provider)) {
    throw new ValidationError(
      `Deploy provider "${provider}" must be one kebab-case name, such as "cloudflare"`
    );
  }
  return `deploy.${provider}`;
};
