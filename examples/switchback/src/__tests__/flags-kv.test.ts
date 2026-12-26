/** The KV-backed store, and the Worker binding that supplies its namespace. */

import { describe, expect, spyOn, test } from 'bun:test';

import { createMemoryKv } from '@ontrails/cloudflare/kv';
import type { CloudflareKv } from '@ontrails/cloudflare/kv';
import { createKvMock } from '@ontrails/kv';

import { fixtureFlags } from '../fixtures.js';
import type { Flag } from '../model.js';
import {
  createKvFlagStore,
  deriveFlagKvEntries,
} from '../resources/flags-kv.js';
import worker from '../worker.js';

const [flag] = fixtureFlags() as [Flag];

describe('createKvFlagStore', () => {
  test('put, get and list agree, and list ignores other keys', async () => {
    const kv = createKvMock();
    const store = createKvFlagStore(kv);
    expect(await store.list()).toEqual([]);
    expect(await store.get(flag.key)).toBeUndefined();

    await kv.put('unrelated', 'not a flag');
    for (const item of fixtureFlags().toReversed()) {
      await store.put(item);
    }
    expect(await store.get(flag.key)).toEqual(flag);
    expect(await store.list()).toEqual(
      fixtureFlags().toSorted((a, b) => a.key.localeCompare(b.key))
    );
  });

  test('list follows every page', async () => {
    const kv = createKvMock();
    for (const { key, value } of deriveFlagKvEntries(fixtureFlags())) {
      await kv.put(key, value);
    }
    const store = createKvFlagStore({
      ...kv,
      list: (options) => kv.list({ ...options, limit: 1 }),
    });
    expect(await store.list()).toHaveLength(fixtureFlags().length);
  });

  test('invalid stored content fails loudly at the schema boundary', async () => {
    const kv = createKvMock();
    await kv.put(`flag:${flag.key}`, '{"key":"checkout-v2"}');
    await expect(createKvFlagStore(kv).get(flag.key)).rejects.toThrow();
  });
});

describe('Worker env binding', () => {
  const namespaceWith = async (item: Flag): Promise<CloudflareKv> => {
    const namespace = createMemoryKv();
    for (const { key, value } of deriveFlagKvEntries([item])) {
      await namespace.put(key, value);
    }
    return namespace;
  };
  const readDescription = async (env: Record<string, unknown>) => {
    const response = await worker.fetch(
      new Request(`https://switchback.example.com/flag/get?key=${flag.key}`),
      env
    );
    return { body: await response.json(), status: response.status };
  };

  test('each request reads the namespace on its own env', async () => {
    const first = { FLAGS: await namespaceWith(flag) };
    const second = {
      FLAGS: await namespaceWith({ ...flag, description: 'Second namespace' }),
    };
    for (const [env, description] of [
      [first, flag.description],
      [second, 'Second namespace'],
      [first, flag.description],
    ] as const) {
      expect(await readDescription(env)).toMatchObject({
        body: { data: { description } },
        status: 200,
      });
    }
  });

  test.each([{}, { FLAGS: 'not a namespace' }])(
    'a missing or wrong binding fails the request: %p',
    async (env) => {
      const log = spyOn(console, 'error').mockImplementation(() => {});
      try {
        const { status } = await readDescription(env);
        expect(status).toBe(500);
        expect(JSON.stringify(log.mock.calls)).toContain('FLAGS');
      } finally {
        log.mockRestore();
      }
    }
  );

  test.each([
    ['switchback.example.com', 200],
    ['other.example.com', 403],
  ])('MCP on %s answers %i', async (host, status) => {
    const response = await worker.fetch(
      new Request(`https://${host}/mcp`, {
        body: JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'tools/list' }),
        headers: {
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
        },
        method: 'POST',
      }),
      { FLAGS: await namespaceWith(flag) }
    );
    expect(response.status).toBe(status);
  });
});
