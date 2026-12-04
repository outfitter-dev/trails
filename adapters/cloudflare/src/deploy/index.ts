import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { WorkerConfig } from 'cf/config';
import { z } from 'zod';

import { cloudflareFactsSchema } from '../deploy-schema.ts';
import type { CloudflareLockFacts } from '../deploy-schema.ts';

type WorkerEnv = NonNullable<WorkerConfig['env']>;

/** Facts rendered for insertion into a consumer-owned typed Worker config. */
export interface CloudflareDeployConfig {
  readonly env: WorkerEnv;
  readonly triggers: NonNullable<WorkerConfig['triggers']>;
  readonly exports: NonNullable<WorkerConfig['exports']>;
  readonly assets?: NonNullable<WorkerConfig['assets']>;
}

/** Location and deployment profile selected by the consumer's config. */
export interface FromTrailsLockOptions {
  readonly path?: string | URL | undefined;
  readonly profile?: string | undefined;
}

const resourceName = (profile: string, resourceId: string): string => {
  const suffix = createHash('sha256')
    .update(JSON.stringify([profile, resourceId]))
    .digest('hex')
    .slice(0, 10);
  const prefix = `${profile}-${resourceId}`
    .toLowerCase()
    .replaceAll(/[^a-z\d-]/g, '-')
    .slice(0, 48);
  return `${prefix}-${suffix}`;
};

const bindingFor = (
  fact: CloudflareLockFacts['bindings'][number],
  name: string
): WorkerEnv[string] => {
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

/**
 * Read deployment facts without loading the Trails runtime or rewriting config.
 * @example
 * ```ts
 * import { defineConfig } from 'cf/config';
 * import { fromTrailsLock } from '@ontrails/cloudflare/deploy';
 * export default defineConfig(({ mode }) => ({
 *   worker: {
 *     name: 'my-worker', entrypoint: './src/worker.ts', compatibilityDate: '2026-12-04',
 *     ...fromTrailsLock({ profile: mode }),
 *   },
 * }));
 * ```
 */
export const fromTrailsLock = (
  options: FromTrailsLockOptions = {}
): CloudflareDeployConfig => {
  const lock = z
    .object({
      topoGraph: z.object({
        overlays: z.object({ 'deploy.cloudflare': cloudflareFactsSchema }),
      }),
      version: z.literal(5),
    })
    .parse(JSON.parse(readFileSync(options.path ?? 'trails.lock', 'utf8')));
  const facts = lock.topoGraph.overlays['deploy.cloudflare'];
  const env: WorkerEnv = Object.create(null);
  for (const fact of facts.bindings) {
    if (Object.hasOwn(env, fact.binding)) {
      throw new Error(
        `Duplicate Cloudflare binding "${fact.binding}" in trails.lock.`
      );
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
        resourceName(options.profile ?? 'default', fact.resourceId)
    );
  }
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
  for (const schedule of facts.schedules) {
    if (schedule.timezone !== undefined && schedule.timezone !== 'UTC') {
      throw new Error(
        `Schedule "${schedule.sourceId}" requires timezone "${schedule.timezone}"; Cloudflare cron triggers use UTC.`
      );
    }
  }
  return {
    env,
    exports: {},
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
