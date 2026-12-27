import { afterAll, beforeAll, expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';

import { dispatchMiniflareFetch } from '../../__tests__/miniflare-fetch.js';

let runtime: Miniflare;

beforeAll(async () => {
  const build = await Bun.build({
    entrypoints: [
      fileURLToPath(
        new URL('../../__tests__/fixtures/email-worker.ts', import.meta.url)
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
            EMAIL: {
              allowedSenderAddresses: ['trips@example.com'],
              type: 'send-email',
            },
          },
          manifest: {
            mainModule: 'worker.mjs',
            modules: { 'worker.mjs': { contents, type: 'esm' } },
          },
          name: 'email-worker',
        },
      },
    ],
  });
  await runtime.ready;
}, 120_000);

afterAll(async () => {
  await runtime.dispose();
});

const confirm = async (from: string, to: string[]) => {
  const response = await dispatchMiniflareFetch(
    runtime,
    'http://localhost/trip/confirm',
    {
      body: JSON.stringify({ from, to }),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    }
  );
  return { body: await response.text(), status: response.status };
};

test('a Worker sends through a native email binding', async () => {
  const sent = await confirm('trips@example.com', ['ada@example.com']);

  expect(sent.status).toBe(200);
  expect(JSON.parse(sent.body)).toEqual({
    data: { messageId: expect.stringContaining('@example.com') },
  });
}, 60_000);

test('a message the binding refuses comes back as an error', async () => {
  const wrongSender = await confirm('other@example.com', ['ada@example.com']);
  const nobody = await confirm('trips@example.com', []);

  expect(wrongSender.status).toBe(500);
  expect(nobody.status).toBe(400);
}, 60_000);
