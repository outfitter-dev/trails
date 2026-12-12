import { describe, expect, test } from 'bun:test';

import { outputModePreset } from '@ontrails/cli';
import { NotFoundError, Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import {
  runSurfaceParityExample,
  testSurfaceParity,
} from '../surface-parity.js';
import { assertAdvertisedInputAccepted } from '../surface-parity-schema.js';

test('advertised schema checks reject runtime-shaped requests that were not advertised', () => {
  expect(() =>
    assertAdvertisedInputAccepted(
      {
        additionalProperties: false,
        properties: { operation: { type: 'string' } },
        required: ['operation'],
        type: 'object',
      },
      { childOperation: 'create', operation: 'batch' },
      'mcp',
      'things.batch'
    )
  ).toThrow('mcp advertises an input schema that rejects the request');
});

test('advertised schema checks enforce string constraints', () => {
  expect(() =>
    assertAdvertisedInputAccepted(
      {
        properties: { name: { minLength: 3, type: 'string' } },
        required: ['name'],
        type: 'object',
      },
      { name: '' },
      'http',
      'things.create'
    )
  ).toThrow('http advertises an input schema that rejects the request');
});

const restricted = trail('registered.local', {
  allowedSurfaces: ['cli'],
  examples: [{ expected: { local: true }, input: {}, name: 'Read local' }],
  implementation: () => Result.ok({ local: true }),
  input: z.object({}),
  intent: 'read',
  output: z.object({ local: z.boolean() }),
});

// oxlint-disable-next-line require-hook -- verifies public registration of denial tests
testSurfaceParity(topo('registered-restriction', { restricted }));

const protectedRegistered = trail('registered.protected', {
  examples: [{ expected: { updated: true }, input: {}, name: 'Update' }],
  implementation: () => Result.ok({ updated: true }),
  input: z.object({}),
  intent: 'write',
  output: z.object({ updated: z.boolean() }),
  permit: { scopes: ['record:write'] },
});

// oxlint-disable-next-line require-hook -- verifies public registration of permit denial tests
testSurfaceParity(topo('registered-permit', { protectedRegistered }), {
  strictPermits: true,
});

describe('runSurfaceParityExample', () => {
  test('dispatches only configured surfaces', async () => {
    const read = trail('configured.surface', {
      examples: [{ expected: { ok: true }, input: {}, name: 'Read' }],
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      intent: 'read',
      output: z.object({ ok: z.boolean() }),
    });
    const graph = topo('parity-configured-surface', { read });
    const [example] = read.examples ?? [];
    if (example === undefined) {
      throw new Error('Expected configured surface example');
    }

    const comparison = await runSurfaceParityExample(graph, read, example, {
      surfaces: ['rpc'],
    });

    expect(comparison).toEqual({ rpc: { ok: true, value: { ok: true } } });
  });

  test('normalizes matching success payloads across CLI, MCP, HTTP, and RPC', async () => {
    const show = trail('entity.show', {
      examples: [
        {
          expected: { greeting: 'Hello, Ada Lovelace' },
          input: { name: 'Ada Lovelace' },
          name: 'Show Ada',
        },
      ],
      implementation: (input: { name: string }) =>
        Result.ok({ greeting: `Hello, ${input.name}` }),
      input: z.object({ name: z.string() }),
      intent: 'read',
      output: z.object({ greeting: z.string() }),
    });
    const graph = topo('parity-app', { show });
    const [example] = show.examples ?? [];
    if (example === undefined) {
      throw new Error('Expected show trail example');
    }

    const comparison = await runSurfaceParityExample(graph, show, example);

    expect(comparison).toEqual({
      cli: { ok: true, value: { greeting: 'Hello, Ada Lovelace' } },
      http: { ok: true, value: { greeting: 'Hello, Ada Lovelace' } },
      mcp: { ok: true, value: { greeting: 'Hello, Ada Lovelace' } },
      rpc: { ok: true, value: { greeting: 'Hello, Ada Lovelace' } },
    });
  });

  test('dispatches the HTTP address advertised with a base path', async () => {
    const show = trail('widget.show', {
      examples: [{ expected: { id: 'w1' }, input: {}, name: 'Show widget' }],
      implementation: () => Result.ok({ id: 'w1' }),
      input: z.object({}),
      intent: 'read',
      output: z.object({ id: z.string() }),
    });
    const graph = topo('http-base-path', { show });
    const [example] = show.examples ?? [];
    if (example === undefined) {
      throw new Error('Expected widget example');
    }

    expect(
      await runSurfaceParityExample(graph, show, example, {
        http: { basePath: '/api' },
        surfaces: ['http'],
      })
    ).toEqual({ http: { ok: true, value: { id: 'w1' } } });
  });

  test('dispatches grouped MCP trailheads with their advertised selector wrapper', async () => {
    const show = trail('widget.grouped', {
      examples: [
        {
          expected: { id: 'w1' },
          input: { id: 'w1' },
          name: 'Show widget',
        },
      ],
      implementation: (input: { id: string }) => Result.ok(input),
      input: z.object({ id: z.string() }),
      intent: 'read',
      output: z.object({ id: z.string() }),
    });
    const graph = topo('mcp-trailhead', { show });
    const [example] = show.examples ?? [];
    if (example === undefined) {
      throw new Error('Expected grouped widget example');
    }

    expect(
      await runSurfaceParityExample(graph, show, example, {
        mcp: {
          trailheads: {
            widgets: {
              description: 'Widget operations',
              trails: ['widget.grouped'],
            },
          },
        },
        surfaces: ['mcp'],
      })
    ).toEqual({ mcp: { ok: true, value: { id: 'w1' } } });
  });

  test('registers JSON output for scalar results without adding input flags to empty contracts', async () => {
    const read = trail('text.read', {
      examples: [{ expected: '123', input: {}, name: 'Numeric string' }],
      implementation: () => Result.ok('123'),
      input: z.object({}),
      intent: 'read',
      output: z.string(),
    });
    const graph = topo('parity-app', { read });
    const comparison = await runSurfaceParityExample(graph, read, {
      expected: '123',
      input: {},
      name: 'Numeric string',
    });
    expect(comparison).toEqual({
      cli: { ok: true, value: '123' },
      http: { ok: true, value: '123' },
      mcp: { ok: true, value: '123' },
      rpc: { ok: true, value: '123' },
    });
  });

  test('preserves caller output preset registrations without duplicating internal flags', async () => {
    const read = trail('configured.read', {
      examples: [
        { expected: 'configured', input: {}, name: 'Configured output' },
      ],
      implementation: () => Result.ok('configured'),
      input: z.object({}),
      intent: 'read',
      output: z.string(),
    });
    const graph = topo('parity-app', { read });
    const comparison = await runSurfaceParityExample(
      graph,
      read,
      {
        expected: 'configured',

        input: {},
        name: 'Configured output',
      },
      { cli: { presets: [outputModePreset()] } }
    );
    expect(comparison).toEqual({
      cli: { ok: true, value: 'configured' },
      http: { ok: true, value: 'configured' },
      mcp: { ok: true, value: 'configured' },
      rpc: { ok: true, value: 'configured' },
    });
  });

  test('merges per-surface context options instead of clobbering them', async () => {
    const requestId = 'surface-request-123';
    const show = trail('context.show', {
      examples: [
        {
          expected: { requestId },
          input: {},
          name: 'Show request context',
        },
      ],
      implementation: (_input, ctx) => Result.ok({ requestId: ctx.requestId }),
      input: z.object({}),
      intent: 'read',
      output: z.object({ requestId: z.string() }),
    });
    const graph = topo('parity-app', { show });
    const [example] = show.examples ?? [];
    if (example === undefined) {
      throw new Error('Expected show trail example');
    }

    const comparison = await runSurfaceParityExample(graph, show, example, {
      cli: { ctx: { requestId } },
      http: { ctx: { requestId } },
      mcp: { createContext: () => ({ requestId }) },
      rpc: { ctx: { requestId } },
    });

    expect(comparison).toEqual({
      cli: { ok: true, value: { requestId } },
      http: { ok: true, value: { requestId } },
      mcp: { ok: true, value: { requestId } },
      rpc: { ok: true, value: { requestId } },
    });
  });

  test('normalizes MCP structuredContent data envelopes for array output', async () => {
    const list = trail('entity.list', {
      examples: [
        {
          expected: ['one', 'two'],
          input: {},
          name: 'List entities',
        },
      ],
      implementation: () => Result.ok(['one', 'two']),
      input: z.object({}),
      intent: 'read',
      output: z.array(z.string()),
    });
    const graph = topo('parity-app', { list });
    const [example] = list.examples ?? [];
    if (example === undefined) {
      throw new Error('Expected list trail example');
    }

    const comparison = await runSurfaceParityExample(graph, list, example);

    expect(comparison).toEqual({
      cli: { ok: true, value: ['one', 'two'] },
      http: { ok: true, value: ['one', 'two'] },
      mcp: { ok: true, value: ['one', 'two'] },
      rpc: { ok: true, value: ['one', 'two'] },
    });
  });

  test('normalizes TrailsError category and code across surfaces', async () => {
    const missing = trail('entity.missing', {
      examples: [
        {
          error: 'NotFoundError',
          input: { name: 'Missing' },
          name: 'Missing entity',
        },
      ],
      implementation: () => Result.err(new NotFoundError('Entity not found')),
      input: z.object({ name: z.string() }),
      intent: 'read',
      output: z.object({ name: z.string() }),
    });
    const graph = topo('parity-app', { missing });
    const [example] = missing.examples ?? [];
    if (example === undefined) {
      throw new Error('Expected missing trail example');
    }

    const comparison = await runSurfaceParityExample(graph, missing, example);

    expect(comparison).toEqual({
      cli: {
        error: { category: 'not_found', code: 'NotFoundError' },
        ok: false,
      },
      http: {
        error: { category: 'not_found', code: 'NotFoundError' },
        ok: false,
      },
      mcp: {
        error: { category: 'not_found', code: 'NotFoundError' },
        ok: false,
      },
      rpc: {
        error: { category: 'not_found', code: 'NotFoundError' },
        ok: false,
      },
    });
  });

  test('preserves authored success expectations for permit-guarded examples', async () => {
    const guarded = trail('record.update', {
      examples: [{ expected: { updated: true }, input: {}, name: 'Update' }],
      implementation: () => Result.ok({ updated: true }),
      input: z.object({}),
      intent: 'write',
      output: z.object({ updated: z.boolean() }),
      permit: { scopes: ['record:write'] },
    });
    const graph = topo('parity-permit', { guarded });
    const [example] = guarded.examples ?? [];
    if (example === undefined) {
      throw new Error('Expected guarded trail example');
    }

    const comparison = await runSurfaceParityExample(graph, guarded, example, {
      strictPermits: true,
    });

    expect(comparison).toEqual({
      cli: { ok: true, value: { updated: true } },
      http: { ok: true, value: { updated: true } },
      mcp: { ok: true, value: { updated: true } },
      rpc: { ok: true, value: { updated: true } },
    });
  });

  test('dispatches restricted trails only through allowed surfaces', async () => {
    const local = trail('local.read', {
      allowedSurfaces: ['cli'],
      examples: [{ expected: { local: true }, input: {}, name: 'Read local' }],
      implementation: () => Result.ok({ local: true }),
      input: z.object({}),
      intent: 'read',
      output: z.object({ local: z.boolean() }),
    });
    const graph = topo('parity-restricted', { local });
    const [example] = local.examples ?? [];
    if (example === undefined) {
      throw new Error('Expected local trail example');
    }

    const comparison = await runSurfaceParityExample(graph, local, example);

    expect(comparison).toEqual({
      cli: { ok: true, value: { local: true } },
    });
  });
});
