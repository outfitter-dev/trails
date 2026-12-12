import { describe, expect, test } from 'bun:test';

import { runTypedClientDemo } from '../src/client.js';
import { jwtSecret } from '../src/permits.js';
import { createMockOutboundClient } from '../src/resources/outbound-http.js';
import { relayStoreResource } from '../src/resources/relay-store.js';
import { createServerApp } from '../src/server.js';
import { mintToken } from '../src/tokens.js';

const startJunction = () => {
  const outbound = createMockOutboundClient();
  const store = relayStoreResource.mock?.();
  if (store === undefined || store instanceof Promise) {
    throw new Error('relay store must expose a synchronous mock factory');
  }
  const app = createServerApp({
    resources: { 'junction.http': outbound, 'junction.store': store },
  });
  const server = Bun.serve({
    fetch: app.fetch,
    hostname: '127.0.0.1',
    port: 0,
  });
  return { baseUrl: new URL('/api', server.url).href, outbound, server };
};

describe('generated typed client', () => {
  test('registers an endpoint, reads one event page, and replays the seeded event', async () => {
    const junction = startJunction();
    try {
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
      expect(result.value.events.total).toBe(2);
      expect(result.value.events.hasMore).toBe(true);
      expect(result.value.replay).toEqual({
        eventId: 'evt_seed_push',
        replayed: true,
      });
      expect(junction.outbound.calls).toHaveLength(1);
    } finally {
      junction.server.stop(true);
    }
  });

  test('returns the typed permission error for insufficient claims', async () => {
    const junction = startJunction();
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
      expect(junction.outbound.calls).toHaveLength(0);
    } finally {
      junction.server.stop(true);
    }
  });

  test('returns the typed auth error for a denied credential', async () => {
    const junction = startJunction();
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
      expect(junction.outbound.calls).toHaveLength(0);
    } finally {
      junction.server.stop(true);
    }
  });
});
