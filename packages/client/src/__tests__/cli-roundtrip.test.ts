import { expect, test } from 'bun:test';
import { Result, topo, trail, ValidationError } from '@ontrails/core';
import { createFetchHandler } from '@ontrails/http';
import {
  deriveTopoGraph,
  deriveTopoGraphHash,
  TRAILS_LOCK_SCHEMA_VERSION,
} from '@ontrails/topography';
import { z } from 'zod';

import { deriveRemoteCliCommands } from '../cli.js';
import { deriveClientContract } from '../generate.js';
import { fetchTransport } from '../index.js';

const inventory = (changed: boolean) => {
  const seen: unknown[] = [];
  const requests: string[] = [];
  const input = z.object({
    limit: z.number().int().min(1).max(50).default(20),
  });
  const list = trail('agent.list', {
    implementation: (values) => {
      seen.push(values);
      return Result.ok({ agents: [] });
    },
    input: changed
      ? input.extend({
          requestLabel: z.string().min(1).describe('Audit label'),
        })
      : input,
    intent: 'read',
    output: z.object({ agents: z.array(z.string()) }),
    permit: { scopes: ['inspect:read'] },
  });
  const graph = topo('inventory', { list });
  const topoGraph = deriveTopoGraph(graph);
  const contract = deriveClientContract({
    scope: { app: graph.name },
    summary: { entities: 0, resources: 0, signals: 0, trails: 1 },
    topoGraph,
    topoGraphHash: deriveTopoGraphHash(topoGraph),
    version: TRAILS_LOCK_SCHEMA_VERSION,
  }).unwrap();
  const handler = createFetchHandler(graph, {
    basePath: '/inspection',
    resolvePermit: ({ bearerToken }) =>
      Result.ok({
        actors: [],
        id: 'operator',
        scopes: bearerToken === 'reader' ? ['inspect:read'] : [],
      }),
  });
  const command = (caller: string) => {
    const [bound] = deriveRemoteCliCommands({
      contract,
      transport: fetchTransport({
        baseUrl: 'https://example.test/inspection',
        credential: () => caller,
        fetch: async (url, init) => {
          requests.push(`${init.method} ${url.pathname}${url.search}`);
          return handler(new Request(url, init));
        },
      }),
    }).unwrap();
    if (!bound) {
      throw new Error('Expected agent.list');
    }
    return bound;
  };
  return { command, requests, seen };
};

test('one declaration edit changes the argument, help and query without changing the binding', async () => {
  const before = inventory(false);
  const original = before.command('reader');
  expect(original.args).toHaveLength(0);
  expect(original.flags.map((flag) => flag.name)).not.toContain(
    'request-label'
  );
  const page = await original.execute({}, {});
  expect(page.unwrap()).toEqual({ agents: [] });
  expect(before.requests).toEqual(['GET /inspection/agent/list']);
  expect(before.seen).toEqual([{ limit: 20 }]);

  const after = inventory(true);
  const updated = after.command('reader');
  expect(updated.args[0]).toMatchObject({
    description: 'Audit label',
    name: 'requestLabel',
  });
  expect(updated.flags).toContainEqual(
    expect.objectContaining({
      description: 'Audit label',
      name: 'request-label',
      required: true,
    })
  );
  const missing = await updated.execute({}, { limit: 2 });
  expect(missing.isErr() && missing.error).toBeInstanceOf(ValidationError);
  expect(after.requests).toHaveLength(0);
  for (const result of [
    await updated.execute({ requestLabel: 'alpha' }, { limit: 2 }),
    await updated.execute({}, { limit: 2, 'request-label': 'beta' }),
  ]) {
    expect(result.unwrap()).toEqual({ agents: [] });
  }
  expect(after.requests).toEqual([
    'GET /inspection/agent/list?limit=2&requestLabel=alpha',
    'GET /inspection/agent/list?limit=2&requestLabel=beta',
  ]);
  expect(after.seen).toEqual([
    { limit: 2, requestLabel: 'alpha' },
    { limit: 2, requestLabel: 'beta' },
  ]);

  const denied = await after
    .command('visitor')
    .execute({ requestLabel: 'gamma' }, {});
  expect(denied.isErr() && denied.error).toMatchObject({
    category: 'permission',
    name: 'PermitError',
  });
  expect(after.requests.at(-1)).toBe(
    'GET /inspection/agent/list?requestLabel=gamma'
  );
  expect(after.seen).toHaveLength(2);
});
