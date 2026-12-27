/**
 * The same trails in the real Workers runtime, on a real D1 database.
 * Miniflare runs both locally, so this needs no Cloudflare account.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';

import { renderD1SchemaSql } from '@ontrails/cloudflare/d1';
import { Miniflare } from 'miniflare';

import { DB_BINDING } from '../src/host.js';
import { db } from '../src/resources/db.js';
import { packlistStore } from '../src/store.js';

const TOKEN = 'local-test-token';
const migration = await Bun.file(
  join(import.meta.dir, '../migrations/0001_store.sql')
).text();

const buildWorker = async (): Promise<string> => {
  const build = await Bun.build({
    conditions: ['workerd'],
    entrypoints: [Bun.resolveSync('../src/worker.ts', import.meta.dir)],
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
  secrets: Record<string, { type: 'text'; value: string }>
): Promise<Miniflare> => {
  const runtime = new Miniflare({
    workers: [
      {
        config: {
          compatibilityDate: '2026-12-04',
          env: { [DB_BINDING]: { id: DB_BINDING, type: 'd1' }, ...secrets },
          manifest: {
            mainModule: 'worker.mjs',
            modules: { 'worker.mjs': { contents, type: 'esm' } },
          },
          name: 'packlist',
        },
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
  init: { body?: object; method?: string; token?: string } = {},
  runtime = worker
) => {
  const response = await fetch(new URL(path, await runtime.ready), {
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    headers: {
      'content-type': 'application/json',
      ...(init.token === undefined
        ? {}
        : { authorization: `Bearer ${init.token}` }),
    },
    method: init.method ?? 'GET',
  });
  const text = await response.text();
  return {
    body: text === '' ? null : JSON.parse(text),
    status: response.status,
  };
};

const post = (path: string, body: object) =>
  call(path, { body, method: 'POST', token: TOKEN });

beforeAll(async () => {
  bundle = await buildWorker();
  worker = await startWorker(bundle, {
    PACKLIST_TOKEN: { type: 'text', value: TOKEN },
  });
  expect(await post('/seed/demo', {})).toMatchObject({ status: 200 });
}, 60_000);

afterAll(async () => {
  await worker.dispose();
});

test('the committed migration matches the store', () => {
  expect(migration).toBe(
    renderD1SchemaSql(packlistStore, { tablePrefix: db.id })
  );
});

test('the bundle holds the D1 store and no SQLite', () => {
  expect(bundle).not.toContain('bun:sqlite');
});

describe('packlist on Workers and D1', () => {
  test('answers the trip checklist without a token', async () => {
    expect(await call('/trip/checklist?id=trip-lostcoast')).toMatchObject({
      body: { data: { packName: 'Weekend Loop', totalWeightGrams: 2020 } },
      status: 200,
    });
  });

  test('a write is there for the next read', async () => {
    const updated = await post('/pack/add-gear', {
      gearId: 'gear-bearcan',
      packId: 'pack-weekend',
      quantity: 1,
    });
    expect(updated).toMatchObject({ body: { data: { version: 2 } } });
    expect(await call('/pack/weight?packId=pack-weekend')).toMatchObject({
      body: { data: { totalWeightGrams: 2960 } },
      status: 200,
    });
  });

  test('refuses a duplicate name with the same conflict as the CLI', async () => {
    const pot = { category: 'cook', name: 'Pot', weightGrams: 120 };
    expect(await post('/gear/create', pot)).toMatchObject({ status: 200 });
    expect(await post('/gear/create', pot)).toMatchObject({
      body: { error: { code: 'AlreadyExistsError' } },
      status: 409,
    });
  });

  test('refuses a write without the right token', async () => {
    const init = { body: { id: 'gear-puffy' }, method: 'DELETE' };
    expect(await call('/gear/delete', init)).toMatchObject({ status: 403 });
    expect(
      await call('/gear/delete', { ...init, token: 'wrong' })
    ).toMatchObject({ status: 401 });
    expect(await call('/gear/read?id=gear-puffy')).toMatchObject({
      status: 200,
    });
  });

  test('stays read-only until the token secret is set', async () => {
    const runtime = await startWorker(bundle, {});
    try {
      const init = { body: {}, method: 'POST', token: TOKEN };
      expect(await call('/seed/demo', init, runtime)).toMatchObject({
        status: 403,
      });
      expect(await call('/gear/list', {}, runtime)).toMatchObject({
        body: { data: [] },
        status: 200,
      });
    } finally {
      await runtime.dispose();
    }
  });
});
