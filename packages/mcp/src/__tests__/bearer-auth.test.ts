import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import {
  isTrailsError,
  PermissionError,
  resource,
  Result,
  topo,
  trail,
} from '@ontrails/core';
import type { BasePermit } from '@ontrails/core';
import {
  createStaticBearerAdapter,
  createTokenCallbackAdapter,
} from '@ontrails/permits';
import type { AuthAdapter } from '@ontrails/permits';
import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { z } from 'zod';

import { createFetchHandler } from '../fetch.js';
import type { McpBearerVerifyTokenInput } from '../fetch.js';

const createTestFixtures = () => {
  const secretDoc = resource('secret-doc', {
    create: () => Result.ok({ value: 'classified-doc' }),
  });

  const ping = trail('ops.ping', {
    description: 'Public ping operation',
    implementation: (_input, ctx) =>
      Result.ok({
        permitId: ctx.permit?.id ?? null,
        pong: true,
      }),
    input: z.object({}),
    intent: 'read',
    output: z.object({
      permitId: z.string().nullable(),
      pong: z.boolean(),
    }),
    permit: 'public',
  });

  const readSecret = trail('ops.secret.read', {
    description: 'Protected secret read',
    implementation: (_input, ctx) =>
      Result.ok({
        actorIds: ctx.permit?.actors.map((actor) => actor.id) ?? [],
        doc: secretDoc.from(ctx).value,
        permitId: ctx.permit?.id ?? null,
      }),
    input: z.object({}),
    intent: 'read',
    output: z.object({
      actorIds: z.array(z.string()),
      doc: z.string(),
      permitId: z.string().nullable(),
    }),
    permit: { scopes: ['ops:read'] },
    resources: [secretDoc],
  });

  const app = topo('operator-mcp', { ping, readSecret, secretDoc });
  return { app, secretDoc };
};

const mcpPostRequest = (
  body: unknown,
  headers: Record<string, string> = {}
): Request =>
  new Request('http://127.0.0.1/mcp', {
    body: JSON.stringify(body),
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      host: '127.0.0.1',
      ...headers,
    },
    method: 'POST',
  });

const connectClient = async (
  fetchFn: (request: Request) => Promise<Response>,
  mode: 'legacy' | { readonly pin: string },
  authorization?: string
): Promise<Client> => {
  const client = new Client(
    { name: 'bearer-test-client', version: '1.0.0' },
    { versionNegotiation: { mode } }
  );
  const transport = new StreamableHTTPClientTransport(
    new URL('http://127.0.0.1/mcp'),
    {
      fetch: async (input, init) => {
        const request = new Request(input, init);
        if (authorization !== undefined) {
          request.headers.set('authorization', authorization);
        }
        return await fetchFn(request);
      },
    }
  );
  await client.connect(transport);
  return client;
};

describe('createFetchHandler bearerAuth', () => {
  it('rejects unauthenticated initialize, server/discover, tools/list, tools/call, and resource calls with 401 and WWW-Authenticate: Bearer', async () => {
    const { app } = createTestFixtures();
    let verifyCalls = 0;

    const adapterSpy = createStaticBearerAdapter({
      permit: { id: 'op-1', scopes: ['ops:read'] },
      token: 'operator-secret',
    });
    const gated = createFetchHandler(app, {
      bearerAuth: {
        adapter: {
          authenticate: async (input) => {
            verifyCalls += 1;
            return await adapterSpy.authenticate(input);
          },
        },
        realm: 'operator-api',
      },
      resources: { graph: true, surfaceMap: true },
    });

    try {
      const payloads = [
        { id: 1, jsonrpc: '2.0', method: 'initialize', params: {} },
        { id: 2, jsonrpc: '2.0', method: 'server/discover', params: {} },
        { id: 3, jsonrpc: '2.0', method: 'tools/list', params: {} },
        {
          id: 4,
          jsonrpc: '2.0',
          method: 'tools/call',
          params: { arguments: {}, name: 'operator_mcp_ops_ping' },
        },
        {
          id: 5,
          jsonrpc: '2.0',
          method: 'tools/call',
          params: { arguments: {}, name: 'operator_mcp_ops_secret_read' },
        },
        { id: 6, jsonrpc: '2.0', method: 'resources/list', params: {} },
        {
          id: 7,
          jsonrpc: '2.0',
          method: 'resources/read',
          params: { uri: 'trails://surface-map' },
        },
      ];

      for (const payload of payloads) {
        const res = await gated.fetch(mcpPostRequest(payload));
        expect(res.status).toBe(401);
        expect(res.headers.get('www-authenticate')).toBe(
          'Bearer realm="operator-api"'
        );
        expect(res.headers.get('cache-control')).toBe('private, no-store');
      }

      const getRes = await gated.fetch(
        new Request('http://127.0.0.1/mcp', {
          headers: { accept: 'text/event-stream', host: '127.0.0.1' },
          method: 'GET',
        })
      );
      expect(getRes.status).toBe(401);
      expect(getRes.headers.get('www-authenticate')).toBe(
        'Bearer realm="operator-api"'
      );
      // The public body names what is missing in readable words.
      expect(await getRes.json()).toMatchObject({
        error: { message: 'Missing Bearer credential' },
      });

      expect(verifyCalls).toBe(0);

      // Non-Bearer schemes also result in 401 without calling the Bearer verifier.
      const basicRes = await gated.fetch(
        mcpPostRequest(payloads[0], { authorization: 'Basic dXNlcjpwYXNz' })
      );
      expect(basicRes.status).toBe(401);
      expect(basicRes.headers.get('www-authenticate')).toBe(
        'Bearer realm="operator-api"'
      );
      expect(verifyCalls).toBe(0);
    } finally {
      await gated.close();
    }
  });

  it('returns invalid_token challenge for malformed Bearer headers and wrong tokens across HTTP and SDK clients', async () => {
    const { app } = createTestFixtures();
    let verifyCalls = 0;
    const baseAdapter = createStaticBearerAdapter({
      permit: { id: 'op-1', scopes: ['ops:read'] },
      token: 'valid-secret',
    });
    const handler = createFetchHandler(app, {
      bearerAuth: {
        authenticate: async (input) => {
          verifyCalls += 1;
          return await baseAdapter.authenticate(input);
        },
      },
    });

    try {
      const malformedRes = await handler.fetch(
        mcpPostRequest(
          { id: 1, jsonrpc: '2.0', method: 'initialize', params: {} },
          { authorization: 'Bearer bad token with spaces' }
        )
      );
      expect(malformedRes.status).toBe(401);
      expect(malformedRes.headers.get('www-authenticate')).toBe(
        'Bearer error="invalid_token"'
      );
      expect(verifyCalls).toBe(0);

      const wrongTokenRes = await handler.fetch(
        mcpPostRequest(
          { id: 2, jsonrpc: '2.0', method: 'tools/list', params: {} },
          { authorization: 'Bearer wrong-secret' }
        )
      );
      expect(wrongTokenRes.status).toBe(401);
      expect(wrongTokenRes.headers.get('www-authenticate')).toBe(
        'Bearer error="invalid_token"'
      );
      expect(verifyCalls).toBe(1);

      await expect(
        connectClient(handler.fetch, 'legacy', 'Bearer wrong-secret')
      ).rejects.toThrow(/401|Unauthorized|invalid/i);
      await expect(
        connectClient(
          handler.fetch,
          { pin: '2026-07-28' },
          'Bearer wrong-secret'
        )
      ).rejects.toThrow(/401|Unauthorized|invalid/i);
    } finally {
      await handler.close();
    }
  });

  it('verifies Bearer tokens once per request across legacy and modern MCP flows and passes the admitted permit into tool and resource execution', async () => {
    const { app } = createTestFixtures();
    let verifyCount = 0;
    let resourcePermit: BasePermit | undefined;
    const staticAdapter = createStaticBearerAdapter({
      permit: {
        actors: [{ id: 'alice', kind: 'user', verified: true }],
        id: 'static-op',
        scopes: ['ops:read', 'docs:read'],
      },
      token: 'operator-secret',
    });

    const countingAdapter: AuthAdapter = {
      authenticate: async (input) => {
        verifyCount += 1;
        return await staticAdapter.authenticate(input);
      },
    };

    const handler = createFetchHandler(app, {
      authorizeResourceRead: ({ permit: candidate }) => {
        resourcePermit = candidate;
        if (candidate?.scopes.includes('docs:read')) {
          return Result.ok();
        }
        return Result.err(new PermissionError('Missing docs:read scope'));
      },
      bearerAuth: countingAdapter,
      resources: { graph: true, surfaceMap: true },
    });

    try {
      for (const mode of ['legacy', { pin: '2026-07-28' }] as const) {
        verifyCount = 0;
        const client = await connectClient(
          handler.fetch,
          mode,
          'Bearer operator-secret'
        );
        const afterConnect = verifyCount;
        expect(afterConnect).toBeGreaterThanOrEqual(1);

        const listedTools = await client.listTools();
        expect(listedTools.tools.map((tool) => tool.name)).toContain(
          'operator_mcp_ops_secret_read'
        );
        expect(verifyCount).toBe(afterConnect + 1);

        const called = await client.callTool({
          arguments: {},
          name: 'operator_mcp_ops_secret_read',
        });
        expect(called.isError).not.toBe(true);
        expect(called.structuredContent).toEqual({
          actorIds: ['alice'],
          doc: 'classified-doc',
          permitId: 'static-op',
        });
        expect(verifyCount).toBe(afterConnect + 2);

        const listedResources = await client.listResources();
        expect(listedResources.resources.map((entry) => entry.uri)).toContain(
          'trails://surface-map'
        );
        expect(verifyCount).toBe(afterConnect + 3);

        const readResult = await client.readResource({
          uri: 'trails://surface-map',
        });
        expect(readResult.contents[0]).toMatchObject({
          uri: 'trails://surface-map',
        });
        expect(resourcePermit?.id).toBe('static-op');
        expect(verifyCount).toBe(afterConnect + 4);

        await client.close();
      }
    } finally {
      await handler.close();
    }
  });

  it('enforces scope and resource read denial with the admitted permit without re-verifying the token', async () => {
    const { app } = createTestFixtures();
    let callbackCalls = 0;
    const handler = createFetchHandler(app, {
      authorizeResourceRead: ({ permit: candidate }) =>
        candidate?.scopes.includes('docs:read')
          ? Result.ok()
          : Result.err(new PermissionError('Missing docs:read scope')),
      bearerAuth: createTokenCallbackAdapter({
        extractToken: (input) => input.bearerToken,
        lookup: async (token) => {
          callbackCalls += 1;
          if (token !== 'limited-token') {
            return Result.err({
              code: 'invalid_token',
              message: 'Rejected token',
            });
          }
          return Result.ok({
            actors: [{ id: 'viewer', kind: 'service', verified: true }],
            id: 'limited-permit',
            scopes: ['other:scope'],
          });
        },
      }),
      resources: { graph: true, surfaceMap: true },
    });

    try {
      const client = await connectClient(
        handler.fetch,
        { pin: '2026-07-28' },
        'Bearer limited-token'
      );
      const beforeSecret = callbackCalls;
      const secretCall = await client.callTool({
        arguments: {},
        name: 'operator_mcp_ops_secret_read',
      });
      expect(secretCall.isError).toBe(true);
      expect(callbackCalls).toBe(beforeSecret + 1);

      const pingCall = await client.callTool({
        arguments: {},
        name: 'operator_mcp_ops_ping',
      });
      expect(pingCall.isError).not.toBe(true);
      expect(pingCall.structuredContent).toEqual({
        permitId: 'limited-permit',
        pong: true,
      });
      expect(callbackCalls).toBe(beforeSecret + 2);

      await expect(
        client.readResource({ uri: 'trails://surface-map' })
      ).rejects.toThrow();
      expect(callbackCalls).toBe(beforeSecret + 3);
      await client.close();
    } finally {
      await handler.close();
    }
  });

  it('supports object-form verifyToken config and standalone McpBearerVerifyToken callbacks', async () => {
    const { app } = createTestFixtures();
    const seenInputs: McpBearerVerifyTokenInput[] = [];
    const verifyToken = (input: McpBearerVerifyTokenInput) => {
      seenInputs.push(input);
      if (input.bearerToken !== 'callback-secret') {
        return Result.ok(null);
      }
      return Result.ok({
        actors: [{ id: 'cb-user', kind: 'user', verified: true }],
        id: 'cb-permit',
        scopes: ['ops:read'],
      });
    };

    const configHandler = createFetchHandler(app, {
      bearerAuth: { realm: 'ops-cb', verifyToken },
    });
    const fnHandler = createFetchHandler(app, {
      bearerAuth: verifyToken,
    });

    try {
      const configClient = await connectClient(
        configHandler.fetch,
        { pin: '2026-07-28' },
        'Bearer callback-secret'
      );
      const fnClient = await connectClient(
        fnHandler.fetch,
        'legacy',
        'Bearer callback-secret'
      );

      const res1 = await configClient.callTool({
        arguments: {},
        name: 'operator_mcp_ops_secret_read',
      });
      const res2 = await fnClient.callTool({
        arguments: {},
        name: 'operator_mcp_ops_secret_read',
      });

      expect(res1.structuredContent).toMatchObject({ permitId: 'cb-permit' });
      expect(res2.structuredContent).toMatchObject({ permitId: 'cb-permit' });
      expect(
        seenInputs.every(
          (entry) =>
            entry.bearerToken === 'callback-secret' &&
            entry.request instanceof Request &&
            !('_meta' in entry)
        )
      ).toBe(true);
      await configClient.close();
      await fnClient.close();
    } finally {
      await configHandler.close();
      await fnHandler.close();
    }
  });

  it('runs Host/Origin boundary guard before Bearer auth and sanitizes thrown verifier errors', async () => {
    const { app } = createTestFixtures();
    let verifyCalls = 0;
    const adapter = createStaticBearerAdapter({ token: 'secret' });
    const handler = createFetchHandler(app, {
      bearerAuth: {
        authenticate: async (input) => {
          verifyCalls += 1;
          return await adapter.authenticate(input);
        },
      },
    });
    const throwingHandler = createFetchHandler(app, {
      bearerAuth: () => {
        throw new Error('database connection string leaked: postgres://secret');
      },
    });
    const nullResultHandler = createFetchHandler(app, {
      bearerAuth: {
        authenticate: async () => Result.ok(null),
      },
    });

    try {
      const badOriginRes = await handler.fetch(
        mcpPostRequest(
          { id: 1, jsonrpc: '2.0', method: 'initialize', params: {} },
          { origin: 'https://evil.example' }
        )
      );
      expect(badOriginRes.status).toBe(403);
      expect(verifyCalls).toBe(0);

      const boomRes = await throwingHandler.fetch(
        mcpPostRequest(
          { id: 2, jsonrpc: '2.0', method: 'initialize', params: {} },
          { authorization: 'Bearer any-token' }
        )
      );
      expect(boomRes.status).toBe(500);
      const boomJson = (await boomRes.json()) as {
        readonly error: { readonly message: string };
      };
      expect(boomJson.error.message).toBe('Internal server error');

      const nullRes = await nullResultHandler.fetch(
        mcpPostRequest(
          { id: 3, jsonrpc: '2.0', method: 'initialize', params: {} },
          { authorization: 'Bearer unknown' }
        )
      );
      expect(nullRes.status).toBe(401);
      expect(nullRes.headers.get('www-authenticate')).toBe(
        'Bearer error="invalid_token"'
      );
    } finally {
      await handler.close();
      await throwingHandler.close();
      await nullResultHandler.close();
    }
  });

  it('validates conflicting options and invalid realms eagerly while preserving non-gated createFetchHandler behavior', async () => {
    const { app } = createTestFixtures();
    const adapter = createStaticBearerAdapter({ token: 'secret' });
    const resolvePermit = () => Result.ok(null);

    const invalidCases = [
      () =>
        createFetchHandler(app, {
          bearerAuth: adapter,
          oauth: {
            authorizationServers: ['https://auth.example.com'],
            issuer: 'https://auth.example.com',
            resource: 'https://api.example.com/mcp',
          },
        }),
      () =>
        createFetchHandler(app, {
          bearerAuth: true as unknown as AuthAdapter,
          resolvePermit,
        }),
      () => createFetchHandler(app, { bearerAuth: adapter, resolvePermit }),
      () => createFetchHandler(app, { bearerAuth: {} }),
      () =>
        createFetchHandler(app, {
          bearerAuth: { adapter: {} as unknown as AuthAdapter },
        }),
      () =>
        createFetchHandler(app, {
          bearerAuth: { adapter, realm: 'bad"quote' },
        }),
      () =>
        createFetchHandler(app, {
          bearerAuth: { adapter, realm: 'bad\u0100realm' },
        }),
      () =>
        createFetchHandler(app, {
          bearerAuth: { adapter, realm: '' },
        }),
    ];

    for (const construct of invalidCases) {
      expect(construct).toThrow();
      try {
        construct();
      } catch (error) {
        expect(isTrailsError(error)).toBe(true);
      }
    }

    // Without bearerAuth or oauth, anonymous callers still connect and see public tools.
    const openHandler = createFetchHandler(app, {
      resolvePermit: () => Result.ok(null),
    });
    try {
      const client = await connectClient(openHandler.fetch, {
        pin: '2026-07-28',
      });
      const res = await client.callTool({
        arguments: {},
        name: 'operator_mcp_ops_ping',
      });
      expect(res.structuredContent).toEqual({ permitId: null, pong: true });
      await client.close();
    } finally {
      await openHandler.close();
    }
  });

  it('keeps @ontrails/mcp/fetch bundleable for Workers/browser targets', async () => {
    const build = await Bun.build({
      entrypoints: [resolve(import.meta.dir, '../fetch.ts')],
      external: ['@modelcontextprotocol/server', 'zod'],
      target: 'browser',
    });

    expect(build.success).toBe(true);
    expect(build.logs).toHaveLength(0);
    expect(build.outputs.length).toBeGreaterThan(0);
  });
});
