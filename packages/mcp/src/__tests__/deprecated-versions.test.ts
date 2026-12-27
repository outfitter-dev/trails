import { describe, expect, test } from 'bun:test';

import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { deriveMcpTools, MCP_TOOL_DEPRECATION_META_KEY } from '../index.js';

const input = z.object({ name: z.string() });
const output = z.object({ message: z.string() });

const greet = trail('greet', {
  implementation: ({ name }) =>
    name === 'broken'
      ? Result.err(new Error('broken name'))
      : Result.ok({ message: `Hello, ${name}` }),
  input,
  output,
  permit: 'public',
  version: 3,
  versions: {
    1: {
      input: z.object({ name: z.string(), title: z.string().optional() }),
      output,
      status: {
        migration: ['Send the full name.'],
        note: 'Shorter greetings.',
        owner: 'internal-team',
        state: 'deprecated',
        successor: 3,
      },
      transpose: {
        input: ({ input: value }) => value,
        output: ({ output: value }) => value,
      },
    },
    2: {
      input: z.object({ name: z.string(), suffix: z.string().optional() }),
      output,
      transpose: {
        input: ({ input: value }) => value,
        output: ({ output: value }) => value,
      },
    },
  },
});

const [tool] = deriveMcpTools(topo('versions', { greet })).unwrap();
if (tool === undefined) {
  throw new Error('Expected one tool');
}
const call = (args: Record<string, unknown>) => tool.handler(args, {});

describe('deprecated trail versions', () => {
  test('the argument names the live versions', () => {
    expect(tool.inputSchema).toMatchObject({
      properties: {
        trailVersion: {
          description:
            'Trail version to run, as a number or marker prefix. Live versions: 3 (current, used when omitted), 2, 1 (deprecated, use 3).',
        },
      },
    });
  });

  test.each([
    ['a result', 'Ada'],
    ['a failure', 'broken'],
  ])('%s names the version and its recorded guidance', async (_, name) => {
    const result = await call({ name, trailVersion: '1' });

    expect(result).toMatchObject({
      _meta: { [MCP_TOOL_DEPRECATION_META_KEY]: { version: 1 } },
    });
    // Fields that the author added to the status stay on the server.
    expect(result?._meta?.[MCP_TOOL_DEPRECATION_META_KEY]).toEqual({
      migration: ['Send the full name.'],
      note: 'Shorter greetings.',
      successor: 3,
      version: 1,
    });
  });

  test('a refused dryRun value still names the version', async () => {
    const result = await call({ dryRun: 'true', name: 'Ada', trailVersion: 1 });

    expect(result).toMatchObject({
      _meta: { [MCP_TOOL_DEPRECATION_META_KEY]: { version: 1 } },
      isError: true,
    });
  });

  test.each([undefined, '3', '2', '9'])(
    'version %s carries no deprecation',
    async (trailVersion) => {
      const result = await call({ name: 'Ada', trailVersion });

      expect(result?._meta?.[MCP_TOOL_DEPRECATION_META_KEY]).toBeUndefined();
    }
  );
});
