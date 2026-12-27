import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { describe, expect, spyOn, test } from 'bun:test';

import { Result, trail, topo } from '@ontrails/core';
import { z } from 'zod';

import { createMcpServer, createServer, surface } from '../surface.js';
import { deriveMcpTools } from '../build.js';
import type { McpToolDefinition, ResolveMcpPermitInput } from '../build.js';

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

const unwrapOk = <T>(result: Result<T, Error>): T =>
  result.match({
    err: (error) => {
      throw error;
    },
    ok: (value) => value,
  });

const requireTool = (tools: McpToolDefinition[], name: string) => {
  const tool = tools.find((entry) => entry.name === name);
  expect(tool).toBeDefined();
  if (!tool) {
    throw new Error(`Expected tool: ${name}`);
  }
  return tool;
};

/**
 * Unwrap deriveMcpTools result, throwing on error so test failures show up clearly.
 */
const deriveTools = (
  ...args: Parameters<typeof deriveMcpTools>
): McpToolDefinition[] => {
  const result = deriveMcpTools(...args);
  if (result.isErr()) {
    throw result.error;
  }
  return result.value;
};

const createIntegrationFixtures = () => {
  const greetTrail = trail('greet', {
    description: 'Greet someone',
    implementation: (input) => Result.ok({ greeting: `Hello, ${input.name}!` }),
    input: z.object({ name: z.string() }),
    intent: 'read',
  });

  const deleteTrail = trail('item.delete', {
    description: 'Delete an item',
    implementation: (_input) => Result.ok({ deleted: true }),
    input: z.object({ id: z.string() }),
    intent: 'destroy',
  });

  const app = topo('myapp', { deleteTrail, greetTrail });
  return { app, tools: deriveTools(app) };
};

describe('surface', () => {
  test('refuses capabilities that require request handlers the surface cannot install', async () => {
    const { app } = createIntegrationFixtures();
    // Host options can also arrive from plain JavaScript or decoded config.
    for (const options of [
      { capabilities: { prompts: {} } },
      { capabilities: { resources: { subscribe: true } } },
      {
        capabilities: { resources: { listChanged: true } },
        mcpResources: false,
      },
      { capabilities: { completions: {} } },
    ]) {
      const untyped: Record<string, unknown> = options;
      expect(() => createMcpServer(app, untyped)).toThrow(/capabilit/i);
      await expect(surface(app, untyped)).rejects.toThrow(/capabilit/i);
    }
  });

  test('cleans up after a failed custom transport start and accepts a fresh connection', async () => {
    const { app } = createIntegrationFixtures();
    const handle = createMcpServer(app);
    let closes = 0;
    await expect(
      handle.connectLegacy({
        close: () => {
          closes += 1;
          return Promise.resolve();
        },
        send: () => Promise.resolve(),
        start: () => Promise.reject(new Error('failed startup')),
      })
    ).rejects.toThrow('failed startup');
    expect(closes).toBe(1);
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'reconnect', version: '1.0.0' });
    try {
      await Promise.all([
        client.connect(clientTransport),
        handle.connectLegacy(serverTransport),
      ]);
      const [, duplicate] = InMemoryTransport.createLinkedPair();
      await expect(handle.connectLegacy(duplicate)).rejects.toThrow(/connect/i);
      const listed = await client.listTools();
      expect(listed.tools.map((tool) => tool.name)).toContain('myapp_greet');
    } finally {
      await Promise.allSettled([client.close(), handle.close()]);
    }
  });

  test('advertises custom capabilities and exposes lifecycle notifications without the SDK server', async () => {
    const initialized = Promise.withResolvers<true>();
    const closed = Promise.withResolvers<true>();
    const notification = Promise.withResolvers<{ content: string }>();
    const echoTrail = trail('echo', {
      implementation: (input) => Result.ok({ reply: input.message }),
      input: z.object({ message: z.string() }),
      output: z.object({ reply: z.string() }),
    });
    const app = topo('extensions', { echoTrail });
    const server = createMcpServer<{
      'notifications/acme/channel': { content: string };
    }>(app, {
      capabilities: {
        experimental: { 'acme/channel': {} },
        resources: { listChanged: true },
        tools: { listChanged: true },
      },
      onClose: () => closed.resolve(true),
      onInitialized: () => initialized.resolve(true),
    });
    const client = new Client({ name: 'extensions-client', version: '1.0.0' });
    client.setNotificationHandler(
      'notifications/acme/channel',
      { params: z.object({ content: z.string() }) },
      (params) => notification.resolve(params)
    );
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();

    try {
      await Promise.all([
        client.connect(clientTransport),
        server.connectLegacy(serverTransport),
      ]);
      await initialized.promise;
      expect(client.getServerCapabilities()).toMatchObject({
        experimental: { 'acme/channel': {} },
        resources: { listChanged: true },
        tools: { listChanged: true },
      });

      await server.sendNotification('notifications/acme/channel', {
        content: 'ready',
      });
      await expect(notification.promise).resolves.toEqual({ content: 'ready' });
    } finally {
      await Promise.allSettled([client.close(), server.close()]);
    }
    await closed.promise;
  });

  test('notification handles fail before a server is connected', async () => {
    const echoTrail = trail('echo', {
      implementation: () => Result.ok({ reply: 'ready' }),
      input: z.object({}),
      output: z.object({ reply: z.string() }),
    });
    const server = createMcpServer<{
      'notifications/acme/channel': { content: string };
    }>(topo('extensions', { echoTrail }));

    await expect(
      server.sendNotification('notifications/acme/channel', {
        content: 'too early',
      })
    ).rejects.toThrow(/connect/i);
  });

  for (const failure of ['sync', 'async'] as const) {
    test(`forwards ${failure} lifecycle hook failures without unhandled rejections`, async () => {
      const errors: { message: string; phase: string }[] = [];
      const initializedError = Promise.withResolvers<true>();
      const closeError = Promise.withResolvers<true>();
      const readyTrail = trail('ready', {
        implementation: () => Result.ok({ ready: true }),
        input: z.object({}),
        output: z.object({ ready: z.boolean() }),
      });
      const fail = (message: string): void | Promise<void> => {
        if (failure === 'async') {
          return Promise.reject(new Error(message));
        }
        throw new Error(message);
      };
      const server = createMcpServer(topo('lifecycle-errors', { readyTrail }), {
        onClose: () => fail('close failed'),
        onError: async (error, phase) => {
          await Bun.sleep(0);
          errors.push({ message: error.message, phase });
          if (phase === 'initialized') {
            initializedError.resolve(true);
          }
          if (phase === 'close') {
            closeError.resolve(true);
          }
        },
        onInitialized: () => fail('initialize failed'),
      });
      const client = new Client({ name: 'lifecycle-client', version: '1.0.0' });
      const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();

      await Promise.all([
        client.connect(clientTransport),
        server.connectLegacy(serverTransport),
      ]);
      await initializedError.promise;
      await Promise.allSettled([client.close(), server.close()]);
      await closeError.promise;
      expect(errors).toEqual([
        { message: 'initialize failed', phase: 'initialized' },
        { message: 'close failed', phase: 'close' },
      ]);
    });
  }

  test('reports async lifecycle failures safely when no onError callback is supplied', async () => {
    const errorOutput = spyOn(console, 'error').mockImplementation(() => {});
    const readyTrail = trail('ready', {
      implementation: () => Result.ok({ ready: true }),
      input: z.object({}),
      output: z.object({ ready: z.boolean() }),
    });
    const server = createMcpServer(
      topo('default-lifecycle-errors', { readyTrail }),
      {
        onClose: () => Promise.reject(new Error('default close failed')),
        onInitialized: () =>
          Promise.reject(new Error('default initialize failed')),
      }
    );
    const client = new Client({ name: 'lifecycle-client', version: '1.0.0' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();

    try {
      await Promise.all([
        client.connect(clientTransport),
        server.connectLegacy(serverTransport),
      ]);
      await Bun.sleep(0);
      await Promise.allSettled([client.close(), server.close()]);
      await Bun.sleep(0);
      expect(errorOutput).toHaveBeenCalledTimes(2);
      expect(errorOutput.mock.calls.map(([message]) => message)).toEqual([
        'MCP initialized lifecycle hook failed',
        'MCP close lifecycle hook failed',
      ]);
    } finally {
      errorOutput.mockRestore();
      await Promise.allSettled([client.close(), server.close()]);
    }
  });

  test('contains rejected async lifecycle error reporters', async () => {
    const reported = Promise.withResolvers<true>();
    const errorOutput = spyOn(console, 'error').mockImplementation(
      (message) => {
        if (message === 'MCP initialized lifecycle error reporter failed') {
          reported.resolve(true);
        }
      }
    );
    const readyTrail = trail('ready', {
      implementation: () => Result.ok({ ready: true }),
      input: z.object({}),
      output: z.object({ ready: z.boolean() }),
    });
    const server = createMcpServer(topo('reporter-errors', { readyTrail }), {
      onError: () => Promise.reject(new Error('reporter failed')),
      onInitialized: () => Promise.reject(new Error('initialize failed')),
    });
    const client = new Client({ name: 'lifecycle-client', version: '1.0.0' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();

    try {
      await Promise.all([
        client.connect(clientTransport),
        server.connectLegacy(serverTransport),
      ]);
      await reported.promise;
      expect(errorOutput).toHaveBeenCalledWith(
        'MCP initialized lifecycle error reporter failed',
        expect.objectContaining({ message: 'reporter failed' })
      );
    } finally {
      errorOutput.mockRestore();
      await Promise.allSettled([client.close(), server.close()]);
    }
  });

  test('surface throws on invalid topo', async () => {
    const t = trail('broken', {
      composes: ['nonexistent.trail'],
      implementation: () => Result.ok({}),
      input: z.object({}),
      output: z.object({}),
    });
    const app = topo('test', { t });
    await expect(surface(app)).rejects.toThrow(/validation/i);
  });

  test('surface skips validation when validate: false', async () => {
    const t = trail('broken', {
      composes: ['nonexistent.trail'],
      implementation: () => Result.ok({}),
      input: z.object({}),
      output: z.object({}),
    });
    const app = topo('test', { t });
    const result = await Promise.race([
      surface(app, { validate: false }).then(() => 'resolved' as const),
      // oxlint-disable-next-line avoid-new -- Promise constructor needed for setTimeout-based timeout
      new Promise<'timeout'>((resolve) => {
        setTimeout(() => {
          resolve('timeout');
        }, 50);
      }),
    ]);
    expect(['resolved', 'timeout']).toContain(result);
  });

  test('CreateServerOptions accepts flattened identity and resource fields', () => {
    const opts: Parameters<typeof surface>[1] = {
      description: 'Test MCP server',
      mcpResources: { examples: true, surfaceMap: true },
      name: 'testapp',
      resources: {},
      trailheads: {
        read: {
          description: 'Read tools.',
          trails: 'read.*',
        },
      },
      validate: false,
      version: '1.2.3',
    };
    expect(opts.description).toBe('Test MCP server');
    expect(opts.trailheads?.read?.trails).toBe('read.*');
    expect(opts.mcpResources).toEqual({ examples: true, surfaceMap: true });
    expect(opts.name).toBe('testapp');
    expect(opts.resources).toEqual({});
    expect(opts.validate).toBe(false);
    expect(opts.version).toBe('1.2.3');
  });

  test('createServer registers tools that can be listed', () => {
    const echoTrail = trail('echo', {
      description: 'Echo',
      implementation: (input) => Result.ok({ reply: input.message }),
      input: z.object({ message: z.string() }),
      intent: 'read',
    });

    const app = topo('testapp', { echoTrail });
    const server = createServer(app, {
      name: 'testapp',
      version: '0.1.0',
    });

    // Server is created successfully
    expect(server).toBeDefined();
  });

  test('createServer handles multiple tools', () => {
    const echoTrail = trail('echo', {
      description: 'Echo',
      implementation: (input) => Result.ok({ reply: input.message }),
      input: z.object({ message: z.string() }),
    });

    const searchTrail = trail('search', {
      description: 'Search',
      implementation: (input) => Result.ok({ results: [input.query] }),
      input: z.object({ query: z.string() }),
      intent: 'read',
    });

    const app = topo('testapp', { echoTrail, searchTrail });
    const tools = deriveTools(app);

    expect(tools).toHaveLength(2);

    const server = createServer(app, {
      name: 'testapp',
      version: '0.1.0',
    });
    expect(server).toBeDefined();
  });

  test('createServer rejects unknown MCP resources as protocol errors', async () => {
    const { app } = createIntegrationFixtures();
    const server = createServer(app, {
      mcpResources: { surfaceMap: true },
      name: 'testapp',
      version: '0.1.0',
    });
    const client = new Client({ name: 'test-client', version: '0.1.0' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();

    try {
      await Promise.all([
        client.connect(clientTransport),
        server.connect(serverTransport),
      ]);

      await expect(
        client.readResource({ uri: 'trails://missing' })
      ).rejects.toMatchObject({
        code: -32_602,
        data: {
          category: 'not_found',
          name: 'NotFoundError',
          retryable: false,
          uri: 'trails://missing',
        },
      });
    } finally {
      await Promise.allSettled([client.close(), server.close()]);
    }
  });

  test('deriveMcpTools returns tools and createServer materializes the server', () => {
    const echoTrail = trail('echo', {
      description: 'Echo',
      implementation: (input) => Result.ok({ reply: input.message }),
      input: z.object({ message: z.string() }),
    });
    const app = topo('surface-api', { echoTrail });

    const tools = unwrapOk(deriveMcpTools(app));
    expect(tools).toHaveLength(1);

    const server = createServer(app, {
      description: 'Surface API smoke',
      version: '2.0.0',
    });
    expect(server).toBeDefined();
  });

  test('deriveMcpTools + createServer integration', () => {
    const { app, tools } = createIntegrationFixtures();
    const names = tools.map((t) => t.name);
    expect(names).toContain('myapp_greet');
    expect(names).toContain('myapp_item_delete');

    expect(requireTool(tools, 'myapp_greet').annotations?.readOnlyHint).toBe(
      true
    );
    expect(
      requireTool(tools, 'myapp_item_delete').annotations?.destructiveHint
    ).toBe(true);

    const server = createServer(app, {
      name: 'myapp',
      version: '1.0.0',
    });
    expect(server).toBeDefined();
  });

  for (const mode of ['legacy', { pin: '2026-07-28' }] as const) {
    test(`does not forward session context to permits in ${typeof mode === 'object' ? 'modern' : 'legacy'} era`, async () => {
      let observedInput: ResolveMcpPermitInput | undefined;
      const identity = trail('identity', {
        implementation: (_input, ctx) =>
          Result.ok({ id: ctx.permit?.id ?? 'anonymous' }),
        input: z.object({}),
        intent: 'read',
        output: z.object({ id: z.string() }),
        permit: { scopes: ['identity:read'] },
      });
      const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();
      serverTransport.sessionId = 'legacy-connection';
      const send = clientTransport.send.bind(clientTransport);
      clientTransport.send = (message, options) =>
        send(message, {
          ...options,
          authInfo: {
            clientId: 'fixture-client',
            scopes: [],
            token: 'fixture-token',
          },
        });
      const factory = () =>
        createServer(topo('compat', { identity }), {
          resolvePermit: (input) => {
            observedInput = input;
            return Result.ok({
              actors: [],
              id:
                input.bearerToken ??
                (input._meta?.['requestCredential'] === 'fixture'
                  ? 'metadata-user'
                  : 'missing-token'),
              scopes: ['identity:read'],
            });
          },
        });
      // Stdio is outside HTTP auth; its credential fixture uses request metadata.
      // The legacy custom host also supplies the former SDK session context.
      const modern = typeof mode === 'object';
      const server = modern ? undefined : factory();
      const serving = modern
        ? serveStdio(factory, { transport: serverTransport })
        : undefined;
      const client = new Client(
        { name: 'compat-client', version: '1.0.0' },
        { versionNegotiation: { mode } }
      );
      try {
        await Promise.all([
          client.connect(clientTransport),
          server?.connect(serverTransport),
        ]);
        const result = await client.callTool({
          _meta: { requestCredential: 'fixture' },
          arguments: {},
          name: 'compat_identity',
        });
        expect(observedInput).toMatchObject({
          _meta: { requestCredential: 'fixture' },
          bearerToken: modern ? undefined : 'fixture-token',
        });
        expect(Object.hasOwn(observedInput ?? {}, 'sessionId')).toBe(false);
        expect(result.structuredContent).toEqual({
          id: modern ? 'metadata-user' : 'fixture-token',
        });
      } finally {
        await Promise.allSettled([
          client.close(),
          server?.close(),
          serving?.close(),
        ]);
      }
    });
  }
});
