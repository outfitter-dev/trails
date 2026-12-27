import { Result, surfaceOverlay, topo, trail } from '@ontrails/core';
import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { isJSONRPCResultResponse } from '@modelcontextprotocol/server';
import type { JSONRPCResultResponse } from '@modelcontextprotocol/server';
import { describe, expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

import { deriveMcpTools } from '../index.js';
import { createFetchHandler } from '../fetch.js';
import {
  outputApp,
  outputCases,
  outputOptions,
} from './fixtures/output-app.js';

const openStdio = () => ({
  close: () => Promise.resolve(),
  transport: new StdioClientTransport({
    args: [fileURLToPath(new URL('fixtures/output-stdio.ts', import.meta.url))],
    command: process.execPath,
  }),
});

const openHttp = (
  app: Parameters<typeof createFetchHandler>[0] = outputApp,
  options: Parameters<typeof createFetchHandler>[1] = outputOptions
) => {
  const handler = createFetchHandler(app, options);
  const server = Bun.serve({
    fetch: handler.fetch,
    hostname: '127.0.0.1',
    port: 0,
  });
  return {
    close: async () => {
      try {
        await handler.close();
      } finally {
        server.stop(true);
      }
    },
    transport: new StreamableHTTPClientTransport(new URL('/mcp', server.url)),
  };
};

describe('MCP negotiated output contract', () => {
  for (const [surface, open] of [
    ['stdio', openStdio],
    ['HTTP', () => openHttp()],
  ] as const) {
    for (const mode of ['legacy', { pin: '2026-07-28' }] as const) {
      const modern = typeof mode === 'object';
      test(`${surface} serves matching schemas and values in the ${modern ? 'modern' : 'legacy'} era`, async () => {
        const { transport, close } = open();
        const client = new Client(
          { name: 'contract-consumer', version: '1' },
          { versionNegotiation: { mode } }
        );
        try {
          await client.connect(transport);
          expect(client.getNegotiatedProtocolVersion()).toBe(
            modern ? '2026-07-28' : '2025-11-25'
          );
          const responses: JSONRPCResultResponse[] = [];
          const receive = transport.onmessage;
          // oxlint-disable-next-line unicorn/prefer-add-event-listener -- SDK Transport exposes onmessage, not EventTarget.
          transport.onmessage = (message) => {
            if (isJSONRPCResultResponse(message)) {
              responses.push(message);
            }
            receive?.(message);
          };

          const { tools } = await client.listTools();
          const schemas = new Map(
            tools.map((tool) => [tool.name, tool.outputSchema])
          );
          const group = 'output_shapes';
          expect(schemas.get(group)).toMatchObject({
            properties: {
              output: {
                anyOf: expect.arrayContaining([
                  modern
                    ? { type: 'string' }
                    : {
                        properties: { data: { type: 'string' } },
                        required: ['data'],
                        type: 'object',
                      },
                ]),
              },
            },
            type: 'object',
          });

          for (const { id, type, value } of outputCases) {
            const name = `direct_${id}`;
            const rawSchema =
              type === undefined
                ? {
                    anyOf: expect.arrayContaining([
                      { type: 'string' },
                      expect.objectContaining({ type: 'object' }),
                    ]),
                  }
                : { type };
            const wraps = !modern && type !== 'object';
            const advertised = wraps
              ? {
                  properties: { data: expect.objectContaining(rawSchema) },
                  required: ['data'],
                  type: 'object',
                }
              : rawSchema;
            expect(schemas.get(name)).toMatchObject(advertised);
            const expected = wraps ? { data: value } : value;
            const result = await client.callTool({ name });
            expect(result.structuredContent).toEqual(expected);
            expect(responses.at(-1)?.result).toMatchObject({
              structuredContent: expected,
            });
            const trailId = `shape.${id}`;
            const grouped = await client.callTool({
              arguments: { input: {}, trail: trailId },
              name: group,
            });
            expect(grouped.structuredContent).toEqual({
              output: expected,
              trail: trailId,
            });
          }

          expect(schemas.get('direct_implicit')).toBeUndefined();
          const implicit = await client.callTool({ name: 'direct_implicit' });
          expect(implicit.structuredContent).toBeUndefined();
          expect(implicit.content).toEqual([{ text: '[1,2]', type: 'text' }]);
          const groupedImplicit = await client.callTool({
            arguments: { input: {}, trail: 'shape.implicit' },
            name: group,
          });
          expect(groupedImplicit.structuredContent).toEqual({
            output: [1, 2],
            trail: 'shape.implicit',
          });

          const missing = await client.callTool({ name: 'direct_missing' });
          expect(missing.isError).toBe(true);
          expect(missing.structuredContent).toBeUndefined();
          expect(missing._meta?.['ontrails/error']).toMatchObject({
            code: -32_001,
          });
          const groupedMissing = await client.callTool({
            arguments: { input: {}, trail: 'shape.missing' },
            name: group,
          });
          expect(groupedMissing).toEqual(missing);

          const map = await client.readResource({
            uri: 'trails://surface-map',
          });
          const [content] = map.contents;
          if (content === undefined || !('text' in content)) {
            throw new Error('Expected JSON surface map');
          }
          expect(JSON.parse(content.text)).toMatchObject({
            tools: tools.map(({ name, outputSchema }) =>
              outputSchema === undefined ? { name } : { name, outputSchema }
            ),
          });
          const repeat = await client.listTools();
          expect(repeat.tools).toEqual(tools);
          expect(responses.length).toBeGreaterThan(outputCases.length * 2);
          for (const response of responses) {
            expect(response.result['resultType']).toBe(
              modern ? 'complete' : undefined
            );
          }
        } finally {
          await Promise.allSettled([client.close(), close()]);
        }
      });
    }
  }

  test('standalone derivation retains the legacy tool shape', async () => {
    const result = deriveMcpTools(outputApp, outputOptions);
    if (result.isErr()) {
      throw result.error;
    }
    const tool = result.value.find(({ name }) => name === 'direct_mixedobject');
    expect(tool?.outputSchema).toMatchObject({
      properties: { data: { anyOf: expect.any(Array) } },
      type: 'object',
    });
    const call = await tool?.handler({}, {});
    expect(call?.structuredContent).toEqual({
      data: { data: 'branch' },
    });
  });

  test('standalone tool schemas can be customized independently of aliases', () => {
    const result = deriveMcpTools(outputApp, {
      overlays: [
        surfaceOverlay({
          mcp: { first: 'shape.text', second: 'shape.text' },
        }),
      ],
    });
    if (result.isErr()) {
      throw result.error;
    }
    const first = result.value.find(({ name }) => name === 'first');
    const others = result.value.filter(
      ({ name, trailId }) => trailId === 'shape.text' && name !== 'first'
    );
    if (first?.outputSchema === undefined) {
      throw new Error('Expected a schema on the first alias');
    }
    expect(others).toHaveLength(2);
    const before = others.map(({ inputSchema, outputSchema }) =>
      structuredClone({ inputSchema, outputSchema })
    );
    first.inputSchema['title'] = 'custom input';
    first.outputSchema['properties'] = { custom: { type: 'string' } };
    expect(
      others.map(({ inputSchema, outputSchema }) => ({
        inputSchema,
        outputSchema,
      }))
    ).toEqual(before);
  });
});

describe('output schemas of a versioned trail', () => {
  const tags = trail('tags.list', {
    implementation: () => Result.ok({ names: ['a', 'b'] }),
    input: z.object({}),
    output: z.object({ names: z.array(z.string()) }),
    permit: 'public',
    version: 3,
    versions: {
      1: {
        implementation: () => Result.ok(['a', 'b']),
        input: z.object({}),
        output: z.array(z.string()),
      },
      2: {
        implementation: () => Result.ok({ count: 2 }),
        input: z.object({}),
        output: z.object({ count: z.number() }),
      },
    },
  });
  const app = topo('versions', { tags });

  for (const mode of ['legacy', { pin: '2026-07-28' }] as const) {
    const modern = typeof mode === 'object';
    test(`a ${modern ? 'modern' : 'legacy'} client accepts the output of each version`, async () => {
      const { transport, close } = openHttp(app, {
        trailheads: { grouped: { description: 'Tags', trails: 'tags.*' } },
      });
      const client = new Client(
        { name: 'version-consumer', version: '1' },
        { versionNegotiation: { mode } }
      );
      try {
        await client.connect(transport);
        // The client checks later results against the schemas it lists here.
        const { tools } = await client.listTools();
        const [tool] = tools;
        const old = ['a', 'b'];
        const cases = [
          [{}, { names: old }],
          [{ trailVersion: '2' }, { count: 2 }],
          [{ trailVersion: '1' }, modern ? old : { data: old }],
        ] as const;
        for (const [input, expected] of cases) {
          const result = await client.callTool({
            arguments: { input, trail: 'tags.list' },
            name: tool?.name ?? '',
          });
          expect(result.structuredContent).toEqual({
            output: expected,
            trail: 'tags.list',
          });
        }
      } finally {
        await client.close();
        await close();
      }
    });

    test(`a ${modern ? 'modern' : 'legacy'} client accepts each version from a direct tool`, async () => {
      const { transport, close } = openHttp(app, {});
      const client = new Client(
        { name: 'version-consumer', version: '1' },
        { versionNegotiation: { mode } }
      );
      try {
        await client.connect(transport);
        const { tools } = await client.listTools();
        expect(tools[0]?.outputSchema?.['anyOf']).toHaveLength(3);
        const name = tools[0]?.name ?? '';
        const current = await client.callTool({ name });
        const second = await client.callTool({
          arguments: { trailVersion: '2' },
          name,
        });
        const first = await client.callTool({
          arguments: { trailVersion: '1' },
          name,
        });
        expect(current.structuredContent).toEqual({ names: ['a', 'b'] });
        expect(second.structuredContent).toEqual({ count: 2 });
        expect(first.structuredContent).toEqual(
          modern ? ['a', 'b'] : { data: ['a', 'b'] }
        );
      } finally {
        await client.close();
        await close();
      }
    });
  }

  test('versions with the same output share one plain schema', () => {
    const output = z.object({ ok: z.boolean() });
    const same = trail('same.output', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      output,
      permit: 'public',
      version: 2,
      versions: {
        1: {
          implementation: () => Result.ok({ ok: true }),
          input: z.object({ legacy: z.string() }),
          output,
        },
      },
    });
    const tools = deriveMcpTools(topo('same', { same }));
    expect(tools.unwrap()[0]?.outputSchema).toMatchObject({
      properties: { ok: { type: 'boolean' } },
      type: 'object',
    });
    expect(tools.unwrap()[0]?.outputSchema).not.toHaveProperty('anyOf');
  });
});
