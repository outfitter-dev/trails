import { describe, expect, test } from 'bun:test';

import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import {
  MCP_TOOL_DEFERRED_META_KEY,
  MCP_TOOL_EXAMPLES_META_KEY,
  deriveMcpTools,
} from '../build.js';
import { MCP_GRAPH_OVERVIEW_RESOURCE_URI } from '../graph-resources.js';
import {
  MCP_SURFACE_MAP_RESOURCE_URI,
  buildMcpResources,
} from '../resources.js';

const unwrapTools = (...args: Parameters<typeof deriveMcpTools>) => {
  const result = deriveMcpTools(...args);
  if (result.isErr()) {
    throw result.error;
  }
  return result.value;
};

const parseJson = (text: string | undefined): unknown => {
  expect(text).toBeDefined();
  return JSON.parse(text ?? 'null');
};

describe('buildMcpResources', () => {
  test('renders a surface map resource with trailheaded tool metadata', () => {
    const readTopo = trail('topo.read', {
      description: 'Read topo.',
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
    });
    const app = topo('myapp', { readTopo });
    const tools = unwrapTools(app, {
      trailheads: {
        topo: {
          description: 'Read topo state.',
          mcp: { loading: 'deferred' },
          trails: 'topo.*',
        },
      },
    });

    const resources = buildMcpResources(tools);
    const surfaceMap = resources.read(MCP_SURFACE_MAP_RESOURCE_URI);

    expect(resources.list.map((resource) => resource.uri)).toContain(
      MCP_SURFACE_MAP_RESOURCE_URI
    );
    expect(parseJson(surfaceMap?.text)).toMatchObject({
      surface: 'mcp',
      tools: [
        {
          deferred: true,
          memberTrailIds: ['topo.read'],
          name: 'myapp_topo',
          trailheadId: 'topo',
        },
      ],
    });
    expect(tools[0]?._meta?.[MCP_TOOL_DEFERRED_META_KEY]).toBe(true);
  });

  test('gives the examples of grouped trails on the trailhead tool', () => {
    const readTopo = trail('topo.read', {
      examples: [
        {
          expected: { id: 'topo-1' },
          input: { id: 'topo-1' },
          name: 'basic',
        },
      ],
      implementation: (input) => Result.ok({ id: input.id }),
      input: z.object({ id: z.string() }),
      output: z.object({ id: z.string() }),
    });
    const [tool] = unwrapTools(topo('myapp', { readTopo }), {
      trailheads: {
        topo: { description: 'Read topo state.', trails: 'topo.*' },
      },
    });

    expect(tool?._meta?.[MCP_TOOL_EXAMPLES_META_KEY]).toMatchObject([
      {
        expected: { output: { id: 'topo-1' }, trail: 'topo.read' },
        input: { input: { id: 'topo-1' }, trail: 'topo.read' },
        kind: 'success',
        name: 'basic',
      },
    ]);
  });

  test('can disable the surface map', () => {
    const readTopo = trail('topo.read', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
    });
    const app = topo('myapp', { readTopo });
    const resources = buildMcpResources(unwrapTools(app), {
      surfaceMap: false,
    });

    expect(resources.list).toEqual([]);
    expect(resources.templates).toEqual([]);
    expect(resources.read(MCP_SURFACE_MAP_RESOURCE_URI)).toBeUndefined();
  });

  test('lists one template per graph kind and leaves graph text to the server', () => {
    const resources = buildMcpResources([], {
      graph: {
        input: (request) =>
          request.type === 'overview' ? { overview: true } : undefined,
        kinds: ['trail', 'resource'],
        trail: 'graph.read',
      },
      surfaceMap: false,
    });

    expect(resources.list.map(({ uri }) => uri)).toEqual([
      MCP_GRAPH_OVERVIEW_RESOURCE_URI,
    ]);
    expect(resources.templates.map(({ uriTemplate }) => uriTemplate)).toEqual([
      'trails://trail/{id}{?view,include}',
      'trails://resource/{id}{?view,include}',
    ]);
    expect(resources.read(MCP_GRAPH_OVERVIEW_RESOURCE_URI)).toBeUndefined();
  });
});
