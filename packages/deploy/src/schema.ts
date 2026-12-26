import { z } from 'zod';

/**
 * Infrastructure roles a deploy provider can bind.
 *
 * @example
 * ```ts
 * import { deployRoles } from '@ontrails/deploy';
 *
 * const bindable = deployRoles.includes('kv'); // true
 * ```
 */
export const deployRoles = ['blob', 'kv', 'queue', 'store'] as const;

/** One infrastructure role a deploy provider can bind. */
export type DeployRole = (typeof deployRoles)[number];

/** How the deployed app runs: per request, or as a long-running process. */
export const deployHostShapes = ['fetch', 'process'] as const;

const id = z.string().min(1);

const triggerFields = { sourceId: id, trailId: id };

/**
 * Schema for the facts at `overlays.deploy` in `trails.lock`.
 *
 * Every list is keyed by resource or trail ID, and no secret value is ever
 * recorded.
 *
 * @example
 * ```ts
 * import { deployFactsSchema } from '@ontrails/deploy';
 *
 * const facts = deployFactsSchema.parse(lock.topoGraph.overlays?.['deploy']);
 * ```
 */
export const deployFactsSchema = z.strictObject({
  endpoints: z.strictObject({
    /** Where the MCP surface answers, so a provider can route it first. */
    mcp: z.strictObject({ path: z.string().startsWith('/') }).optional(),
  }),
  host: z.strictObject({
    /** Whether the app also serves static assets. */
    assets: z.boolean(),
    shape: z.enum(deployHostShapes),
  }),
  resources: z.array(
    z.strictObject({
      resourceId: id,
      role: z.enum(deployRoles),
      /** Present when only the named provider can realize this resource. */
      targetLocked: z.strictObject({ provider: id }).optional(),
    })
  ),
  /** Names of the environment variables that must hold a secret. */
  secrets: z.array(z.strictObject({ name: id, resourceId: id })),
  triggers: z.strictObject({
    queues: z.array(z.strictObject({ ...triggerFields, queue: id })),
    schedules: z.array(
      z.strictObject({
        ...triggerFields,
        cron: id,
        timezone: z.string().optional(),
      })
    ),
    webhooks: z.array(
      z.strictObject({
        ...triggerFields,
        method: id,
        path: z.string().startsWith('/'),
      })
    ),
  }),
});

/** The provider-neutral deploy facts recorded at `overlays.deploy`. */
export type DeployFacts = z.infer<typeof deployFactsSchema>;
