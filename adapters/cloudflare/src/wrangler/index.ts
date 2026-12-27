import { renderTrailsLock } from '../deploy/render.js';
import type { FromTrailsLockOptions } from '../deploy/render.js';

/** Where to find the lock, and what Wrangler needs that the lock leaves out. */
export interface WranglerFromTrailsLockOptions extends FromTrailsLockOptions {
  /** The folder of static files. Required when the app serves assets. */
  readonly assetsDirectory?: string | undefined;
}

/** The part of a `wrangler.jsonc` that comes from `trails.lock`. */
export interface WranglerLockConfig {
  readonly analytics_engine_datasets?: { binding: string; dataset: string }[];
  readonly assets?: {
    binding: string;
    directory: string;
    run_worker_first?: string[];
  };
  readonly d1_databases?: { binding: string; database_name: string }[];
  readonly kv_namespaces?: { binding: string }[];
  readonly queues?: {
    consumers?: { queue: string }[];
    producers?: { binding: string; queue: string }[];
  };
  readonly r2_buckets?: { binding: string; bucket_name: string }[];
  readonly ratelimits?: {
    name: string;
    namespace_id: string;
    simple: { limit: number; period: 10 | 60 };
  }[];
  readonly secrets?: { required: string[] };
  readonly secrets_store_secrets?: {
    binding: string;
    secret_name: string;
    store_id: string;
  }[];
  readonly send_email?: {
    allowed_destination_addresses?: string[];
    allowed_sender_addresses?: string[];
    name: string;
  }[];
  readonly triggers?: { crons: string[] };
}

/** An entry for the setting, or none when the app has nothing to put in it. */
const listed = <Key extends string, Item>(
  key: Key,
  items: Item[]
): Partial<Record<Key, Item[]>> => {
  const entry: Partial<Record<Key, Item[]>> = {};
  if (items.length > 0) {
    entry[key] = items;
  }
  return entry;
};

const assetsFor = (
  binding: string,
  directory: string | undefined,
  workerFirst: string[]
): NonNullable<WranglerLockConfig['assets']> => {
  if (!directory) {
    throw new Error(
      `The app serves static files from "${binding}". Pass their folder to wranglerFromTrailsLock as assetsDirectory.`
    );
  }
  return {
    binding,
    directory,
    // Wrangler refuses an empty list.
    ...(workerFirst.length === 0 ? {} : { run_worker_first: workerFirst }),
  };
};

type WranglerEmail = NonNullable<WranglerLockConfig['send_email']>[number];

const emailFor = (
  name: string,
  {
    allowedDestinationAddresses: destinations,
    allowedSenderAddresses: senders,
  }: {
    readonly allowedDestinationAddresses?: string[];
    readonly allowedSenderAddresses?: string[];
  }
): WranglerEmail => ({
  ...(destinations === undefined
    ? {}
    : { allowed_destination_addresses: destinations }),
  ...(senders === undefined ? {} : { allowed_sender_addresses: senders }),
  name,
});

/**
 * Read the deploy facts in `trails.lock` as Wrangler settings, for an app that
 * cannot use `cf` yet.
 *
 * Temporary: Cloudflare is replacing Wrangler with `cf`, and this goes away once
 * `cf` leaves beta or runs under Bun. Use `fromTrailsLock` from
 * `@ontrails/cloudflare/deploy` when you can.
 *
 * Names match the ones `fromTrailsLock` gives, so an app keeps its databases,
 * buckets and queues when it moves to `cf`. IDs are left out: Wrangler finds or
 * creates each resource when it deploys.
 * @example
 * ```ts
 * import { wranglerFromTrailsLock } from '@ontrails/cloudflare/wrangler';
 *
 * const name = 'my-worker';
 * const config = {
 *   name,
 *   main: './src/worker.ts',
 *   compatibility_date: '2026-12-04',
 *   ...wranglerFromTrailsLock({ name }),
 * };
 * await Bun.write('wrangler.jsonc', `${JSON.stringify(config, null, 2)}\n`);
 * ```
 */
export const wranglerFromTrailsLock = ({
  assetsDirectory,
  ...options
}: WranglerFromTrailsLockOptions = {}): WranglerLockConfig => {
  const lock = renderTrailsLock(options);
  const datasets: { binding: string; dataset: string }[] = [];
  const kv: { binding: string }[] = [];
  const d1: { binding: string; database_name: string }[] = [];
  const r2: { binding: string; bucket_name: string }[] = [];
  const producers: { binding: string; queue: string }[] = [];
  const limits: NonNullable<WranglerLockConfig['ratelimits']> = [];
  const storeSecrets: NonNullable<WranglerLockConfig['secrets_store_secrets']> =
    [];
  const emails: WranglerEmail[] = [];
  const secrets: string[] = [];
  let assets: WranglerLockConfig['assets'];

  for (const [binding, entry] of Object.entries(lock.env)) {
    switch (entry.type) {
      case 'analytics-engine-dataset': {
        datasets.push({ binding, dataset: entry.name });
        break;
      }
      case 'assets': {
        assets = assetsFor(
          binding,
          assetsDirectory,
          lock.assets?.runWorkerFirst ?? []
        );
        break;
      }
      case 'd1': {
        d1.push({ binding, database_name: entry.name });
        break;
      }
      case 'kv': {
        kv.push({ binding });
        break;
      }
      case 'queue': {
        producers.push({ binding, queue: entry.name });
        break;
      }
      case 'r2': {
        r2.push({ binding, bucket_name: entry.name });
        break;
      }
      case 'rate-limit': {
        limits.push({
          name: binding,
          namespace_id: entry.namespace,
          simple: { ...entry.simple },
        });
        break;
      }
      case 'secret': {
        secrets.push(binding);
        break;
      }
      case 'secrets-store-secret': {
        storeSecrets.push({
          binding,
          secret_name: entry.secretName,
          store_id: entry.storeId,
        });
        break;
      }
      case 'send-email': {
        emails.push(emailFor(binding, entry));
        break;
      }
      default: {
        // A new kind of binding has to be added above before this compiles.
        const unknown: never = entry;
        throw new Error(`Unknown binding: ${JSON.stringify(unknown)}`);
      }
    }
  }

  const crons = lock.triggers.flatMap((trigger) =>
    trigger.type === 'scheduled' ? [trigger.schedule] : []
  );
  const consumers = lock.triggers.flatMap((trigger) =>
    trigger.type === 'queue' ? [{ queue: trigger.name }] : []
  );
  const queues = {
    ...listed('producers', producers),
    ...listed('consumers', consumers),
  };
  return {
    ...listed('analytics_engine_datasets', datasets),
    ...(assets === undefined ? {} : { assets }),
    ...listed('d1_databases', d1),
    ...listed('kv_namespaces', kv),
    ...(Object.keys(queues).length === 0 ? {} : { queues }),
    ...listed('r2_buckets', r2),
    ...listed('ratelimits', limits),
    ...(secrets.length === 0 ? {} : { secrets: { required: secrets } }),
    ...listed('secrets_store_secrets', storeSecrets),
    ...listed('send_email', emails),
    ...(crons.length === 0 ? {} : { triggers: { crons } }),
  };
};
