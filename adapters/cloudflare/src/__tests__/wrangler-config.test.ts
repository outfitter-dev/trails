import { afterAll, beforeAll, expect, test } from 'bun:test';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveTopoGraph } from '@ontrails/topography';

import { fromTrailsLock } from '../deploy/index.js';
import { cloudflareFactsSchema } from '../deploy-schema.js';
import type { CloudflareLockFacts } from '../deploy-schema.js';
import { wranglerFromTrailsLock } from '../wrangler/index.js';
import { app, trailsOverlays } from './fixtures/deploy/app.js';

const adapterRoot = resolve(import.meta.dir, '../..');
let fixture: string;
let lockPath: string;

const writeFacts = async (
  file: string,
  facts: CloudflareLockFacts
): Promise<string> => {
  const path = join(fixture, file);
  await writeFile(
    path,
    JSON.stringify({
      topoGraph: { overlays: { 'deploy.cloudflare': facts } },
      version: 5,
    })
  );
  return path;
};

beforeAll(async () => {
  const tempRoot = join(adapterRoot, '.tmp-tests');
  await mkdir(tempRoot, { recursive: true });
  fixture = await mkdtemp(join(tempRoot, 'wrangler-config-'));
  for (const file of ['worker.ts', 'public']) {
    await cp(
      join(import.meta.dir, 'fixtures/deploy', file),
      join(fixture, file),
      {
        recursive: true,
      }
    );
  }
  const { overlays } = deriveTopoGraph(app, { overlays: trailsOverlays });
  const facts = cloudflareFactsSchema.parse(overlays?.['deploy.cloudflare']);
  // The kinds of binding that the fixture app does not declare.
  lockPath = await writeFacts('trails.lock', {
    ...facts,
    bindings: [
      ...facts.bindings,
      {
        binding: 'SEARCHES',
        rateLimit: { limit: 20, period: 60 },
        resourceId: 'searches',
        targetLocked: true,
      },
      {
        binding: 'EMAIL',
        email: {
          allowedDestinationAddresses: ['ada@example.com'],
          allowedSenderAddresses: ['trips@example.com'],
        },
        resourceId: 'mail',
        targetLocked: true,
      },
      {
        binding: 'SIGNING_KEY',
        resourceId: 'signing',
        secretName: 'shared-signing-key',
        targetLocked: true,
      },
    ],
    host: { ...facts.host, analytics: { binding: 'ANALYTICS' } },
  });
});

afterAll(async () => {
  await rm(fixture, { force: true, recursive: true });
});

const lockOptions = () => ({
  name: 'gear',
  path: lockPath,
  profile: 'staging',
  secretsStoreId: 'store-1',
});

/** The name `fromTrailsLock` gives the resource behind a binding. */
const cfName = (binding: string): string => {
  const entry = fromTrailsLock(lockOptions()).env[binding];
  if (entry === undefined || !('name' in entry) || !entry.name) {
    throw new Error(`Expected ${binding} to name a resource`);
  }
  return String(entry.name);
};

test('writes every fact in the lock, with the names cf uses', () => {
  const limit = fromTrailsLock(lockOptions()).env['SEARCHES'];
  if (limit?.type !== 'rate-limit') {
    throw new Error('Expected a rate limit binding');
  }
  expect(
    wranglerFromTrailsLock({ ...lockOptions(), assetsDirectory: './public' })
  ).toEqual({
    analytics_engine_datasets: [
      { binding: 'ANALYTICS', dataset: cfName('ANALYTICS') },
    ],
    assets: {
      binding: 'ASSETS',
      directory: './public',
      run_worker_first: ['/mcp'],
    },
    d1_databases: [{ binding: 'DB', database_name: cfName('DB') }],
    kv_namespaces: expect.arrayContaining([
      { binding: 'FLAGS' },
      { binding: 'SESSIONS' },
    ]),
    queues: {
      consumers: [{ queue: 'jobs' }],
      producers: [{ binding: 'JOBS', queue: 'jobs' }],
    },
    r2_buckets: [{ binding: 'FILES', bucket_name: cfName('FILES') }],
    ratelimits: [
      {
        name: 'SEARCHES',
        namespace_id: limit.namespace,
        simple: { limit: 20, period: 60 },
      },
    ],
    secrets: { required: ['API_TOKEN'] },
    secrets_store_secrets: [
      {
        binding: 'SIGNING_KEY',
        secret_name: 'shared-signing-key',
        store_id: 'store-1',
      },
    ],
    send_email: [
      {
        allowed_destination_addresses: ['ada@example.com'],
        allowed_sender_addresses: ['trips@example.com'],
        name: 'EMAIL',
      },
    ],
    triggers: { crons: ['*/5 * * * *'] },
  });
});

test('names a dataset so that SQL can read it without quotes', () => {
  expect(cfName('ANALYTICS')).toMatch(
    /^trails_gear_staging_analytics_[a-f\d]{10}$/
  );
});

test('gives each deployment of an app its own dataset', () => {
  const datasets = [undefined, 'default', 'staging'].map((profile) => {
    const { analytics_engine_datasets: found } = wranglerFromTrailsLock({
      ...lockOptions(),
      assetsDirectory: './public',
      profile,
    });
    return found?.[0]?.dataset;
  });
  expect(datasets[0]).toMatch(/^trails_gear_analytics_[a-f\d]{10}$/);
  expect(new Set(datasets).size).toBe(3);
});

test('refuses an analytics binding name that is taken', async () => {
  const path = await writeFacts('taken.lock', {
    bindings: [],
    host: { analytics: { binding: 'TOKEN' } },
    queueConsumers: [],
    requiredSecrets: [{ name: 'TOKEN', resourceId: 'auth' }],
    schedules: [],
  });
  expect(() => wranglerFromTrailsLock({ path })).toThrow('"TOKEN" collides');
});

test('asks for the static files folder the lock does not record', () => {
  expect(() => wranglerFromTrailsLock(lockOptions())).toThrow(
    'Pass their folder to wranglerFromTrailsLock as assetsDirectory'
  );
});

test('leaves out what the app does not use', async () => {
  const path = await writeFacts('empty.lock', {
    bindings: [],
    host: {},
    queueConsumers: [],
    requiredSecrets: [],
    schedules: [],
  });
  expect(wranglerFromTrailsLock({ path })).toEqual({});
});

const dryRunWrangler = async (path: string) => {
  await writeFile(
    join(fixture, 'wrangler.jsonc'),
    JSON.stringify({
      compatibility_date: '2026-12-04',
      main: './worker.ts',
      name: 'gear',
      ...wranglerFromTrailsLock({
        ...lockOptions(),
        assetsDirectory: './public',
        path,
      }),
    })
  );
  const wrangler = Bun.spawn(
    [
      'node',
      fileURLToPath(
        new URL('bin/wrangler.js', import.meta.resolve('wrangler/package.json'))
      ),
      'deploy',
      '--dry-run',
      '--outdir',
      join(fixture, 'out'),
    ],
    {
      cwd: fixture,
      env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' },
      stderr: 'pipe',
      stdout: 'pipe',
    }
  );
  const [exitCode, stdout, stderr] = await Promise.all([
    wrangler.exited,
    new Response(wrangler.stdout).text(),
    new Response(wrangler.stderr).text(),
  ]);
  expect(exitCode, stdout + stderr).toBe(0);
  // Wrangler warns about a field it does not know, and still exits with 0.
  expect(stdout + stderr).not.toContain('Unexpected fields');
  return stdout;
};

test('Wrangler accepts the config', async () => {
  const stdout = await dryRunWrangler(lockPath);
  // It lists every binding but the secret, which it checks when it deploys.
  for (const binding of [
    'ASSETS',
    'DB',
    'FILES',
    'FLAGS',
    'JOBS',
    'SEARCHES',
    'SESSIONS',
    'SIGNING_KEY',
  ]) {
    expect(stdout).toContain(`env.${binding}`);
  }
}, 60_000);

test('Wrangler accepts static files without an MCP endpoint', async () => {
  const path = await writeFacts('assets.lock', {
    bindings: [],
    host: { assets: { binding: 'ASSETS' } },
    queueConsumers: [],
    requiredSecrets: [],
    schedules: [],
  });
  const stdout = await dryRunWrangler(path);
  expect(stdout).toContain('env.ASSETS');
}, 60_000);
