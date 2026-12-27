import { z } from 'zod';

/**
 * Schedule constraint recorded in the lock: Cloudflare runs crons in UTC only.
 */
export const CLOUDFLARE_CRON_REALIZATION = 'utc-only';

export const scheduleFactSchema = z
  .object({
    /** Normalized cron expression (trimmed, single-spaced fields). */
    cron: z.string(),
    /** Provider realization constraint; always `utc-only` on Cloudflare. */
    realization: z.literal(CLOUDFLARE_CRON_REALIZATION),
    sourceId: z.string(),
    /** The timezone the schedule declared, when it declared one. */
    timezone: z.string().optional(),
    trailId: z.string(),
  })
  .strict();

const emailAddressesSchema = z.array(z.string().min(1)).min(1).readonly();

export const emailFactSchema = z.strictObject({
  allowedDestinationAddresses: emailAddressesSchema.optional(),
  allowedSenderAddresses: emailAddressesSchema.optional(),
});

export const rateLimitFactSchema = z.strictObject({
  limit: z.int().positive(),
  /** In seconds. */
  period: z.union([z.literal(10), z.literal(60)]),
});

export const cloudflareFactsSchema = z
  .object({
    bindings: z.array(
      z
        .object({
          binding: z.string().min(1),
          /** The addresses an email binding may send to and from. */
          email: emailFactSchema.optional(),
          /** The limit a Rate Limiting binding applies to each key. */
          rateLimit: rateLimitFactSchema.optional(),
          resourceId: z.string().min(1),
          role: z.enum(['blob', 'kv', 'queue', 'store']).optional(),
          /** The Secrets Store secret this binding reads. Never its value. */
          secretName: z.string().min(1).optional(),
          targetLocked: z.boolean(),
        })
        .strict()
    ),
    host: z.strictObject({
      analytics: z.strictObject({ binding: z.string() }).optional(),
      assets: z.strictObject({ binding: z.string() }).optional(),
      mcp: z.strictObject({ path: z.string() }).optional(),
    }),
    queueConsumers: z.array(
      z.strictObject({
        queue: z.string().min(1),
        sourceId: z.string(),
        trailId: z.string(),
      })
    ),
    requiredSecrets: z.array(
      z.strictObject({ name: z.string().min(1), resourceId: z.string() })
    ),
    schedules: z.array(scheduleFactSchema),
  })
  .strict();

/**
 * The facts embedded at `overlays['deploy.cloudflare']` in `trails.lock`: one entry
 * per env-bound resource, pairing the resource ID with its wrangler binding
 * name, and one entry per `schedule()` source with its normalized cron and
 * the UTC-only realization.
 */
export type CloudflareLockFacts = z.infer<typeof cloudflareFactsSchema>;

/** One `schedule()` source as the lock records it. */
export type CloudflareScheduleFact = z.infer<typeof scheduleFactSchema>;
