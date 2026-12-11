import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { isTrailsError, resource, Result, topo, trail } from '@ontrails/core';
import { createStaticBearerAdapter } from '@ontrails/permits';
import { afterEach, describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { z } from 'zod';

import { createApp, surface } from '../bun.js';
import type { SurfaceMcpBunResult } from '../bun.js';

const openServers = new Set<SurfaceMcpBunResult>();

afterEach(async () => {
  await Promise.all([...openServers].map((running) => running.close()));
  openServers.clear();
});

const trackServer = async (
  running: SurfaceMcpBunResult
): Promise<SurfaceMcpBunResult> => {
  openServers.add(running);
  return running;
};

const connectHttpClient = async (
  url: string,
  options: {
    readonly mode?: 'legacy' | { readonly pin: string } | undefined;
    readonly token?: string | undefined;
  } = {}
): Promise<Client> => {
  const client = new Client(
    { name: 'bun-surface-test', version: '1.0.0' },
    { versionNegotiation: { mode: options.mode ?? 'legacy' } }
  );
  const transport = new StreamableHTTPClientTransport(
    new URL(url),
    options.token === undefined
      ? {}
      : {
          requestInit: {
            headers: {
              authorization: `Bearer ${options.token}`,
            },
          },
        }
  );
  await client.connect(transport);
  return client;
};

const createTestApp = () => {
  const events: string[] = [];
  const dbConfig = z.object({ label: z.string() });
  const db = resource('ops-db', {
    config: dbConfig,
    create: (ctx) => {
      events.push(`create:${ctx.config.label}`);
      return Result.ok({ label: ctx.config.label });
    },
    dispose: (instance) => {
      events.push(`dispose:${instance.label}`);
    },
  });

  const ping = trail('ops.ping', {
    description: 'Ping server',
    implementation: (_input, ctx) =>
      Result.ok({ permitId: ctx.permit?.id ?? null, status: 'ok' }),
    input: z.object({}),
    intent: 'read',
    output: z.object({
      permitId: z.string().nullable(),
      status: z.string(),
    }),
    permit: 'public',
  });

  const dbStatus = trail('ops.db.status', {
    description: 'Read configured database status',
    implementation: (_input, ctx) =>
      Result.ok({
        label: db.from(ctx).label,
        permitId: ctx.permit?.id ?? null,
      }),
    input: z.object({}),
    intent: 'read',
    output: z.object({
      label: z.string(),
      permitId: z.string().nullable(),
    }),
    permit: { scopes: ['ops:read'] },
    resources: [db],
  });

  return {
    app: topo('bun-mcp-app', { db, dbStatus, ping }),
    events,
  };
};

describe('@ontrails/mcp/bun', () => {
  it('serves HTTP MCP with Bearer auth across legacy and modern SDK clients and drains declared resources on close', async () => {
    const { app, events } = createTestApp();
    let verifyCount = 0;
    const baseAdapter = createStaticBearerAdapter({
      permit: { id: 'bun-operator', scopes: ['ops:read'] },
      token: 'bun-secret',
    });

    const running = await trackServer(
      await surface(app, {
        bearerAuth: {
          authenticate: async (input) => {
            verifyCount += 1;
            return await baseAdapter.authenticate(input);
          },
        },
        configValues: { 'ops-db': { label: 'primary-sqlite' } },
        port: 0,
      })
    );

    expect(running.port).toBeGreaterThan(0);
    expect(running.url).toBe(`http://127.0.0.1:${running.port}/mcp`);
    expect(running.healthUrl).toBeUndefined();

    // Unauthenticated initialize returns 401 + WWW-Authenticate: Bearer.
    const unauthRes = await fetch(running.url, {
      body: JSON.stringify({
        id: 1,
        jsonrpc: '2.0',
        method: 'initialize',
        params: {},
      }),
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      method: 'POST',
    });
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get('www-authenticate')).toBe('Bearer');
    expect(verifyCount).toBe(0);

    // Health disabled by default -> 404.
    const defaultHealthRes = await fetch(
      `http://127.0.0.1:${running.port}/health`
    );
    expect(defaultHealthRes.status).toBe(404);

    // Authenticated legacy & modern SDK clients connect, list tools, and call protected resource trail.
    const legacyClient = await connectHttpClient(running.url, {
      mode: 'legacy',
      token: 'bun-secret',
    });
    const modernClient = await connectHttpClient(running.url, {
      mode: { pin: '2026-07-28' },
      token: 'bun-secret',
    });
    const beforeCall = verifyCount;

    const statusResult = await modernClient.callTool({
      arguments: {},
      name: 'bun_mcp_app_ops_db_status',
    });
    expect(statusResult.isError).not.toBe(true);
    expect(statusResult.structuredContent).toEqual({
      label: 'primary-sqlite',
      permitId: 'bun-operator',
    });
    expect(verifyCount).toBe(beforeCall + 1);

    const legacyPing = await legacyClient.callTool({
      arguments: {},
      name: 'bun_mcp_app_ops_ping',
    });
    expect(legacyPing.isError).not.toBe(true);
    expect(legacyPing.structuredContent).toEqual({
      permitId: 'bun-operator',
      status: 'ok',
    });
    expect(verifyCount).toBe(beforeCall + 2);

    await legacyClient.close();
    await modernClient.close();

    // Idempotent close stops the server and drains declared singleton resources.
    await Promise.all([running.close(), running.close()]);
    openServers.delete(running);

    expect(events).toEqual(['create:primary-sqlite', 'dispose:primary-sqlite']);
    await expect(fetch(running.url, { method: 'GET' })).rejects.toThrow();
  });

  it('serves unauthenticated /health on GET and HEAD with custom paths, custom checks, and 405 for other methods', async () => {
    const { app } = createTestApp();
    let probeShouldFail = false;
    let unhealthyPayload = false;

    const running = await trackServer(
      await surface(app, {
        bearerAuth: createStaticBearerAdapter({ token: 'secret' }),
        health: {
          check: () => {
            if (unhealthyPayload) {
              return { ok: false, reason: 'db down' };
            }
            return probeShouldFail
              ? false
              : { ok: true, service: 'trails-operator' };
          },
          path: '/readyz',
        },
        path: '/api/mcp',
        port: 0,
      })
    );

    expect(running.url).toBe(`http://127.0.0.1:${running.port}/api/mcp`);
    expect(running.healthUrl).toBe(`http://127.0.0.1:${running.port}/readyz`);

    const getHealth = await fetch(running.healthUrl as string);
    expect(getHealth.status).toBe(200);
    expect(await getHealth.json()).toEqual({
      ok: true,
      service: 'trails-operator',
    });

    const headHealth = await fetch(running.healthUrl as string, {
      method: 'HEAD',
    });
    expect(headHealth.status).toBe(200);
    expect(await headHealth.text()).toBe('');

    const postHealth = await fetch(running.healthUrl as string, {
      method: 'POST',
    });
    expect(postHealth.status).toBe(405);
    expect(postHealth.headers.get('allow')).toBe('GET, HEAD');

    probeShouldFail = true;
    const unhealthy = await fetch(running.healthUrl as string);
    expect(unhealthy.status).toBe(503);
    expect(await unhealthy.json()).toEqual({ ok: false });

    unhealthyPayload = true;
    const unhealthyObj = await fetch(running.healthUrl as string);
    expect(unhealthyObj.status).toBe(503);
    expect(await unhealthyObj.json()).toEqual({ ok: false, reason: 'db down' });

    const client = await connectHttpClient(running.url, {
      mode: { pin: '2026-07-28' },
      token: 'secret',
    });
    const pingRes = await client.callTool({
      arguments: {},
      name: 'bun_mcp_app_ops_ping',
    });
    expect(pingRes.structuredContent).toMatchObject({ status: 'ok' });
    await client.close();
  });

  it('supports health: true, health string paths, custom Response or throwing health checks, and direct createApp usage', async () => {
    const { app } = createTestApp();

    const simple = await trackServer(
      await surface(app, {
        health: true,
        port: 0,
        resolvePermit: () => Result.ok(null),
      })
    );
    expect(simple.healthUrl).toBe(`http://127.0.0.1:${simple.port}/health`);
    const simpleHealthRes = await fetch(simple.healthUrl as string);
    expect(await simpleHealthRes.json()).toEqual({
      ok: true,
    });

    const customResponseApp = createApp(app, {
      bearerAuth: createStaticBearerAdapter({ token: 'secret' }),
      health: {
        check: (req) => {
          if (req.headers.get('x-boom') === '1') {
            throw new Error('probe exploded');
          }
          return new Response('custom-ok', { status: 202 });
        },
        path: '/healthz',
      },
    });
    const server = Bun.serve({
      fetch: customResponseApp.fetch,
      hostname: '127.0.0.1',
      port: 0,
      routes: customResponseApp.routes,
    });
    try {
      const okRes = await fetch(`http://127.0.0.1:${server.port}/healthz`);
      expect(okRes.status).toBe(202);
      expect(await okRes.text()).toBe('custom-ok');

      const errRes = await fetch(`http://127.0.0.1:${server.port}/healthz`, {
        headers: { 'x-boom': '1' },
      });
      expect(errRes.status).toBe(503);
      expect(await errRes.json()).toEqual({ ok: false });
    } finally {
      await customResponseApp.close(() => server.stop(true));
    }
  });

  it('waits for in-flight requests to drain on close while rejecting new requests with 503', async () => {
    const { promise: slowStarted, resolve: startedSlow } =
      Promise.withResolvers<undefined>();
    const { promise: slowDone, resolve: resolveSlow } =
      Promise.withResolvers<undefined>();

    const slowTrail = trail('ops.slow', {
      description: 'Slow request to verify graceful drain',
      implementation: async () => {
        startedSlow();
        await slowDone;
        return Result.ok({ finished: true });
      },
      input: z.object({}),
      intent: 'read',
      output: z.object({ finished: z.boolean() }),
      permit: 'public',
    });
    const slowApp = topo('slow-app', { slowTrail });
    const app = createApp(slowApp, { drainTimeoutMs: 2000, health: true });

    let stopped = false;

    // Dispatch an in-flight call through app.fetch, then initiate close while it is active.
    const inFlightCall = app.fetch(
      new Request('http://127.0.0.1/mcp', {
        body: JSON.stringify({
          id: 1,
          jsonrpc: '2.0',
          method: 'tools/call',
          params: { arguments: {}, name: 'slow_app_ops_slow' },
        }),
        headers: {
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
          host: '127.0.0.1',
        },
        method: 'POST',
      })
    );

    await slowStarted;
    const closePromise = app.close(() => {
      stopped = true;
    });

    // Requests arriving while closing receive 503 without invoking MCP execution.
    const rejectedMcp = await app.fetch(
      new Request('http://127.0.0.1/mcp', {
        body: JSON.stringify({
          id: 2,
          jsonrpc: '2.0',
          method: 'tools/list',
          params: {},
        }),
        headers: {
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
          host: '127.0.0.1',
        },
        method: 'POST',
      })
    );
    expect(rejectedMcp.status).toBe(503);

    const closingHealth = await app.fetch(
      new Request('http://127.0.0.1/health', { method: 'GET' })
    );
    expect(closingHealth.status).toBe(503);
    expect(stopped).toBe(false);

    resolveSlow();
    const settledCall = await inFlightCall;
    expect(settledCall.status).toBe(200);
    await settledCall.text();
    await closePromise;
    expect(stopped).toBe(true);
  });

  it('completes active live-client MCP tool calls before shutting down on surface.close()', async () => {
    for (const mode of ['legacy', { pin: '2026-07-28' }] as const) {
      const { promise: callStarted, resolve: markCallStarted } =
        Promise.withResolvers<undefined>();
      const { promise: releaseCall, resolve: unblockCall } =
        Promise.withResolvers<undefined>();

      const slowTrail = trail('ops.drain', {
        description: 'Live active call drain verification',
        implementation: async () => {
          markCallStarted();
          await releaseCall;
          return Result.ok({ finished: true });
        },
        input: z.object({}),
        intent: 'read',
        output: z.object({ finished: z.boolean() }),
        permit: 'public',
      });

      const running = await trackServer(
        await surface(topo('drain-live', { slowTrail }), {
          bearerAuth: createStaticBearerAdapter({ token: 'drain-secret' }),
          drainTimeoutMs: 2000,
          port: 0,
        })
      );

      const client = await connectHttpClient(running.url, {
        mode,
        token: 'drain-secret',
      });
      const pendingTool = client.callTool({
        arguments: {},
        name: 'drain_live_ops_drain',
      });

      await callStarted;
      const closePromise = running.close();

      // New requests arriving while draining are immediately rejected with 503.
      const blocked = await fetch(running.url, {
        body: JSON.stringify({
          id: 99,
          jsonrpc: '2.0',
          method: 'tools/list',
          params: {},
        }),
        headers: {
          accept: 'application/json, text/event-stream',
          authorization: 'Bearer drain-secret',
          'content-type': 'application/json',
        },
        method: 'POST',
      });
      expect(blocked.status).toBe(503);

      unblockCall();
      const toolResult = await pendingTool;
      expect(toolResult.isError).not.toBe(true);
      expect(toolResult.structuredContent).toEqual({ finished: true });

      await closePromise;
      openServers.delete(running);
      await client.close();
    }
  });

  it('cancels the drain timeout timer so fast shutdown does not pin the Bun event loop', async () => {
    const script = [
      "import { Result, topo, trail } from '@ontrails/core';",
      "import { surface } from './src/bun.ts';",
      "import { z } from 'zod';",
      'const { promise: started, resolve: markStarted } = Promise.withResolvers();',
      'const { promise: release, resolve: unblock } = Promise.withResolvers();',
      "const slow = trail('ops.fast_drain', {",
      "  description: 'Fast drain exit verification',",
      '  implementation: async () => { markStarted(undefined); await release; return Result.ok({ ok: true }); },',
      '  input: z.object({}),',
      "  intent: 'read',",
      '  output: z.object({ ok: z.boolean() }),',
      "  permit: 'public',",
      '});',
      "const running = await surface(topo('exit-check', { slow }), { drainTimeoutMs: 10_000, port: 0 });",
      'const pendingCall = fetch(running.url, {',
      "  body: JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'tools/call', params: { arguments: {}, name: 'exit_check_ops_fast_drain' } }),",
      "  headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },",
      "  method: 'POST',",
      '});',
      'await started;',
      'const closing = running.close();',
      'unblock(undefined);',
      'const res = await pendingCall;',
      'await res.text();',
      'await closing;',
    ].join('\n');

    const start = performance.now();
    const proc = Bun.spawn([process.execPath, '-e', script], {
      cwd: resolve(import.meta.dir, '../..'),
      stderr: 'pipe',
      stdout: 'pipe',
    });
    const exitCode = await proc.exited;
    const elapsedMs = performance.now() - start;

    expect(exitCode).toBe(0);
    expect(elapsedMs).toBeLessThan(5000);
  });

  it('rejects invalid paths, colliding routes, invalid drainTimeoutMs, and invalid host/port eagerly', async () => {
    const { app } = createTestApp();

    const syncInvalid = [
      () => createApp(app, { path: 'mcp' }),
      () => createApp(app, { path: '/mcp?bad=1' }),
      () => createApp(app, { health: '/mcp', path: '/mcp' }),
      () =>
        createApp(app, {
          health: '/.well-known/oauth-protected-resource',
          oauth: {
            authorizationServers: ['https://auth.example.com'],
            issuer: 'https://auth.example.com',
            resource: 'https://api.example.com',
          },
        }),
      () =>
        createApp(app, {
          oauth: {
            authorizationServers: ['https://auth.example.com'],
            issuer: 'https://auth.example.com',
            resource: 'https://api.example.com',
          },
          path: '/.well-known/oauth-protected-resource',
        }),
      () => createApp(app, { drainTimeoutMs: -1 }),
      () => createApp(app, { drainTimeoutMs: Number.NaN }),
    ];

    for (const construct of syncInvalid) {
      expect(construct).toThrow();
      try {
        construct();
      } catch (error) {
        expect(isTrailsError(error)).toBe(true);
      }
    }

    await expect(surface(app, { hostname: '' })).rejects.toThrow();
    await expect(surface(app, { port: -1 })).rejects.toThrow();
    await expect(surface(app, { port: 70_000 })).rejects.toThrow();
    await expect(surface(app, { port: 1.5 })).rejects.toThrow();
  });
});
