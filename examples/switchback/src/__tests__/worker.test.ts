/**
 * The Worker under the real Workers runtime, reading flags from a real KV
 * namespace. Miniflare runs both locally, so this needs no Cloudflare account.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

import { Miniflare } from 'miniflare';

import { evaluateFlag } from '../engine.js';
import { fixtureFlags } from '../fixtures.js';
import { evalContextSchema } from '../model.js';
import type { Flag } from '../model.js';
import { deriveFlagKvEntries } from '../resources/flags-kv.js';

let runtime: Miniflare;

const publish = async (flags: readonly Flag[]): Promise<void> => {
  const namespace = await runtime.getKVNamespace('FLAGS');
  for (const { key, value } of deriveFlagKvEntries(flags)) {
    await namespace.put(key, value);
  }
};

const requireFlag = (key: string): Flag => {
  const flag = fixtureFlags().find((item) => item.key === key);
  if (flag === undefined) {
    throw new Error(`No fixture flag "${key}"`);
  }
  return flag;
};

const getJson = async (path: string) => {
  const response = await fetch(new URL(path, await runtime.ready));
  return { body: await response.json(), status: response.status };
};

const callMcp = async (method: string, params: object): Promise<unknown> => {
  const response = await fetch(new URL('/mcp', await runtime.ready), {
    body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params }),
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
    },
    method: 'POST',
  });
  const text = await response.text();
  expect({ status: response.status, text }).toMatchObject({ status: 200 });
  const data = text.split('\n').find((line) => line.startsWith('data: '));
  return JSON.parse(data?.slice('data: '.length) ?? text);
};

const evaluate = async (key: string, context: object): Promise<unknown> =>
  await callMcp('tools/call', {
    arguments: { context, key },
    name: 'switchback_flag_evaluate',
  });

beforeAll(async () => {
  const build = await Bun.build({
    entrypoints: [Bun.resolveSync('../worker.ts', import.meta.dir)],
    format: 'esm',
    target: 'browser',
  });
  const [bundle] = build.outputs;
  if (bundle === undefined) {
    throw new Error('The Worker bundle is empty.');
  }
  runtime = new Miniflare({
    workers: [
      {
        config: {
          compatibilityDate: '2026-12-04',
          env: { FLAGS: { id: 'FLAGS', type: 'kv' } },
          manifest: {
            mainModule: 'worker.mjs',
            modules: {
              'worker.mjs': { contents: await bundle.text(), type: 'esm' },
            },
          },
          name: 'switchback',
        },
      },
    ],
  });
  await runtime.ready;
  await publish(fixtureFlags());
}, 60_000);

afterAll(async () => {
  await runtime.dispose();
});

describe('switchback on Workers and KV', () => {
  test('evaluates with the same value and trace as the engine', async () => {
    for (const [key, context] of [
      ['checkout-v2', { attributes: {}, subjectId: 'user-1' }],
      ['checkout-v2', { attributes: { plan: 'beta' }, subjectId: 'user-9' }],
      ['dark-mode', { attributes: { plan: 'free' }, subjectId: 'user-1' }],
      ['new-onboarding', { attributes: {}, subjectId: 'user-1' }],
    ] as const) {
      expect(await evaluate(key, context)).toMatchObject({
        result: {
          structuredContent: evaluateFlag(
            requireFlag(key),
            evalContextSchema.parse(context)
          ),
        },
      });
    }
  });

  test('a published change applies to the next evaluation', async () => {
    const flag = requireFlag('checkout-v2');
    const context = { attributes: { plan: 'beta' }, subjectId: 'user-9' };
    await publish([{ ...flag, enabled: false }]);
    try {
      expect(await evaluate(flag.key, context)).toMatchObject({
        result: {
          structuredContent: {
            reason: { reason: 'disabled' },
            value: 'control',
          },
        },
      });
    } finally {
      await publish([flag]);
    }
  });

  test('lists and reads flags over HTTP', async () => {
    const listed = await getJson('/flag/list');
    expect(listed.status).toBe(200);
    expect(JSON.stringify(listed.body)).toContain('dark-mode');
    const read = await getJson('/flag/get?key=dark-mode');
    expect(read).toMatchObject({
      body: { data: requireFlag('dark-mode') },
      status: 200,
    });
  });

  test('serves nothing that changes a flag or shows the evaluation log', async () => {
    const tools = await callMcp('tools/list', {});
    expect(
      [...JSON.stringify(tools).matchAll(/"name":"(switchback_\w+)"/g)]
        .map(([, name]) => name)
        .toSorted()
    ).toEqual([
      'switchback_flag_evaluate',
      'switchback_flag_get',
      'switchback_flag_list',
    ]);
    const log = await getJson('/audit/list');
    expect(log.status).toBe(404);
    const created = await fetch(new URL('/flag/create', await runtime.ready), {
      body: '{}',
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    });
    expect(created.status).toBe(404);
  });
});
