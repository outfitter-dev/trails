import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { afterEach, describe, expect, test } from 'bun:test';
import { AuthError, Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { createFetchHandler } from '../fetch.js';

const resource = 'https://api.example/mcp';
const metadataUrl =
  'https://api.example/.well-known/oauth-protected-resource/mcp';
const issuer = 'https://issuer.example';
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((close) => close()));
});

const fixture = (token?: string, extra = {}) => {
  const admissions: string[] = [];
  let calls = 0;
  const read = trail('record.read', {
    implementation: (_input, ctx) => {
      calls += 1;
      return Result.ok({ caller: ctx.permit?.id });
    },
    input: z.object({}),
    output: z.object({ caller: z.string().optional() }),
    permit: { scopes: ['record:read', 'record:list'] },
  });
  const publicTrail = trail('home', {
    implementation: () => {
      calls += 1;
      return Result.ok({ public: true });
    },
    input: z.object({}),
    output: z.object({ public: z.boolean() }),
    permit: 'public',
  });
  const hidden = trail('hidden', {
    implementation: () => Result.ok({}),
    input: z.object({}),
    output: z.object({}),
    permit: { scopes: ['hidden:read'] },
  });
  const graph = topo('auth', { hidden, publicTrail, read });
  const handler = createFetchHandler(graph, {
    allowedHosts: ['api.example'],
    exclude: ['hidden'],
    oauth: { issuer, resource },
    resolvePermit: ({ bearerToken }) => {
      admissions.push(bearerToken ?? 'missing');
      if (bearerToken === 'invalid') {
        return Result.err(new AuthError('Rejected'));
      }
      return Result.ok(
        bearerToken === undefined
          ? undefined
          : {
              actors: [],
              id: bearerToken,
              scopes:
                bearerToken === 'valid'
                  ? ['record:read', 'record:list']
                  : ['record:read'],
            }
      );
    },
    ...extra,
  });
  cleanups.push(handler.close);
  return { admissions, calls: () => calls, graph, handler, token };
};

test('closed handlers refuse discovery and tool admission', async () => {
  const state = fixture();
  await state.handler.close();
  await expect(state.handler.fetch(new Request(metadataUrl))).rejects.toThrow(
    /closed/
  );
  await expect(
    state.handler.fetch(
      new Request(resource, {
        body: JSON.stringify({
          id: 1,
          jsonrpc: '2.0',
          method: 'tools/call',
          params: { arguments: {}, name: 'auth_record_read' },
        }),
        headers: {
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
        },
        method: 'POST',
      })
    )
  ).rejects.toThrow(/closed/);
  expect(state.admissions).toEqual([]);
  expect(state.calls()).toBe(0);
});

for (const mode of ['legacy', { pin: '2026-07-28' }] as const) {
  describe(`OAuth HTTP ${typeof mode === 'string' ? mode : mode.pin}`, () => {
    for (const [token, status, error] of [
      [undefined, 401, undefined],
      ['invalid', 401, 'invalid_token'],
      ['limited', 403, 'insufficient_scope'],
    ] as const) {
      test(`challenges ${token ?? 'missing'} before execution`, async () => {
        const state = fixture(token);
        const responses: Response[] = [];
        const client = new Client(
          { name: 'auth-test', version: '1' },
          { versionNegotiation: { mode } }
        );
        cleanups.push(() => client.close());
        const transport = new StreamableHTTPClientTransport(new URL(resource), {
          fetch: async (input, init) => {
            const request = new Request(input, init);
            if (token !== undefined) {
              request.headers.set('authorization', `Bearer ${token}`);
            }
            const response = await state.handler.fetch(request);
            responses.push(response.clone());
            return response;
          },
        });
        await client.connect(transport);
        await expect(
          client.callTool({ arguments: {}, name: 'auth_record_read' })
        ).rejects.toThrow();
        const response = responses.at(-1);
        if (response === undefined) {
          throw new Error('No HTTP response');
        }
        expect(response.status).toBe(status);
        expect(response.headers.get('WWW-Authenticate')).toBe(
          `Bearer resource_metadata="${metadataUrl}"${error === undefined ? '' : `, error="${error}"`}, scope="record:list record:read"`
        );
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        expect(response.headers.get('vary')).toBe('Authorization, Cookie');
        expect(state.calls()).toBe(0);
      });
    }

    test('executes an admitted call once and keeps public calls anonymous', async () => {
      for (const token of ['valid', undefined]) {
        const state = fixture(token);
        const client = new Client(
          { name: 'auth-test', version: '1' },
          { versionNegotiation: { mode } }
        );
        cleanups.push(() => client.close());
        let lastResponse: Response | undefined;
        const transport = new StreamableHTTPClientTransport(new URL(resource), {
          fetch: async (input, init) => {
            const request = new Request(input, init);
            if (token !== undefined) {
              request.headers.set('authorization', `Bearer ${token}`);
            }
            const response = await state.handler.fetch(request);
            lastResponse = response.clone();
            return response;
          },
        });
        await client.connect(transport);
        const before = state.admissions.length;
        const result = await client.callTool({
          arguments: {},
          name: token === undefined ? 'auth_home' : 'auth_record_read',
        });
        expect(result.isError).not.toBe(true);
        expect(state.admissions.length - before).toBe(1);
        expect(state.calls()).toBe(1);
        expect(lastResponse?.headers.get('cache-control')).toBe(
          'private, no-store'
        );
      }
    });
  });
}

test('serves metadata for only the exposed tools without resolving credentials', async () => {
  const state = fixture();
  const response = await state.handler.fetch(new Request(metadataUrl));
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('public');
  expect(await response.json()).toEqual({
    authorization_servers: [issuer],
    resource,
    scopes_supported: ['record:list', 'record:read'],
  });
  expect(state.admissions).toEqual([]);
});

test('resolves grouped trailhead member scopes before calling its handler', async () => {
  const state = fixture(undefined, {
    trailheads: { records: { trails: ['record.read'] } },
  });
  const response = await state.handler.fetch(
    new Request(resource, {
      body: JSON.stringify({
        id: 1,
        jsonrpc: '2.0',
        method: 'tools/call',
        params: {
          arguments: { input: {}, trail: 'record.read' },
          name: 'auth_records',
        },
      }),
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      method: 'POST',
    })
  );
  expect(response.status).toBe(401);
  expect(response.headers.get('www-authenticate')).toContain(
    'scope="record:list record:read"'
  );
  expect(state.calls()).toBe(0);
});

test('guards Host and Origin before metadata, parsing, or admission', async () => {
  const state = fixture();
  const response = await state.handler.fetch(
    new Request(metadataUrl, { headers: { origin: 'https://foreign.example' } })
  );
  expect(response.status).toBe(403);
  expect(response.headers.has('www-authenticate')).toBe(false);
  expect(state.admissions).toEqual([]);
});

test('rejects alternate endpoint URLs before tool execution', async () => {
  const state = fixture();
  const response = await state.handler.fetch(
    new Request(`${resource}?alternate=true`, {
      body: JSON.stringify({
        id: 1,
        jsonrpc: '2.0',
        method: 'tools/call',
        params: { arguments: {}, name: 'auth_record_read' },
      }),
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      method: 'POST',
    })
  );
  expect(response.status).toBe(404);
  expect(state.calls()).toBe(0);
  expect(state.admissions).toEqual([]);
});

for (const headers of [
  { 'content-type': 'application/json' },
  { accept: 'application/json', 'content-type': 'application/json' },
  {
    accept: 'application/json, text/event-stream',
    'content-type': 'text/plain',
  },
]) {
  test(`preserves SDK media rejection before authentication ${JSON.stringify(headers)}`, async () => {
    const state = fixture();
    const response = await state.handler.fetch(
      new Request(resource, {
        body: JSON.stringify({
          id: 1,
          jsonrpc: '2.0',
          method: 'tools/call',
          params: { arguments: {}, name: 'auth_record_read' },
        }),
        headers,
        method: 'POST',
      })
    );
    expect(response.status).toBe(
      headers['content-type'] === 'text/plain' ? 415 : 406
    );
    expect(state.admissions).toEqual([]);
    expect(response.headers.has('www-authenticate')).toBe(false);
  });
}

test('returns a safe HTTP failure when an asynchronous verifier rejects', async () => {
  let calls = 0;
  const state = fixture(undefined, {
    resolvePermit: async () => {
      calls += 1;
      throw new Error('secret credentials');
    },
  });
  const response = await state.handler.fetch(
    new Request(resource, {
      body: JSON.stringify({
        id: 1,
        jsonrpc: '2.0',
        method: 'tools/call',
        params: { arguments: {}, name: 'auth_record_read' },
      }),
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      method: 'POST',
    })
  );
  expect(response.status).toBe(500);
  expect(await response.text()).not.toContain('secret credentials');
  expect(response.headers.has('www-authenticate')).toBe(false);
  expect(state.calls()).toBe(0);
  expect(calls).toBe(1);
});

test.each([undefined, 'different_tool', '=?base64?%%%?=', '=?base64?/w==?='])(
  'preserves modern name-header rejection before admission %j',
  async (nameHeader) => {
    const state = fixture();
    const client = new Client(
      { name: 'header-test', version: '1' },
      { versionNegotiation: { mode: { pin: '2026-07-28' } } }
    );
    cleanups.push(() => client.close());
    let lastResponse: Response | undefined;
    const rejectedCallAdmissions: number[] = [];
    const transport = new StreamableHTTPClientTransport(new URL(resource), {
      fetch: async (input, init) => {
        const request = new Request(input, init);
        const isCall = request.headers.get('mcp-method') === 'tools/call';
        if (isCall) {
          if (nameHeader === undefined) {
            request.headers.delete('mcp-name');
          } else {
            request.headers.set('mcp-name', nameHeader);
          }
        }
        const before = state.admissions.length;
        const response = await state.handler.fetch(request);
        if (isCall) {
          rejectedCallAdmissions.push(state.admissions.length - before);
        }
        lastResponse = response.clone();
        return response;
      },
    });
    await client.connect(transport);
    await expect(
      client.callTool({ arguments: {}, name: 'auth_record_read' })
    ).rejects.toThrow();
    expect(lastResponse?.status).toBe(400);
    expect(lastResponse?.headers.has('www-authenticate')).toBe(false);
    expect(rejectedCallAdmissions.length).toBeGreaterThan(0);
    expect(rejectedCallAdmissions.every((count) => count === 0)).toBe(true);
    expect(state.calls()).toBe(0);
  }
);

test('challenges a modern call whose valid name header uses the Base64 sentinel', async () => {
  const state = fixture();
  const client = new Client(
    { name: 'encoded-test', version: '1' },
    { versionNegotiation: { mode: { pin: '2026-07-28' } } }
  );
  cleanups.push(() => client.close());
  let lastResponse: Response | undefined;
  const transport = new StreamableHTTPClientTransport(new URL(resource), {
    fetch: async (input, init) => {
      const request = new Request(input, init);
      if (request.headers.get('mcp-method') === 'tools/call') {
        request.headers.set(
          'mcp-name',
          `=?base64?${btoa('auth_record_read')}?=`
        );
      }
      const response = await state.handler.fetch(request);
      lastResponse = response.clone();
      return response;
    },
  });
  await client.connect(transport);
  await expect(
    client.callTool({ arguments: {}, name: 'auth_record_read' })
  ).rejects.toThrow();
  expect(lastResponse?.status).toBe(401);
  expect(lastResponse?.headers.get('www-authenticate')).toContain(
    'scope="record:list record:read"'
  );
  expect(state.calls()).toBe(0);
});

test('accepts an origin resource without a trailing slash', async () => {
  const state = fixture(undefined, {
    oauth: { issuer, resource: 'https://api.example' },
  });
  const response = await state.handler.fetch(
    new Request('https://api.example/', {
      body: JSON.stringify({
        id: 1,
        jsonrpc: '2.0',
        method: 'tools/call',
        params: { arguments: {}, name: 'auth_record_read' },
      }),
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      method: 'POST',
    })
  );
  expect(response.status).toBe(401);
  const metadata = await state.handler.fetch(
    new Request('https://api.example/.well-known/oauth-protected-resource')
  );
  const body = await metadata.json();
  expect(body.resource).toBe('https://api.example');
});

test('leaves resource header validation ahead of the existing resource resolver', async () => {
  let resolutions = 0;
  const state = fixture(undefined, {
    resolvePermit: () => {
      resolutions += 1;
      throw new Error('Verifier must not run');
    },
  });
  const client = new Client(
    { name: 'resource-header-test', version: '1' },
    { versionNegotiation: { mode: { pin: '2026-07-28' } } }
  );
  cleanups.push(() => client.close());
  let lastResponse: Response | undefined;
  const transport = new StreamableHTTPClientTransport(new URL(resource), {
    fetch: async (input, init) => {
      const request = new Request(input, init);
      if (request.headers.get('mcp-method') === 'resources/read') {
        request.headers.set('mcp-name', 'wrong-uri');
      }
      const response = await state.handler.fetch(request);
      lastResponse = response.clone();
      return response;
    },
  });
  await client.connect(transport);
  await expect(
    client.readResource({ uri: 'trails://surface-map' })
  ).rejects.toThrow();
  expect(lastResponse?.status).toBe(400);
  expect(resolutions).toBe(0);
});

for (const mode of ['legacy', { pin: '2026-07-28' }] as const) {
  test(`passes only application metadata to the verifier in ${typeof mode === 'string' ? mode : mode.pin}`, async () => {
    const seen: unknown[] = [];
    const state = fixture(undefined, {
      resolvePermit: ({
        _meta,
      }: {
        _meta?: Readonly<Record<string, unknown>>;
      }) => {
        seen.push(_meta);
        return Result.ok({
          actors: [],
          id: 'metadata-user',
          scopes: ['record:read', 'record:list'],
        });
      },
    });
    const client = new Client(
      { name: 'metadata-test', version: '1' },
      { versionNegotiation: { mode } }
    );
    cleanups.push(() => client.close());
    const transport = new StreamableHTTPClientTransport(new URL(resource), {
      fetch: (input, init) => state.handler.fetch(new Request(input, init)),
    });
    await client.connect(transport);
    await client.callTool({
      _meta: { credential: 'application-context' },
      arguments: {},
      name: 'auth_record_read',
    });
    expect(seen).toEqual([{ credential: 'application-context' }]);
  });
}

test('keeps each legacy batch message admission paired with its own request ID', async () => {
  let resolutions = 0;
  const state = fixture(undefined, {
    resolvePermit: ({
      _meta,
    }: {
      _meta?: Readonly<Record<string, unknown>>;
    }) => {
      resolutions += 1;
      return Result.ok({
        actors: [],
        id: String(_meta?.['identity']),
        scopes: ['record:read', 'record:list'],
      });
    },
  });
  const response = await state.handler.fetch(
    new Request(resource, {
      body: JSON.stringify(
        ['first', 'second'].map((identity, index) => ({
          id: index + 1,
          jsonrpc: '2.0',
          method: 'tools/call',
          params: {
            _meta: { identity },
            arguments: {},
            name: 'auth_record_read',
          },
        }))
      ),
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      method: 'POST',
    })
  );
  expect(response.status).toBe(200);
  const body = await response.text();
  expect(body).toContain('"caller":"first"');
  expect(body).toContain('"caller":"second"');
  expect(resolutions).toBe(2);
  expect(state.calls()).toBe(2);
});

test('challenges a legacy batch before any public or protected implementation runs', async () => {
  const state = fixture();
  const response = await state.handler.fetch(
    new Request(resource, {
      body: JSON.stringify(
        ['auth_home', 'auth_record_read'].map((name, index) => ({
          id: index + 1,
          jsonrpc: '2.0',
          method: 'tools/call',
          params: { arguments: {}, name },
        }))
      ),
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      method: 'POST',
    })
  );
  expect(response.status).toBe(401);
  expect(state.calls()).toBe(0);
});

test('refuses duplicate batch request IDs before resolving credentials', async () => {
  const state = fixture();
  const response = await state.handler.fetch(
    new Request(resource, {
      body: JSON.stringify(
        ['auth_home', 'auth_record_read'].map((name) => ({
          id: 1,
          jsonrpc: '2.0',
          method: 'tools/call',
          params: { arguments: {}, name },
        }))
      ),
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      method: 'POST',
    })
  );
  expect(response.status).toBe(400);
  expect(state.admissions).toEqual([]);
  expect(state.calls()).toBe(0);
});

test('preserves legacy unsupported-version rejection before admission', async () => {
  const state = fixture();
  const response = await state.handler.fetch(
    new Request(resource, {
      body: JSON.stringify({
        id: 1,
        jsonrpc: '2.0',
        method: 'tools/call',
        params: { arguments: {}, name: 'auth_record_read' },
      }),
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
        'mcp-protocol-version': '2023-01-01',
      },
      method: 'POST',
    })
  );
  expect(response.status).toBe(400);
  expect(state.admissions).toEqual([]);
});

test('preserves initialization-batch rejection before admission', async () => {
  const state = fixture();
  const response = await state.handler.fetch(
    new Request(resource, {
      body: JSON.stringify([
        {
          id: 1,
          jsonrpc: '2.0',
          method: 'initialize',
          params: {
            capabilities: {},
            clientInfo: { name: 'invalid-batch', version: '1' },
            protocolVersion: '2025-11-25',
          },
        },
        {
          id: 2,
          jsonrpc: '2.0',
          method: 'tools/call',
          params: { arguments: {}, name: 'auth_record_read' },
        },
      ]),
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      method: 'POST',
    })
  );
  expect(response.status).toBe(400);
  expect(state.admissions).toEqual([]);
});
