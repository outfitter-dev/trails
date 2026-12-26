import { afterAll, beforeAll, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';

import { dispatchMiniflareFetch } from '../../__tests__/miniflare-fetch.js';

let runtime: Miniflare;

beforeAll(async () => {
  const build = await Bun.build({
    entrypoints: [
      fileURLToPath(
        new URL('../../__tests__/fixtures/secrets-worker.ts', import.meta.url)
      ),
    ],
    format: 'esm',
    target: 'browser',
  });
  const contents = await build.outputs[0]?.text();
  if (contents === undefined) {
    throw new Error('Worker bundle produced no output');
  }
  runtime = new Miniflare({
    workers: [
      {
        config: {
          compatibilityDate: '2026-12-04',
          env: {
            SIGNING_KEY: {
              secretName: 'shared-signing-key',
              storeId: 'store-1',
              type: 'secrets-store-secret',
            },
          },
          manifest: {
            mainModule: 'worker.mjs',
            modules: { 'worker.mjs': { contents, type: 'esm' } },
          },
          name: 'secrets-worker',
        },
      },
    ],
  });
  await runtime.ready;
}, 120_000);

afterAll(async () => {
  await runtime.dispose();
});

const sign = () =>
  dispatchMiniflareFetch(
    runtime,
    'http://localhost/message/sign?message=hello'
  );

const digestWith = (key: string): string =>
  createHash('sha256').update(`${key}:hello`).digest('hex');

test('a Worker trail reads the store on every call, so a rotated secret applies', async () => {
  const missing = await sign();
  expect(missing.status).toBe(500);

  const openAdmin = await runtime.getSecretsStoreSecretAPI('SIGNING_KEY');
  const admin = openAdmin();
  const id = await admin.create('first');
  const first = await sign();
  expect(await first.json()).toEqual({ data: { digest: digestWith('first') } });

  await admin.update('second', id);
  const second = await sign();
  expect(await second.json()).toEqual({
    data: { digest: digestWith('second') },
  });
}, 60_000);
