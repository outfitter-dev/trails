import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { describe, expect, test } from 'bun:test';
import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { createFetchHandler } from '../fetch.js';

for (const mode of ['legacy', { pin: '2026-07-28' }] as const) {
  describe(`input constraints in ${typeof mode === 'object' ? 'modern' : 'legacy'} discovery`, () => {
    test('advertises enforced constraints through tools/list', async () => {
      let invocations = 0;
      let seenUrl: string | undefined;
      const input = z.object({
        code: z
          .string()
          .min(3)
          .max(8)
          .regex(/^[a-z]+$/),
        count: z.number().int().min(1).max(10),
        ratio: z.number().gt(0).lt(1).multipleOf(0.1),
        tags: z.array(z.string().min(2)).min(1).max(3),
        url: z.url(),
      });
      const app = topo('constraints', {
        check: trail('check', {
          implementation: (value) => {
            invocations += 1;
            seenUrl = value.url;
            return Result.ok({ ok: true });
          },
          input,
          output: z.object({ ok: z.boolean() }),
          permit: 'public',
        }),
      });
      const handler = createFetchHandler(app);
      const client = new Client(
        { name: 'constraints-test', version: '1' },
        { versionNegotiation: { mode } }
      );
      try {
        await client.connect(
          new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
            fetch: (request, init) => handler.fetch(new Request(request, init)),
          })
        );
        const listed = await client.listTools();
        expect(listed.tools).toHaveLength(1);
        expect(listed.tools[0]?.inputSchema).toMatchObject({
          properties: {
            code: { maxLength: 8, minLength: 3, pattern: '^[a-z]+$' },
            count: { maximum: 10, minimum: 1, type: 'integer' },
            ratio: {
              exclusiveMaximum: 1,
              exclusiveMinimum: 0,
              multipleOf: 0.1,
            },
            tags: { items: { minLength: 2 }, maxItems: 3, minItems: 1 },
          },
        });
        const properties = listed.tools[0]?.inputSchema['properties'] as
          | Record<string, unknown>
          | undefined;
        expect(properties?.['url']).toEqual({ type: 'string' });
        const valid = {
          code: 'abc',
          count: 2,
          ratio: 0.5,
          tags: ['ok'],
          url: 'https://例え.テスト/路径',
        };
        const success = await client.callTool({
          arguments: valid,
          name: 'constraints_check',
        });
        expect(success.isError).not.toBe(true);
        expect(invocations).toBe(1);
        expect(seenUrl).toBe(valid.url);
        for (const invalid of [
          { ...valid, code: 'A' },
          { ...valid, count: 11 },
          { ...valid, ratio: 0 },
          { ...valid, tags: [] },
        ]) {
          const denied = await client.callTool({
            arguments: invalid,
            name: 'constraints_check',
          });
          expect(denied.isError).toBe(true);
        }
        expect(invocations).toBe(1);
      } finally {
        await Promise.allSettled([client.close(), handler.close()]);
      }
    });

    test('advertises raw checks before ordered overwrites', async () => {
      let invocations = 0;
      const app = topo('ordered', {
        normalize: trail('normalize', {
          implementation: (value) => {
            invocations += 1;
            return Result.ok(value);
          },
          input: z.object({
            items: z
              .array(z.string().min(1))
              .min(1)
              .overwrite((items) => items.slice(0, 1))
              .max(1),
            lowercase: z
              .string()
              .regex(/^[A-Za-z]+$/)
              .min(2)
              .toLowerCase()
              .regex(/^[a-z]+$/),
            magnitude: z.number().min(-10).max(10).overwrite(Math.abs).min(0),
            trimmed: z.string().max(10).trim().max(3),
          }),
          output: z.object({
            items: z.array(z.string()),
            lowercase: z.string(),
            magnitude: z.number(),
            trimmed: z.string(),
          }),
          permit: 'public',
        }),
      });
      const handler = createFetchHandler(app);
      const client = new Client(
        { name: 'ordered-test', version: '1' },
        { versionNegotiation: { mode } }
      );
      try {
        await client.connect(
          new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
            fetch: (request, init) => handler.fetch(new Request(request, init)),
          })
        );
        const listed = await client.listTools();
        expect(listed.tools[0]?.inputSchema['properties']).toEqual({
          items: {
            items: { minLength: 1, type: 'string' },
            minItems: 1,
            type: 'array',
          },
          lowercase: { minLength: 2, pattern: '^[A-Za-z]+$', type: 'string' },
          magnitude: { maximum: 10, minimum: -10, type: 'number' },
          trimmed: { maxLength: 10, type: 'string' },
        });
        const valid = {
          items: ['one', 'two'],
          lowercase: 'HELLO',
          magnitude: -4,
          trimmed: '  abc  ',
        };
        const success = await client.callTool({
          arguments: valid,
          name: 'ordered_normalize',
        });
        expect(success.isError).not.toBe(true);
        expect(success.structuredContent).toEqual({
          items: ['one'],
          lowercase: 'hello',
          magnitude: 4,
          trimmed: 'abc',
        });
        for (const invalid of [
          { ...valid, trimmed: '           abc' },
          { ...valid, lowercase: 'NOT-LETTERS' },
          { ...valid, magnitude: -11 },
          { ...valid, items: ['one', ''] },
        ]) {
          const denied = await client.callTool({
            arguments: invalid,
            name: 'ordered_normalize',
          });
          expect(denied.isError).toBe(true);
        }
        expect(invocations).toBe(1);
      } finally {
        await Promise.allSettled([client.close(), handler.close()]);
      }
    });
  });
}
