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
  });
}
