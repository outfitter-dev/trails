import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { describe, expect, test } from 'bun:test';

import {
  LAYER_INPUTS_KEY,
  PermissionError,
  Result,
  topo,
  trail,
} from '@ontrails/core';
import type { Layer } from '@ontrails/core';
import { z } from 'zod';

import { parseGraphResourceUri } from '../graph-resources.js';
import type { McpGraphResourcesConfig } from '../graph-resources.js';
import { createServer } from '../surface.js';
import type { CreateServerOptions } from '../surface.js';

const config: McpGraphResourcesConfig = {
  input: (request) =>
    request.type === 'overview'
      ? { overview: true }
      : {
          id: request.id,
          include: request.include,
          kind: request.kind,
          view: request.view,
        },
  kinds: ['trail', 'version', 'resource'],
  trail: 'graph.read',
};

const read = trail('graph.read', {
  implementation: (input, ctx) =>
    Result.ok({ ...input, caller: ctx.permit?.id }),
  input: z.object({
    id: z.string().optional(),
    include: z.array(z.string()).readonly().optional(),
    kind: z.string().optional(),
    overview: z.boolean().optional(),
    view: z.string().optional(),
  }),
  intent: 'read',
  output: z.object({}).loose(),
  permit: { scopes: ['graph:read'] },
});

const write = trail('graph.write', {
  implementation: () => Result.ok({}),
  input: z.object({}),
  intent: 'write',
  output: z.object({}),
  permit: 'public',
});

const app = topo('graph-app', { read, write });

const resolvePermit: CreateServerOptions['resolvePermit'] = ({ _meta }) =>
  Result.ok(
    typeof _meta?.['caller'] === 'string'
      ? { actors: [], id: _meta['caller'], scopes: ['graph:read'] }
      : { actors: [], id: 'stranger', scopes: [] }
  );

const withClient = async (
  options: CreateServerOptions,
  exercise: (client: Client) => Promise<void>
) => {
  const server = createServer(app, {
    mcpResources: { graph: config },
    resolvePermit,
    ...options,
  });
  const client = new Client(
    { name: 'graph-resources-test', version: '1' },
    { versionNegotiation: { mode: 'legacy' } }
  );
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([
      client.connect(clientTransport),
      server.connect(serverTransport),
    ]);
    await exercise(client);
  } finally {
    await Promise.allSettled([client.close(), server.close()]);
  }
};

const parse = (uri: string) => parseGraphResourceUri(config, uri);

describe('graph resource URIs', () => {
  test('name one entry, a view and extra facts', () => {
    const plain = parse('trails://trail/tasks.create').unwrap();
    expect(plain.input).toEqual({
      id: 'tasks.create',
      include: [],
      kind: 'trail',
      view: 'describe',
    });
    expect(plain.resource).toMatchObject({
      trailId: 'tasks.create',
      uri: 'trails://trail/tasks.create',
    });

    const contract = parse(
      'trails://trail/tasks.create?include=examples,errors&view=contract'
    ).unwrap();
    expect(contract.input).toMatchObject({
      include: ['examples', 'errors'],
      view: 'contract',
    });
    expect(contract.resource.uri).toBe(
      'trails://trail/tasks.create?view=contract&include=examples,errors'
    );
  });

  test('tell an access policy which trail a version belongs to', () => {
    expect(
      parse('trails://version/tasks.create%402').unwrap().resource.trailId
    ).toBe('tasks.create');
    expect(
      parse('trails://resource/db.main').unwrap().resource.trailId
    ).toBeUndefined();
  });

  test.each([
    'trails://missing',
    'trails://secret/tasks.create',
    'trails://trail/',
    'trails://trail/a/b',
    'trails://trail/%69tems.read',
    'trails://trail/%ZZ',
    'trails://trail/tasks.create#fragment',
    'trails://graph/overview?view=contract',
    'skill://trail/tasks.create',
  ])('do not find %s', (uri) => {
    const parsed = parse(uri);
    expect(parsed.isErr() && parsed.error.name).toBe('NotFoundError');
  });

  test.each([
    'trails://trail/tasks.create?source=live',
    'trails://trail/tasks.create?view=list',
    'trails://trail/tasks.create?view=contract&view=describe',
  ])('refuse the query of %s', (uri) => {
    const parsed = parse(uri);
    expect(parsed.isErr() && parsed.error.name).toBe('ValidationError');
  });
});

describe('graph resource reads', () => {
  test('list the overview and advertise the rest as templates', async () => {
    await withClient({}, async (client) => {
      const { resources } = await client.listResources();
      expect(resources.map(({ uri }) => uri)).toEqual([
        'trails://surface-map',
        'trails://graph/overview',
      ]);
      const { resourceTemplates } = await client.listResourceTemplates();
      expect(resourceTemplates.map(({ uriTemplate }) => uriTemplate)).toEqual([
        'trails://trail/{id}{?view,include}',
        'trails://version/{id}{?view,include}',
        'trails://resource/{id}{?view,include}',
      ]);
    });
  });

  test('return what the tool returns for the same caller', async () => {
    const _meta = { caller: 'reader' };
    await withClient({}, async (client) => {
      const resource = await client.readResource({
        _meta,
        uri: 'trails://trail/tasks.create?view=contract',
      });
      const tool = await client.callTool({
        _meta,
        arguments: {
          id: 'tasks.create',
          include: [],
          kind: 'trail',
          view: 'contract',
        },
        name: 'graph_app_graph_read',
      });
      const [content] = resource.contents;
      expect(content).toMatchObject({
        mimeType: 'application/json',
        uri: 'trails://trail/tasks.create?view=contract',
      });
      expect(
        content !== undefined && 'text' in content && JSON.parse(content.text)
      ).toEqual(tool.structuredContent);
      expect(tool.structuredContent).toMatchObject({ caller: 'reader' });
    });
  });

  test('apply the permit of the trail and the layers of the surface', async () => {
    const refuseSecret: Layer = {
      name: 'refuse-secret',
      wrap: (_trail, implementation) => (input, ctx) =>
        JSON.stringify(input).includes('secret')
          ? Result.err(new PermissionError('Not this one'))
          : implementation(input, ctx),
    };
    await withClient({ layers: [refuseSecret] }, async (client) => {
      await expect(
        client.readResource({ uri: 'trails://trail/tasks.create' })
      ).rejects.toMatchObject({ data: { category: 'permission' } });
      await expect(
        client.readResource({
          _meta: { caller: 'reader' },
          uri: 'trails://trail/secret',
        })
      ).rejects.toMatchObject({ data: { category: 'permission' } });
    });
  });

  test('hand a typed layer its input the way the tool does', async () => {
    const seen: unknown[] = [];
    const tenancy: Layer = {
      input: z.object({ tenantId: z.string() }),
      name: 'tenancy',
      wrap: (_trail, implementation) => (input, ctx) => {
        seen.push(ctx.extensions?.[LAYER_INPUTS_KEY]);
        return implementation(input, ctx);
      },
    };
    const input = { id: 'tasks.create', kind: 'trail', tenantId: 'acme' };
    await withClient(
      {
        layers: [tenancy],
        mcpResources: { graph: { ...config, input: () => input } },
      },
      async (client) => {
        const _meta = { caller: 'reader' };
        await client.callTool({
          _meta,
          arguments: input,
          name: 'graph_app_graph_read',
        });
        await client.readResource({
          _meta,
          uri: 'trails://trail/tasks.create',
        });
      }
    );
    expect(seen).toEqual([
      { tenancy: { tenantId: 'acme' } },
      { tenancy: { tenantId: 'acme' } },
    ]);
  });

  test('ask the access policy before the trail runs', async () => {
    const seen: string[] = [];
    await withClient(
      {
        authorizeResourceRead: ({ resource }) => {
          seen.push(`${resource.trailId} ${resource.uri}`);
          return Result.err(new PermissionError('Private'));
        },
      },
      async (client) => {
        await expect(
          client.readResource({
            _meta: { caller: 'reader' },
            uri: 'trails://trail/tasks.create?view=describe',
          })
        ).rejects.toMatchObject({ data: { category: 'permission' } });
        expect(seen).toEqual(['tasks.create trails://trail/tasks.create']);
      }
    );
  });
});

describe('graph resource setup', () => {
  const create = (graph: McpGraphResourcesConfig, exclude: string[] = []) =>
    createServer(app, { exclude, mcpResources: { graph }, resolvePermit });

  test('needs a trail that this server offers as a tool', () => {
    expect(() => create(config, ['graph.read'])).toThrow(
      'does not offer as a tool'
    );
    expect(() => create({ ...config, trail: 'graph.missing' })).toThrow(
      'does not offer as a tool'
    );
  });

  test('needs a trail that only reads', () => {
    expect(() => create({ ...config, trail: 'graph.write' })).toThrow(
      "does not declare intent: 'read'"
    );
  });
});
