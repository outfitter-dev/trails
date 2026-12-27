/**
 * Reads the deploy facts from `trails.lock`. Each config writer maps this one
 * result, so they agree on names and refuse the same locks. It needs neither
 * `cf` nor Wrangler, not even for types.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { z } from 'zod';

import { isCloudflareCronUtc, hasCloudflareWildcardWeekday } from '../cron.js';
import { cloudflareFactsSchema } from '../deploy-schema.js';
import type { CloudflareLockFacts } from '../deploy-schema.js';

/** One Worker binding, in the shape `cf/config` gives it. */
export type RenderedBinding =
  | { readonly type: 'assets' | 'kv' | 'secret' }
  | {
      readonly name: string;
      readonly type: 'analytics-engine-dataset' | 'd1' | 'queue' | 'r2';
    }
  | {
      readonly namespace: string;
      readonly simple: { readonly limit: number; readonly period: 10 | 60 };
      readonly type: 'rate-limit';
    }
  | {
      readonly secretName: string;
      readonly storeId: string;
      readonly type: 'secrets-store-secret';
    }
  | {
      readonly allowedDestinationAddresses?: string[];
      readonly allowedSenderAddresses?: string[];
      readonly type: 'send-email';
    };

type RenderedEnv = Record<string, RenderedBinding>;

/** What `trails.lock` says about a deploy, checked and with resources named. */
export interface RenderedTrailsLock {
  readonly assets?: { runWorkerFirst: string[] };
  readonly env: RenderedEnv;
  readonly triggers: (
    | { name: string; type: 'queue' }
    | { schedule: string; type: 'scheduled' }
  )[];
}

/** Location and deployment profile selected by the consumer's config. */
export interface FromTrailsLockOptions {
  /**
   * The app's name, which goes into the name of each R2 bucket, D1 database and
   * queue. Cloudflare finds these by name, so without it two apps in one account
   * that use the same profile and resource ID share the resource and its data.
   * Give an app its name before its first deploy: a new name is a new, empty
   * resource.
   */
  readonly name?: string | undefined;
  readonly path?: string | URL | undefined;
  readonly profile?: string | undefined;
  /**
   * The ID of the Secrets Store that holds the app's `cloudflareSecretsStoreSecret`
   * resources. It belongs to your account, so `trails.lock` does not record it.
   */
  readonly secretsStoreId?: string | undefined;
}

const uniqueName = (
  parts: readonly string[],
  identity: readonly (string | null)[]
): string => {
  const suffix = createHash('sha256')
    .update(JSON.stringify(identity))
    .digest('hex')
    .slice(0, 10);
  const prefix = parts
    .join('-')
    .toLowerCase()
    .replaceAll(/[^a-z\d-]/g, '-')
    .slice(0, 48);
  return `${prefix}-${suffix}`;
};

const resourceName = (scope: readonly string[], resourceId: string): string => {
  const parts = [...scope, resourceId];
  return uniqueName(parts, parts);
};

/**
 * Dataset names are tables in SQL, which reads an unquoted `-` as minus. A
 * deployment without a profile and one named `default` are separate Workers, so
 * the hash tells them apart.
 */
const datasetName = (
  { name, profile }: FromTrailsLockOptions,
  binding: string
): string => {
  const parts = [name, profile, binding].filter((part) => part !== undefined);
  const identity = [name ?? null, profile ?? null, binding];
  return `trails_${uniqueName(parts, identity).replaceAll('-', '_')}`;
};

const bindingFor = (
  fact: CloudflareLockFacts['bindings'][number],
  name: string
): RenderedBinding => {
  switch (fact.role) {
    case 'blob': {
      return { name, type: 'r2' };
    }
    case 'kv': {
      return { type: 'kv' };
    }
    case 'queue': {
      return { name, type: 'queue' };
    }
    case 'store': {
      return { name, type: 'd1' };
    }
    default: {
      throw new Error(
        `Resource "${fact.resourceId}" has no supported deploy role. Author its Cloudflare binding explicitly.`
      );
    }
  }
};

const secretsStoreBindingFor = (
  resourceId: string,
  secretName: string,
  storeId: string | undefined
): RenderedBinding => {
  if (!storeId) {
    throw new Error(
      `Resource "${resourceId}" reads from Cloudflare Secrets Store. Pass your store's ID to fromTrailsLock as secretsStoreId.`
    );
  }
  return { secretName, storeId, type: 'secrets-store-secret' };
};

/**
 * Cloudflare counts bindings with one namespace together, across the whole
 * account, and wants a positive integer that the app picks. The scope is the
 * Worker name and profile, with `null` for one that is not set, because a
 * deployment without a profile and one named `default` are separate Workers.
 */
const rateLimitNamespace = (
  scope: readonly (string | null)[],
  resourceId: string
): string => {
  const digest = createHash('sha256')
    .update(JSON.stringify([...scope, resourceId]))
    .digest();
  // Fits in a signed 32-bit integer.
  return String((digest.readUInt32BE(0) % 2_147_483_647) + 1);
};

const emailBindingFor = ({
  allowedDestinationAddresses: destinations,
  allowedSenderAddresses: senders,
}: NonNullable<
  CloudflareLockFacts['bindings'][number]['email']
>): RenderedBinding => ({
  ...(destinations === undefined
    ? {}
    : { allowedDestinationAddresses: [...destinations] }),
  ...(senders === undefined ? {} : { allowedSenderAddresses: [...senders] }),
  type: 'send-email',
});

const renderBindings = (
  facts: CloudflareLockFacts,
  { name, profile, secretsStoreId }: FromTrailsLockOptions
): RenderedEnv => {
  const scope = [...(name === undefined ? [] : [name]), profile ?? 'default'];
  const env: RenderedEnv = Object.create(null);
  const renderedBindings = new Map<string, CloudflareLockFacts['bindings']>();
  for (const fact of facts.bindings) {
    const previous = renderedBindings.get(fact.binding);
    if (
      previous !== undefined &&
      fact.role === 'store' &&
      previous.every(
        (item) => item.role === 'store' && item.resourceId !== fact.resourceId
      )
    ) {
      previous.push(fact);
      continue;
    }
    if (previous !== undefined) {
      throw new Error(
        `Duplicate Cloudflare binding "${fact.binding}" in trails.lock.`
      );
    }
    renderedBindings.set(fact.binding, [fact]);
    if (fact.secretName !== undefined) {
      env[fact.binding] = secretsStoreBindingFor(
        fact.resourceId,
        fact.secretName,
        secretsStoreId
      );
      continue;
    }
    if (fact.rateLimit !== undefined) {
      env[fact.binding] = {
        namespace: rateLimitNamespace(
          [name ?? null, profile ?? null],
          fact.resourceId
        ),
        simple: fact.rateLimit,
        type: 'rate-limit',
      };
      continue;
    }
    if (fact.email !== undefined) {
      env[fact.binding] = emailBindingFor(fact.email);
      continue;
    }
    // Queue activations name their physical queue, as the runtime queue host does.
    const queue =
      fact.role === 'queue'
        ? facts.queueConsumers.find(
            (consumer) => consumer.queue === fact.resourceId
          )
        : undefined;
    env[fact.binding] = bindingFor(
      fact,
      queue?.queue ??
        resourceName(
          scope,
          fact.role === 'store' ? fact.binding : fact.resourceId
        )
    );
  }
  return env;
};

/** Read and check the deploy facts, without loading the Trails runtime. */
export const renderTrailsLock = (
  options: FromTrailsLockOptions = {}
): RenderedTrailsLock => {
  const lock = z
    .object({
      topoGraph: z.object({
        overlays: z.object({ 'deploy.cloudflare': cloudflareFactsSchema }),
      }),
      version: z.literal(5),
    })
    .parse(JSON.parse(readFileSync(options.path ?? 'trails.lock', 'utf8')));
  const facts = lock.topoGraph.overlays['deploy.cloudflare'];
  const env = renderBindings(facts, options);
  for (const fact of facts.requiredSecrets) {
    const binding = env[fact.name];
    if (
      Object.hasOwn(env, fact.name) &&
      (!binding || binding.type !== 'secret')
    ) {
      throw new Error(
        `Secret "${fact.name}" collides with a Cloudflare binding.`
      );
    }
    env[fact.name] = { type: 'secret' };
  }
  if (facts.host.assets !== undefined) {
    if (Object.hasOwn(env, facts.host.assets.binding)) {
      throw new Error(
        `Assets binding "${facts.host.assets.binding}" collides with a resource.`
      );
    }
    env[facts.host.assets.binding] = { type: 'assets' };
  }
  if (facts.host.analytics !== undefined) {
    const { binding } = facts.host.analytics;
    if (Object.hasOwn(env, binding)) {
      throw new Error(
        `Analytics binding "${binding}" collides with another binding.`
      );
    }
    env[binding] = {
      name: datasetName(options, binding),
      type: 'analytics-engine-dataset',
    };
  }
  for (const schedule of facts.schedules) {
    if (!isCloudflareCronUtc(schedule.timezone)) {
      throw new Error(
        `Schedule "${schedule.sourceId}" requires timezone "${schedule.timezone}"; Cloudflare cron triggers use UTC.`
      );
    }
    if (!hasCloudflareWildcardWeekday(schedule.cron)) {
      throw new Error(
        `Schedule "${schedule.sourceId}" must use "*" as its day-of-week field on Workers.`
      );
    }
  }
  return {
    env,
    ...(facts.host.assets === undefined
      ? {}
      : {
          assets: {
            runWorkerFirst:
              facts.host.mcp === undefined ? [] : [facts.host.mcp.path],
          },
        }),
    triggers: [
      ...[...new Set(facts.schedules.map(({ cron }) => cron))].map(
        (schedule) => ({ schedule, type: 'scheduled' as const })
      ),
      ...[...new Set(facts.queueConsumers.map(({ queue }) => queue))].map(
        (queue) => ({ name: queue, type: 'queue' as const })
      ),
    ],
  };
};
