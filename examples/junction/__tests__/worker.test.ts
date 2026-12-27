/**
 * The same trails in the real Workers runtime, with a real D1 database and a
 * real queue. Miniflare runs all three locally, so this needs no Cloudflare
 * account.
 */

import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { join } from 'node:path';

import { renderD1SchemaSql } from '@ontrails/cloudflare/d1';
import { Miniflare, Response as WorkerResponse } from 'miniflare';
import type { Request as WorkerRequest } from 'miniflare';

import { DB_BINDING, RELAY_QUEUE_BINDING } from '../src/host.js';
import { relayQueueResource } from '../src/resources/relay-queue.js';
import { relayStoreResource } from '../src/resources/relay-store.js';
import { relayStoreDefinition } from '../src/store.js';
import { mintToken } from '../src/tokens.js';
import { signPayload } from '../src/verify.js';

const SECRET = 'local-test-secret-with-at-least-32-bytes';
const TARGET_URL = 'https://target.example/relay';

const migration = await Bun.file(
  join(import.meta.dir, '../migrations/0001_store.sql')
).text();

interface Relayed {
  readonly body: unknown;
  readonly delivery: string | null;
}

/** What the target received, and what it does with the next requests. */
const relayed: Relayed[] = [];
let answer: () => Promise<number> | number = () => 204;

const internet = async (request: WorkerRequest): Promise<WorkerResponse> => {
  if (request.url !== TARGET_URL) {
    return new WorkerResponse('not found', { status: 404 });
  }
  relayed.push({
    body: await request.json(),
    delivery: request.headers.get('x-junction-delivery'),
  });
  return new WorkerResponse(null, { status: await answer() });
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

const startWorker = (
  contents: string,
  variables: Record<string, string>
): Miniflare =>
  new Miniflare({
    workers: [
      {
        config: {
          compatibilityDate: '2026-12-04',
          compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
          env: {
            [DB_BINDING]: { id: DB_BINDING, type: 'd1' },
            [RELAY_QUEUE_BINDING]: {
              name: relayQueueResource.id,
              type: 'queue',
            },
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
          name: 'junction',
          triggers: [
            {
              maxBatchTimeout: 0,
              name: relayQueueResource.id,
              type: 'queue',
            },
          ],
        },
        dev: { outboundService: { handler: internet, type: 'fetcher' } },
      },
    ],
  });

let bundle: string;
let worker: Miniflare;
let endpoint: { id: string; secret: string };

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

const until = async <T>(read: () => Promise<T | undefined>): Promise<T> => {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const value = await read();
    if (value !== undefined) {
      return value;
    }
    await Bun.sleep(50);
  }
  throw new Error('Timed out waiting for the relay.');
};

const post = (path: string, body: object, role: 'admin' | 'viewer' = 'admin') =>
  call(path, { body, token: mintToken({ role, secret: SECRET }) });

const send = async (payload: object, secret = endpoint.secret) => {
  const rawBody = JSON.stringify(payload);
  const response = await fetch(
    new URL(`/hooks/${endpoint.id}`, await worker.ready),
    {
      body: rawBody,
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': signPayload('github', { rawBody, secret }),
      },
      method: 'POST',
    }
  );
  return { body: await response.json(), status: response.status };
};

const eventOnce = async (id: string, status: string) =>
  await until(async () => {
    const { body } = await call(`/api/event/get?id=${id}`, {
      token: mintToken({ role: 'viewer', secret: SECRET }),
    });
    return body.data.status === status ? body.data : undefined;
  });

beforeAll(async () => {
  bundle = await buildWorker();
  worker = startWorker(bundle, { JUNCTION_JWT_SECRET: SECRET });
  await worker.ready;
  const database = await worker.getD1Database(DB_BINDING);
  for (const statement of migration.trim().split('\n')) {
    await database.exec(statement);
  }
  const created = await post('/api/endpoint/create', {
    name: 'CI hooks',
    source: 'github',
  });
  endpoint = created.body.data;
  const target = await post('/api/target/create', {
    name: 'Target',
    url: TARGET_URL,
  });
  await post('/api/route/create', {
    endpointId: endpoint.id,
    targetId: target.body.data.id,
  });
}, 60_000);

beforeEach(() => {
  relayed.length = 0;
  answer = () => 204;
});

afterAll(async () => {
  await worker.dispose();
});

test('the committed migration matches the store', () => {
  expect(migration).toBe(
    renderD1SchemaSql(relayStoreDefinition, {
      tablePrefix: relayStoreResource.id,
    })
  );
});

test('the bundle holds the D1 store, and no SQLite or default secret', () => {
  expect(bundle).not.toContain('from "bun:sqlite"');
  expect(bundle).not.toContain('drizzle-orm');
  expect(bundle).not.toContain('junction-dev-secret');
});

test('a webhook is answered first and relayed by the queue', async () => {
  const { promise: held, resolve: release } = Promise.withResolvers<number>();
  answer = () => held;

  const received = await send({ zen: 'Design for failure.' });
  expect(received).toMatchObject({
    body: { data: { signatureValid: true } },
    status: 202,
  });
  // The sender has its answer while the target is still holding the delivery.
  await until(async () => relayed[0]);
  const { eventId } = received.body.data;
  expect(await eventOnce(eventId, 'received')).toBeDefined();

  release(204);
  await eventOnce(eventId, 'relayed');
  expect(relayed).toMatchObject([{ body: { zen: 'Design for failure.' } }]);
}, 30_000);

test('a failed delivery is recorded and can be retried', async () => {
  answer = () => 503;
  const { body } = await send({ attempt: 1 });
  await eventOnce(body.data.eventId, 'relayed');
  // One attempt and three retries, all with the same delivery ID.
  expect(relayed).toHaveLength(4);
  expect(new Set(relayed.map(({ delivery }) => delivery)).size).toBe(1);

  answer = () => 204;
  const retried = await post('/api/delivery/retry', {
    id: relayed[0]?.delivery,
  });
  expect(retried).toMatchObject({
    body: { data: { status: 'delivered' } },
    status: 200,
  });
}, 30_000);

test('a replayed event goes through the queue again', async () => {
  const { body } = await send({ replay: true });
  await eventOnce(body.data.eventId, 'relayed');
  await post('/api/event/replay', { id: body.data.eventId });
  await until(async () => relayed[1]);
  expect(relayed[1]).toEqual(relayed[0]);
}, 30_000);

test('a wrong signature is refused, recorded and never queued', async () => {
  const refused = await send({ x: 1 }, 'wrong');
  expect(refused.status).toBe(401);
  const { body } = await call('/api/event/list?status=dead', {
    token: mintToken({ role: 'viewer', secret: SECRET }),
  });
  expect(body.data).toMatchObject({ items: [{ signatureValid: false }] });
  expect(relayed).toHaveLength(0);
});

test('the management API checks the token and its scopes', async () => {
  const input = { name: 'Other', source: 'github' };
  expect(await call('/api/endpoint/create', { body: input })).toMatchObject({
    status: 403,
  });
  expect(await post('/api/endpoint/create', input, 'viewer')).toMatchObject({
    status: 403,
  });
  const forged = mintToken({ role: 'admin', secret: 'junction-dev-secret' });
  expect(
    await call('/api/endpoint/create', { body: input, token: forged })
  ).toMatchObject({ status: 401 });
  expect(await call('/api/openapi.json')).toMatchObject({
    body: { openapi: '3.1.0' },
    status: 200,
  });
});

test('internal trails have no route', async () => {
  for (const path of [
    '/api/relay/enqueue',
    '/api/relay/dispatch',
    '/relay/dispatch',
  ]) {
    expect(await post(path, { endpointId: 'x', eventId: 'y' })).toMatchObject({
      status: 404,
    });
  }
});

test('the Worker does not start without its secret', async () => {
  const open = startWorker(bundle, {});
  await expect(open.ready).rejects.toThrow();
  // Disposing of a Worker that never started reports the same failure.
  await open.dispose().catch(() => {});
}, 30_000);

test('an event whose dispatch failed stays received until it is replayed', async () => {
  const database = await worker.getD1Database(DB_BINDING);
  const table = `"${relayStoreResource.id}.route"`;
  await database.exec(`ALTER TABLE ${table} RENAME TO parked`);
  const { body } = await send({ parked: true });
  await Bun.sleep(500);
  expect(await eventOnce(body.data.eventId, 'received')).toBeDefined();
  expect(relayed).toHaveLength(0);

  await database.exec(`ALTER TABLE parked RENAME TO ${table}`);
  await post('/api/event/replay', { id: body.data.eventId });
  await eventOnce(body.data.eventId, 'relayed');
  expect(relayed).toMatchObject([{ body: { parked: true } }]);
}, 30_000);
