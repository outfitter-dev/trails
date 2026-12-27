import { describe, expect, test } from 'bun:test';

import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { createFetchHandler } from '../fetch.js';
import { HTTP_DEPRECATED_HEADER } from '../index.js';
import { deriveOpenApiSpec } from '../openapi.js';

const output = z.object({ message: z.string() });

const greet = trail('greet', {
  implementation: ({ name }) =>
    name === 'broken'
      ? Result.err(new Error('broken name'))
      : Result.ok({ message: `Hello, ${name}` }),
  input: z.object({ name: z.string() }),
  intent: 'read',
  output,
  permit: 'public',
  version: 4,
  versions: {
    1: {
      input: z.object({ name: z.string(), title: z.string().optional() }),
      output,
      status: { note: 'retired soon', state: 'deprecated' },
      transpose: {
        input: ({ input }) => input,
        output: ({ output: value }) => value,
      },
    },
    2: {
      input: z.object({ name: z.string(), suffix: z.string().optional() }),
      output,
      status: { state: 'deprecated', successor: 4 },
      transpose: {
        input: ({ input }) => input,
        output: ({ output: value }) => value,
      },
    },
    3: {
      input: z.object({ name: z.string(), prefix: z.string().optional() }),
      output,
      transpose: {
        input: ({ input }) => input,
        output: ({ output: value }) => value,
      },
    },
  },
});

const plain = trail('plain', {
  implementation: () => Result.ok({ message: 'hi' }),
  input: z.object({}),
  intent: 'read',
  output,
  permit: 'public',
});

const save = trail('save', {
  implementation: () => Result.ok({ message: 'saved' }),
  input: z.object({ name: z.string() }),
  intent: 'write',
  output,
  permit: 'public',
  version: 3,
  versions: {
    1: {
      input: z.object({ name: z.string(), title: z.string().optional() }),
      output,
      status: { state: 'deprecated', successor: 2 },
      transpose: {
        input: ({ input }) => input,
        output: ({ output: value }) => value,
      },
    },
    2: {
      input: z.object({ name: z.string(), suffix: z.string().optional() }),
      output,
      status: { state: 'archived' },
      transpose: {
        input: ({ input }) => input,
        output: ({ output: value }) => value,
      },
    },
  },
});

const graph = topo('versions', { greet, plain, save });
const handler = createFetchHandler(graph);
const call = (path: string, headers: Record<string, string> = {}) =>
  handler(new Request(`https://example.test${path}`, { headers }));

const DESCRIPTION =
  'Trail version to run, as a number or marker prefix. Live versions: 4 (current, used when omitted), 3, 2 (deprecated, use 4), 1 (deprecated: retired soon).';

describe('deprecated trail versions', () => {
  test('a response names the deprecated version and its successor', async () => {
    const byField = await call('/greet?name=Ada&trailVersion=2');
    const byHeader = await call('/greet?name=Ada', { 'X-Trail-Version': '2' });

    expect(byField.status).toBe(200);
    expect(byField.headers.get(HTTP_DEPRECATED_HEADER)).toBe(
      'version=2, successor=4'
    );
    expect(byHeader.headers.get(HTTP_DEPRECATED_HEADER)).toBe(
      'version=2, successor=4'
    );
  });

  test('a version with no successor is named alone', async () => {
    const response = await call('/greet?name=Ada&trailVersion=1');

    expect(response.headers.get(HTTP_DEPRECATED_HEADER)).toBe('version=1');
  });

  test('a failed run carries the header too', async () => {
    const response = await call('/greet?name=broken&trailVersion=2');

    expect(response.status).toBe(500);
    expect(response.headers.get(HTTP_DEPRECATED_HEADER)).toBe(
      'version=2, successor=4'
    );
  });

  test('an archived successor is not offered as the replacement', async () => {
    const response = await handler(
      new Request('https://example.test/save', {
        body: JSON.stringify({ name: 'Ada', trailVersion: 1 }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get(HTTP_DEPRECATED_HEADER)).toBe('version=1');
  });

  test('a body that cannot be read still answers with the header', async () => {
    const response = await handler(
      new Request('https://example.test/save', {
        body: '{',
        headers: {
          'Content-Type': 'application/json',
          'X-Trail-Version': '1',
        },
        method: 'POST',
      })
    );

    expect(response.status).toBe(400);
    expect(response.headers.get(HTTP_DEPRECATED_HEADER)).toBe('version=1');
  });

  test('a refused dry-run value still answers with the header', async () => {
    const response = await call('/greet?name=Ada&trailVersion=2&dryRun=maybe');

    expect(response.status).toBe(400);
    expect(response.headers.get(HTTP_DEPRECATED_HEADER)).toBe(
      'version=2, successor=4'
    );
  });

  test.each([
    '/greet?name=Ada',
    '/greet?name=Ada&trailVersion=4',
    '/greet?name=Ada&trailVersion=3',
    '/greet?name=Ada&trailVersion=9',
    '/plain?trailVersion=1',
  ])('%s carries no header', async (path) => {
    const response = await call(path);

    expect(response.headers.has(HTTP_DEPRECATED_HEADER)).toBe(false);
  });
});

describe('trail versions in OpenAPI', () => {
  const { paths } = deriveOpenApiSpec(graph);

  test('the field and the header name the live versions', () => {
    expect(paths['/greet']?.['get']).toMatchObject({
      parameters: [
        { name: 'name' },
        {
          in: 'query',
          name: 'trailVersion',
          schema: { description: DESCRIPTION },
        },
        {
          description: `${DESCRIPTION} Takes precedence over the \`trailVersion\` field.`,
          in: 'header',
          name: 'X-Trail-Version',
          required: false,
        },
      ],
      responses: { '200': { headers: { [HTTP_DEPRECATED_HEADER]: {} } } },
    });
  });

  test('an unversioned trail lists neither', () => {
    const operation = JSON.stringify(paths['/plain']);

    expect(operation).not.toContain('X-Trail-Version');
    expect(operation).not.toContain(HTTP_DEPRECATED_HEADER);
  });
});
