import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { connectDrizzle } from '@ontrails/drizzle';

import { runTypedClientDemo } from '../src/client.js';
import { jwtSecret } from '../src/permits.js';
import { createMockOutboundClient } from '../src/resources/outbound-http.js';
import { createServerApp } from '../src/server.js';
import { relayStoreDefinition } from '../src/store.js';
import { mintToken } from '../src/tokens.js';

const startJunction = async () => {
  const root = await mkdtemp(join(tmpdir(), 'junction-client-'));
  const resource = connectDrizzle(relayStoreDefinition, {
    id: 'junction.store',
    url: join(root, 'junction.sqlite'),
  });
  const created = await resource.create({
    config: undefined,
    cwd: root,
    env: {},
    workspaceRoot: root,
  });
  if (created.isErr()) {
    await rm(root, { force: true, recursive: true });
    throw created.error;
  }
  const store = created.value;
  const outbound = createMockOutboundClient();
  const app = createServerApp({
    resources: { 'junction.http': outbound, 'junction.store': store },
  });
  const server = Bun.serve({
    fetch: app.fetch,
    hostname: '127.0.0.1',
    port: 0,
  });
  return {
    baseUrl: new URL('/api', server.url).href,
    close: async () => {
      server.stop(true);
      await resource.dispose?.(store);
      await rm(root, { force: true, recursive: true });
    },
    outbound,
    store,
  };
};

describe('generated typed client', () => {
  test('registers an endpoint, receives a signed webhook, and replays that event', async () => {
    const junction = await startJunction();
    try {
      expect(await junction.store.endpoint.list()).toEqual([]);
      expect(await junction.store.event.list()).toEqual([]);

      const result = await runTypedClientDemo({
        baseUrl: junction.baseUrl,
        token: mintToken({ role: 'admin', secret: jwtSecret() }),
      });

      expect(result.isOk()).toBe(true);
      if (result.isErr()) {
        throw result.error;
      }
      expect(result.value.endpoint).toMatchObject({
        name: 'Typed client demo',
        source: 'github',
      });
      expect(result.value.endpoint).not.toHaveProperty('secret');
      expect(result.value.events.items).toHaveLength(1);
      expect(result.value.events.total).toBe(1);
      expect(result.value.events.hasMore).toBe(false);
      expect(result.value.events.items[0]?.id).toBe(
        result.value.replay.eventId
      );
      expect(result.value.replay.replayed).toBe(true);
      expect(junction.outbound.calls).toHaveLength(0);
    } finally {
      await junction.close();
    }
  });

  test('returns the typed permission error for insufficient claims', async () => {
    const junction = await startJunction();
    try {
      const result = await runTypedClientDemo({
        baseUrl: junction.baseUrl,
        token: mintToken({ role: 'viewer', secret: jwtSecret() }),
      });

      expect(result.isErr()).toBe(true);
      if (result.isOk()) {
        throw new Error('viewer unexpectedly completed the typed client demo');
      }
      expect(result.error.category).toBe('permission');
      expect(result.error.name).toBe('PermitError');
      expect(await junction.store.endpoint.list()).toEqual([]);
      expect(await junction.store.event.list()).toEqual([]);
      expect(junction.outbound.calls).toHaveLength(0);
    } finally {
      await junction.close();
    }
  });

  test('returns the typed auth error for a denied credential', async () => {
    const junction = await startJunction();
    try {
      const result = await runTypedClientDemo({
        baseUrl: junction.baseUrl,
        token: 'not-a-jwt',
      });

      expect(result.isErr()).toBe(true);
      if (result.isOk()) {
        throw new Error('invalid credential unexpectedly completed the demo');
      }
      expect(result.error.category).toBe('auth');
      expect(result.error.name).toBe('AuthError');
      expect(await junction.store.endpoint.list()).toEqual([]);
      expect(await junction.store.event.list()).toEqual([]);
      expect(junction.outbound.calls).toHaveLength(0);
    } finally {
      await junction.close();
    }
  });
});
