/**
 * The same trails in the real Workers runtime, on a real D1 database.
 * Miniflare runs both locally, so this needs no Cloudflare account.
 *
 * Miniflare has no clock for Cron Triggers. Each `sweep()` below delivers the
 * event that Cloudflare would send every minute, to the handler it would call.
 */

import { afterAll, beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';

import { renderD1SchemaSql } from '@ontrails/cloudflare/d1';
import { Miniflare, Response as WorkerResponse } from 'miniflare';
import type { Request as WorkerRequest } from 'miniflare';

import { DB_BINDING } from '../src/host.js';
import { db } from '../src/resources/db.js';
import { lookoutStoreDefinition } from '../src/store.js';
import { probeSweepSchedule } from '../src/trails/sweep.js';

const TOKEN = 'local-test-token';
const SERVICE_URL = 'https://service.example/health';
const WEBHOOK_URL = 'https://hooks.example/lookout';
const CHECK = { intervalSeconds: 60, name: 'service', url: SERVICE_URL };

const migration = await Bun.file(
  join(import.meta.dir, '../migrations/0001_store.sql')
).text();

/** What the watched service answers, and what the webhook was sent. */
let serviceStatus = 200;
const notified: unknown[] = [];

const internet = async (request: WorkerRequest): Promise<WorkerResponse> => {
  if (request.url === WEBHOOK_URL) {
    notified.push(await request.json());
    return new WorkerResponse(null, { status: 204 });
  }
  return new WorkerResponse('hello', {
    status: request.url === SERVICE_URL ? serviceStatus : 404,
  });
};

const buildWorker = async (): Promise<string> => {
  const build = await Bun.build({
    conditions: ['workerd'],
    entrypoints: [Bun.resolveSync('../src/worker.ts', import.meta.dir)],
    external: ['node:*'],
    format: 'esm',
    target: 'browser',
  });
  const [bundle] = build.outputs;
  if (bundle === undefined) {
    throw new Error('The Worker bundle is empty.');
  }
  return await bundle.text();
};

const startWorker = async (
  contents: string,
  variables: Record<string, string>
): Promise<Miniflare> => {
  const runtime = new Miniflare({
    workers: [
      {
        config: {
          compatibilityDate: '2026-12-04',
          compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
          env: {
            [DB_BINDING]: { id: DB_BINDING, type: 'd1' },
            ...Object.fromEntries(
              Object.entries(variables).map(([name, value]) => [
                name,
                { type: 'text' as const, value },
              ])
            ),
          },
          manifest: {
            mainModule: 'worker.mjs',
            modules: { 'worker.mjs': { contents, type: 'esm' } },
          },
          name: 'lookout',
        },
        dev: { outboundService: { handler: internet, type: 'fetcher' } },
      },
    ],
  });
  await runtime.ready;
  const database = await runtime.getD1Database(DB_BINDING);
  for (const statement of migration.trim().split('\n')) {
    await database.exec(statement);
  }
  return runtime;
};

let bundle: string;
let worker: Miniflare;

const call = async (
  path: string,
  init: { body?: object; token?: string } = {},
  runtime = worker
) => {
  const response = await fetch(new URL(path, await runtime.ready), {
    ...(init.body === undefined
      ? {}
      : { body: JSON.stringify(init.body), method: 'POST' }),
    headers: {
      'content-type': 'application/json',
      ...(init.token === undefined
        ? {}
        : { authorization: `Bearer ${init.token}` }),
    },
  });
  return { body: await response.json(), status: response.status };
};

const post = (path: string, body: object) => call(path, { body, token: TOKEN });

const sweep = async (): Promise<void> => {
  const target = await worker.getWorker('lookout');
  const outcome = await target.scheduled({
    cron: probeSweepSchedule.cron ?? '',
  });
  expect(outcome.outcome).toBe('ok');
};

beforeAll(async () => {
  bundle = await buildWorker();
  worker = await startWorker(bundle, {
    LOOKOUT_ADMIN_TOKEN: TOKEN,
    // Every check is due on every sweep, so the test needs no waiting.
    LOOKOUT_INTERVAL_SCALE: '1000000000',
    LOOKOUT_WEBHOOK_URL: WEBHOOK_URL,
  });
}, 60_000);

afterAll(async () => {
  await worker.dispose();
});

test('the committed migration matches the store', () => {
  expect(migration).toBe(
    renderD1SchemaSql(lookoutStoreDefinition, { tablePrefix: db.id })
  );
});

test('the bundle holds the D1 store and no SQLite', () => {
  expect(bundle).not.toContain('from "bun:sqlite"');
  expect(bundle).not.toContain('drizzle-orm');
});

test('an outage is one incident, opened and resolved by the cron sweeps', async () => {
  const created = await post('/check/create', CHECK);
  expect(created).toMatchObject({ body: { data: { state: 'unknown' } } });

  await sweep();
  expect(await call('/status/summary')).toMatchObject({
    body: {
      data: {
        checks: [{ name: 'service', state: 'up', uptime7d: 100 }],
        openIncidents: 0,
      },
    },
    status: 200,
  });

  // 503 is retried twice before the check counts as down.
  serviceStatus = 503;
  await sweep();
  await sweep();
  expect(await call('/status/summary')).toMatchObject({
    body: { data: { checks: [{ state: 'down' }], openIncidents: 1 } },
  });
  expect(await call('/incident/list')).toMatchObject({
    body: { data: { incidents: [{ status: 'open' }], total: 1 } },
  });

  serviceStatus = 200;
  await sweep();
  expect(await call('/status/summary')).toMatchObject({
    body: { data: { checks: [{ state: 'up' }], openIncidents: 0 } },
  });
  expect(notified).toMatchObject([{ kind: 'opened' }, { kind: 'resolved' }]);
}, 30_000);

test('a paused check is not probed', async () => {
  const { body } = await call('/status/summary');
  const [{ checkId }] = body.data.checks;
  const history = `/probe/history?checkId=${checkId}`;
  const before = await call(history);

  expect(await post('/check/pause', { id: checkId })).toMatchObject({
    body: { data: { enabled: false } },
  });
  await sweep();
  expect(await call(history)).toEqual(before);
});

test('prune keeps the newest probes of each check', async () => {
  const response = await fetch(new URL('/probe/prune', await worker.ready), {
    body: JSON.stringify({ keepPerCheck: 1 }),
    headers: {
      authorization: `Bearer ${TOKEN}`,
      'content-type': 'application/json',
    },
    method: 'DELETE',
  });
  expect(await response.json()).toMatchObject({ data: { removed: 3 } });
});

test('admin routes need the right token, and the sweep has no route', async () => {
  expect(await call('/check/create', { body: CHECK })).toMatchObject({
    status: 403,
  });
  expect(
    await call('/check/create', { body: CHECK, token: 'wrong' })
  ).toMatchObject({ status: 403 });
  expect(await post('/probe/sweep', {})).toMatchObject({ status: 404 });
  expect(await call('/tracing/query')).toMatchObject({ status: 404 });
});

test('admin routes stay closed until the token secret is set', async () => {
  const runtime = await startWorker(bundle, {});
  try {
    const init = { body: CHECK, token: TOKEN };
    expect(await call('/check/create', init, runtime)).toMatchObject({
      status: 403,
    });
    expect(await call('/status/summary', {}, runtime)).toMatchObject({
      body: { data: { checks: [] } },
      status: 200,
    });
  } finally {
    await runtime.dispose();
  }
});
