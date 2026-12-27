import { afterAll, beforeAll, expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';

import { dispatchMiniflareFetch } from '../../__tests__/miniflare-fetch.js';

let runtime: Miniflare;

beforeAll(async () => {
  const build = await Bun.build({
    entrypoints: [
      fileURLToPath(
        new URL(
          '../../__tests__/fixtures/rate-limit-worker.ts',
          import.meta.url
        )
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
            SEARCH_LIMIT: {
              namespace: '1001',
              simple: { limit: 2, period: 60 },
              type: 'rate-limit',
            },
          },
          manifest: {
            mainModule: 'worker.mjs',
            modules: { 'worker.mjs': { contents, type: 'esm' } },
          },
          name: 'rate-limit-worker',
        },
      },
    ],
  });
  await runtime.ready;
}, 120_000);

afterAll(async () => {
  await runtime.dispose();
});

test('a Worker answers 429 once the binding reports the limit', async () => {
  const statuses: number[] = [];
  let last = '';
  for (let call = 0; call < 3; call += 1) {
    const response = await dispatchMiniflareFetch(
      runtime,
      'http://localhost/gear/search?term=stove'
    );
    statuses.push(response.status);
    last = await response.text();
  }

  expect(statuses).toEqual([200, 200, 429]);
  expect(last).toContain('Too many calls to');
}, 60_000);
