import { expect, test } from 'bun:test';
import {
  LAYER_INPUTS_KEY,
  Result,
  topo,
  trail,
  ValidationError,
} from '@ontrails/core';
import type { Layer } from '@ontrails/core';
import { createFetchHandler } from '@ontrails/http';
import { surface as serveRpc } from '@ontrails/rpc/websocket';
import {
  deriveTopoGraph,
  deriveTopoGraphHash,
  TRAILS_LOCK_SCHEMA_VERSION,
} from '@ontrails/topography';
import { z } from 'zod';

import { deriveClientContract } from '../generate.js';
import { createClient, fetchTransport, webSocketTransport } from '../index.js';

test('an oversized HTTP request retains the host validation limit and status', async () => {
  const create = trail('widget.create', {
    implementation: (input) => Result.ok(input),
    input: z.object({ name: z.string() }),
    intent: 'write',
    output: z.object({ name: z.string() }),
    permit: 'public',
  });
  const handler = createFetchHandler(topo('widgets', { create }), {
    maxJsonBodyBytes: 8,
  });
  const transport = fetchTransport({
    baseUrl: 'https://widgets.example',
    fetch: (url, init) => handler(new Request(url, init)),
  });
  const result = await transport.call({
    input: { name: 'too large' },
    trail: {
      http: { inputSource: 'body', method: 'POST', path: '/widget/create' },
      id: 'widget.create',
      input: {},
      intent: 'write',
      jsonRpc: true,
      output: {},
    },
  });

  expect(result.isErr() && result.error).toBeInstanceOf(ValidationError);
  expect(result.isErr() && result.error.message).toBe(
    'JSON request body exceeds 8 bytes'
  );
  expect(result.isErr() && result.error.context?.['remote']).toMatchObject({
    category: 'validation',
    code: 413,
    surface: 'http',
  });
});

test('one lock routes colliding trail and layer fields through both live surfaces', async () => {
  const captured: unknown[] = [];
  const pagination: Layer = {
    input: z.object({ limit: z.number() }),
    name: 'pagination',
    wrap: (_trail, next) => async (input, context) => {
      captured.push(context.extensions?.[LAYER_INPUTS_KEY]);
      return next(input, context);
    },
  };
  const list = trail('widget.list', {
    implementation: (input) => Result.ok(input),
    input: z.object({ featured: z.boolean(), limit: z.string() }),
    intent: 'read',
    layers: [pagination],
    output: z.object({ featured: z.boolean(), limit: z.string() }),
    permit: 'public',
  });
  const graph = topo('widgets', { list });
  const topoGraph = deriveTopoGraph(graph);
  const contract = deriveClientContract({
    scope: { app: 'widgets' },
    summary: { entities: 0, resources: 0, signals: 0, trails: 1 },
    topoGraph,
    topoGraphHash: deriveTopoGraphHash(topoGraph),
    version: TRAILS_LOCK_SCHEMA_VERSION,
  }).unwrap();
  const rpc = await serveRpc(graph, { port: 0 });
  try {
    const http = Bun.serve({
      fetch: createFetchHandler(graph, { basePath: '/api' }),
      hostname: '127.0.0.1',
      port: 0,
    });
    try {
      for (const transport of [
        fetchTransport({ baseUrl: new URL('/api', http.url) }),
        webSocketTransport({ url: rpc.url }),
      ]) {
        const client = createClient({ contract, transport });
        const page = await client.call('widget.list', {
          featured: true,
          limit: 'own',
          paginationLimit: 3,
        });
        expect(page.unwrap()).toEqual({ featured: true, limit: 'own' });
      }
      expect(captured).toEqual([
        { pagination: { limit: 3 } },
        { pagination: { limit: 3 } },
      ]);
    } finally {
      await http.stop(true);
    }
  } finally {
    await rpc.close();
  }
});

test('a trail with no output value round-trips through both live surfaces', async () => {
  const touch = trail('widget.touch', {
    implementation: () => Result.ok(),
    input: z.object({}),
    intent: 'write',
    output: z.void(),
    permit: 'public',
  });
  const clear = trail('widget.clear', {
    implementation: () => Result.ok(),
    input: z.object({}),
    intent: 'write',
    output: z.undefined(),
    permit: 'public',
  });
  // Served with no value while the client's lock expects an object: the
  // client must still refuse the missing value.
  const show = trail('widget.show', {
    implementation: () => Result.ok(),
    input: z.object({}),
    intent: 'read',
    output: z.void(),
    permit: 'public',
  });
  const graph = topo('widgets', { clear, show, touch });
  const topoGraph = deriveTopoGraph(graph);
  const derived = deriveClientContract({
    scope: { app: 'widgets' },
    summary: { entities: 0, resources: 0, signals: 0, trails: 3 },
    topoGraph,
    topoGraphHash: deriveTopoGraphHash(topoGraph),
    version: TRAILS_LOCK_SCHEMA_VERSION,
  }).unwrap();
  const showContract = derived.trails['widget.show'];
  if (showContract === undefined) {
    throw new Error('expected widget.show in the contract');
  }
  const contract = {
    ...derived,
    trails: {
      ...derived.trails,
      'widget.show': {
        ...showContract,
        output: {
          properties: { name: { type: 'string' } },
          required: ['name'],
          type: 'object',
        },
      },
    },
  };
  const rpc = await serveRpc(graph, { port: 0 });
  try {
    const http = Bun.serve({
      fetch: createFetchHandler(graph, {}),
      hostname: '127.0.0.1',
      port: 0,
    });
    try {
      for (const transport of [
        fetchTransport({ baseUrl: http.url }),
        webSocketTransport({ url: rpc.url }),
      ]) {
        const client = createClient({ contract, transport });
        const touched = await client.call('widget.touch', {});
        expect(touched.isOk()).toBe(true);
        expect(touched.unwrap()).toBeUndefined();
        const cleared = await client.call('widget.clear', {});
        expect(cleared.isOk()).toBe(true);
        expect(cleared.unwrap()).toBeUndefined();
        const shown = await client.call('widget.show', {});
        expect(shown.isErr() && shown.error).toBeInstanceOf(ValidationError);
      }
    } finally {
      await http.stop(true);
    }
  } finally {
    await rpc.close();
  }
});
