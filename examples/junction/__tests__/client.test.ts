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

const runRemoteCli = async (
  baseUrl: string,
  role: 'admin' | 'viewer',
  ...args: string[]
) => {
  const token = mintToken({ role, secret: jwtSecret() });
  const child = Bun.spawn(
    [
      process.execPath,
      new URL('../bin/remote.ts', import.meta.url).pathname,
      ...args,
    ],
    {
      env: { ...process.env, JUNCTION_TOKEN: token, JUNCTION_URL: baseUrl },
      stderr: 'pipe',
      stdout: 'pipe',
    }
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  expect([stdout, stderr].some((text) => text.includes(token))).toBe(false);
  return { exitCode, stderr, stdout };
};

const prepareReplay = async ({
  baseUrl,
  store,
}: Awaited<ReturnType<typeof startJunction>>) => {
  const demo = await runTypedClientDemo({
    baseUrl,
    token: mintToken({ role: 'admin', secret: jwtSecret() }),
  });
  if (demo.isErr()) {
    throw demo.error;
  }
  const target = await store.target.insert({
    enabled: true,
    name: 'Test receiver',
    url: 'https://targets.junction.test/logbook',
  });
  await store.route.insert({
    enabled: true,
    endpointId: demo.value.endpoint.id,
    filterEquals: null,
    filterPath: null,
    targetId: target.id,
  });
  return demo.value.replay.eventId;
};

describe('derived remote CLI', () => {
  test('leaves replay authorization to the server and preserves JSON and exit codes', async () => {
    const junction = await startJunction();
    const { baseUrl, outbound } = junction;
    try {
      const eventId = await prepareReplay(junction);
      const replay = ['event', 'replay', eventId, '--json'];
      const denied = await runRemoteCli(baseUrl, 'viewer', ...replay);
      expect(denied.exitCode).toBe(4);
      expect(denied.stdout).toBe('');
      expect(JSON.parse(denied.stderr)).toMatchObject({
        error: { category: 'permission', name: 'PermitError' },
      });
      expect(outbound.calls).toHaveLength(0);
      const accepted = await runRemoteCli(baseUrl, 'admin', ...replay);
      expect(accepted.exitCode).toBe(0);
      expect(accepted.stderr).toBe('');
      expect(JSON.parse(accepted.stdout)).toEqual({
        eventId,
        replayed: true,
      });
      expect(outbound.calls).toHaveLength(1);
    } finally {
      await junction.close();
    }
  });
  test('previews a remote replay without delivering it', async () => {
    const junction = await startJunction();
    const { baseUrl, outbound, store } = junction;
    try {
      const eventId = await prepareReplay(junction);
      const events = await store.event.list();
      const preview = await runRemoteCli(
        baseUrl,
        'admin',
        'event',
        'replay',
        eventId,
        '--dry-run',
        '--json'
      );
      expect(preview.stderr).toBe('');
      expect(preview.exitCode).toBe(0);
      expect(JSON.parse(preview.stdout)).toEqual({ eventId, replayed: true });
      expect(outbound.calls).toHaveLength(0);
      expect(await store.delivery.list()).toEqual([]);
      expect(await store.event.list()).toEqual(events);
    } finally {
      await junction.close();
    }
  });
  test('refuses unsupported execution modes before a remote write', async () => {
    const junction = await startJunction();
    const { baseUrl, outbound } = junction;
    try {
      const eventId = await prepareReplay(junction);
      for (const mode of ['--permit', '--trail-version']) {
        const attempt = await runRemoteCli(
          baseUrl,
          'admin',
          'event',
          'replay',
          eventId,
          mode
        );
        expect(attempt.exitCode).not.toBe(0);
        expect(attempt.stderr).toContain(mode);
      }
      expect(outbound.calls).toHaveLength(0);
    } finally {
      await junction.close();
    }
  });
});
