import { specTypeSchemas } from '@modelcontextprotocol/server';
import { describe, expect, test } from 'bun:test';

import {
  NotFoundError,
  PermissionError,
  Result,
  SURFACE_KEY,
  blobRefSchema,
  createBlobRef,
  resource,
  signal,
  surfaceOverlay,
  trail,
  topo,
} from '@ontrails/core';
import type { Layer, TrailContext } from '@ontrails/core';
import { z } from 'zod';

import {
  MCP_TOOL_DEFERRED_META_KEY,
  MCP_TOOL_ERROR_META_KEY,
  MCP_TOOL_EXAMPLES_META_KEY,
  MCP_TOOL_TRAILHEAD_META_KEY,
  deriveMcpTools,
} from '../build.js';
import type { McpContent, McpExtra, McpToolDefinition } from '../build.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const echoTrail = trail('echo', {
  description: 'Echo a message back',
  implementation: (input) => Result.ok({ reply: input.message }),
  input: z.object({ message: z.string() }),
  intent: 'read',
  output: z.object({ reply: z.string() }),
});

const deleteTrail = trail('item.delete', {
  description: 'Delete an item',
  implementation: (_input) => Result.ok({ deleted: true }),
  input: z.object({ id: z.string() }),
  intent: 'destroy',
});

const failTrail = trail('fail', {
  description: 'Always fails',
  implementation: (input) => Result.err(new Error(input.reason)),
  input: z.object({ reason: z.string() }),
});

const notFoundTrail = trail('item.find', {
  description: 'Always fails with a TrailsError',
  implementation: () => Result.err(new NotFoundError('Item not found')),
  input: z.object({ id: z.string() }),
});

const sensitivePermissionTrail = trail('secret.permission', {
  description: 'Always fails with a sensitive TrailsError message',
  implementation: () =>
    Result.err(new PermissionError('Denied Bearer abcdefghijklmnop')),
  input: z.object({}),
});

const exampleTrail = trail('with.examples', {
  description: 'A trail with examples',
  examples: [
    {
      expected: { greeting: 'hello world' },
      input: { name: 'world' },
      name: 'basic',
    },
  ],
  implementation: (input) => Result.ok({ greeting: `hello ${input.name}` }),
  input: z.object({ name: z.string() }),
  output: z.object({ greeting: z.string() }),
});

const internalTrail = trail('internal.secret', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
  visibility: 'internal',
});

const dbResource = resource('db.main', {
  create: () =>
    Result.ok({
      source: 'factory',
    }),
});

const orderPlaced = signal('order.placed', {
  payload: z.object({ orderId: z.string() }),
});

const requireFire = (fire: TrailContext['fire']) => {
  if (!fire) {
    throw new Error('Expected ctx.fire to be bound');
  }
  return fire;
};

const noExtra: McpExtra = {};

const requireTool = (tools: McpToolDefinition[], name: string) => {
  const tool = tools.find((entry) => entry.name === name);
  expect(tool).toBeDefined();
  if (!tool) {
    throw new Error(`Expected tool: ${name}`);
  }
  return tool;
};

const requireOnlyTool = (tools: McpToolDefinition[]) => {
  expect(tools).toHaveLength(1);
  const [tool] = tools;
  expect(tool).toBeDefined();
  if (!tool) {
    throw new Error('Expected one MCP tool');
  }
  return tool;
};

/**
 * Unwrap deriveMcpTools result for success-path tests.
 * Throws if the result is an error so test failures show up clearly.
 */
const buildTools = (
  ...args: Parameters<typeof deriveMcpTools>
): McpToolDefinition[] => {
  const result = deriveMcpTools(...args);
  if (result.isErr()) {
    throw result.error;
  }
  return result.value;
};

const textContent = (content: McpContent | undefined): string => {
  if (content?.type !== 'text') {
    throw new Error('Expected text content');
  }
  return content.text;
};

const imageContent = (content: McpContent | undefined) => {
  if (content?.type !== 'image') {
    throw new Error('Expected image content');
  }
  return content;
};

const parseJsonContent = (content: McpContent | undefined): unknown =>
  JSON.parse(textContent(content));

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('deriveMcpTools', () => {
  describe('discovery', () => {
    test('builds tools from a single-trail app', () => {
      const app = topo('myapp', { echoTrail });
      const tools = buildTools(app);

      expect(tools).toHaveLength(1);
      expect(requireOnlyTool(tools).name).toBe('myapp_echo');
    });

    test('builds tools from a multi-trail app', () => {
      const app = topo('myapp', { deleteTrail, echoTrail, failTrail });
      const tools = buildTools(app);

      expect(tools).toHaveLength(3);
      const names = tools.map((t) => t.name);
      expect(names).toContain('myapp_echo');
      expect(names).toContain('myapp_item_delete');
      expect(names).toContain('myapp_fail');
    });

    test('tool names follow derivation rules', () => {
      const app = topo('myapp', { deleteTrail });
      const tools = buildTools(app);

      expect(requireOnlyTool(tools).name).toBe('myapp_item_delete');
    });

    test('input schema is valid JSON Schema', () => {
      const app = topo('myapp', { echoTrail });
      const schema = requireOnlyTool(buildTools(app)).inputSchema;

      expect(schema['type']).toBe('object');
      expect(schema['properties']).toBeDefined();
      const props = schema['properties'] as Record<string, unknown>;
      expect(props['message']).toEqual({ type: 'string' });
    });

    test('output schema is rendered when declared', () => {
      const app = topo('myapp', { echoTrail });
      const schema = requireOnlyTool(buildTools(app)).outputSchema;

      expect(schema?.['type']).toBe('object');
      const props = schema?.['properties'] as Record<string, unknown>;
      expect(props['reply']).toEqual({ type: 'string' });
    });

    test('non-object output schemas are wrapped for MCP structured content', () => {
      const listTrail = trail('items.list', {
        implementation: () => Result.ok(['one', 'two']),
        input: z.object({}),
        output: z.array(z.string()),
      });

      const schema = requireOnlyTool(
        buildTools(topo('myapp', { listTrail }))
      ).outputSchema;

      expect(schema).toEqual({
        properties: {
          data: { items: { type: 'string' }, type: 'array' },
        },
        required: ['data'],
        type: 'object',
      });
    });

    test('scalar union output schemas are wrapped for MCP structured content', () => {
      const scalarUnionTrail = trail('scalar.union', {
        implementation: () => Result.ok('one'),
        input: z.object({}),
        output: z.union([z.string(), z.number()]),
      });

      const schema = requireOnlyTool(
        buildTools(topo('myapp', { scalarUnionTrail }))
      ).outputSchema;

      expect(schema).toEqual({
        properties: {
          data: { anyOf: [{ type: 'string' }, { type: 'number' }] },
        },
        required: ['data'],
        type: 'object',
      });
    });

    test('mixed-shape unions wrap structured content even when value is an object', async () => {
      // `z.union([z.object(...), z.string()])` renders to a wrapped
      // outputSchema (`{ data: ... }`) because the schema is not
      // homogeneously object-shaped. The runtime structuredContent must
      // therefore also wrap, even when the value happens to be the object
      // branch — otherwise outputSchema and structuredContent diverge.
      const mixedTrail = trail('mixed.union', {
        implementation: () => Result.ok({ a: 'hello' }),
        input: z.object({}),
        output: z.union([z.object({ a: z.string() }), z.string()]),
      });

      const tool = requireOnlyTool(buildTools(topo('myapp', { mixedTrail })));
      const schema = tool.outputSchema as Record<string, unknown>;
      expect(schema['type']).toBe('object');
      expect(schema['required']).toEqual(['data']);

      const result = await tool.handler({}, noExtra);
      expect(result?.structuredContent).toEqual({ data: { a: 'hello' } });
    });

    test('z.any() output wraps object structured content under data envelope', async () => {
      const anyTrail = trail('anything', {
        implementation: () => Result.ok({ shape: 'object' }),
        input: z.object({}),
        output: z.any(),
      });

      const tool = requireOnlyTool(buildTools(topo('myapp', { anyTrail })));
      const schema = tool.outputSchema as Record<string, unknown>;
      expect(schema['type']).toBe('object');
      expect(schema['required']).toEqual(['data']);

      const result = await tool.handler({}, noExtra);
      expect(result?.structuredContent).toEqual({ data: { shape: 'object' } });
    });

    test('object union output schemas wrap under data envelope (MCP spec)', async () => {
      // MCP's Tool schema requires `outputSchema` to have literal
      // `type: "object"` at the root (see @modelcontextprotocol/server's
      // `outputSchema: z.object({ type: z.literal('object'), ... })`).
      // Discriminated unions emit as `{ anyOf: [...] }`, so they go
      // through the `wrapAsData` path: schema becomes
      // `{ type: 'object', properties: { data: { anyOf: [...] } }, required: ['data'] }`,
      // and structuredContent matches under `data`.
      const unionTrail = trail('surveyish', {
        implementation: () => Result.ok({ entries: [], mode: 'list' as const }),
        input: z.object({}),
        output: z.discriminatedUnion('mode', [
          z.object({ entries: z.array(z.unknown()), mode: z.literal('list') }),
          z.object({ detail: z.string(), mode: z.literal('detail') }),
        ]),
      });

      const tool = requireOnlyTool(buildTools(topo('myapp', { unionTrail })));
      const schema = tool.outputSchema as Record<string, unknown>;
      expect(schema['type']).toBe('object');
      expect(schema['required']).toEqual(['data']);
      const props = schema['properties'] as Record<string, unknown>;
      expect((props['data'] as Record<string, unknown>)['anyOf']).toEqual([
        {
          properties: {
            entries: { items: {}, type: 'array' },
            mode: { const: 'list' },
          },
          required: ['entries', 'mode'],
          type: 'object',
        },
        {
          properties: {
            detail: { type: 'string' },
            mode: { const: 'detail' },
          },
          required: ['detail', 'mode'],
          type: 'object',
        },
      ]);

      const result = await tool.handler({}, noExtra);
      expect(result?.structuredContent).toEqual({
        data: { entries: [], mode: 'list' },
      });
    });

    test('annotations are correctly derived', () => {
      const app = topo('myapp', { deleteTrail, echoTrail });
      const tools = buildTools(app);

      expect(requireTool(tools, 'myapp_echo').annotations?.readOnlyHint).toBe(
        true
      );
      expect(requireTool(tools, 'myapp_echo').annotations?.title).toBe(
        'Echo a message back'
      );
      expect(
        requireTool(tools, 'myapp_item_delete').annotations?.destructiveHint
      ).toBe(true);
    });

    test('trailId identifies the source trail', () => {
      const app = topo('myapp', { deleteTrail, echoTrail });
      const tools = buildTools(app);

      expect(requireTool(tools, 'myapp_echo').trailId).toBe('echo');
      expect(requireTool(tools, 'myapp_item_delete').trailId).toBe(
        'item.delete'
      );
    });
  });

  describe('handler execution', () => {
    test('handler validates input and returns isError on invalid', async () => {
      const app = topo('myapp', { echoTrail });
      const tool = requireOnlyTool(buildTools(app));

      const result = await tool.handler({ notMessage: 123 }, noExtra);
      expect(result?.isError).toBe(true);
      expect(result?.content[0]?.type).toBe('text');
      expect(textContent(result?.content[0])).toBeDefined();
    });

    test('handler calls implementation and returns result as text content', async () => {
      const app = topo('myapp', { echoTrail });
      const tool = requireOnlyTool(buildTools(app));

      const result = await tool.handler({ message: 'hello' }, noExtra);
      expect(result?.isError).toBeUndefined();
      expect(result?.content[0]?.type).toBe('text');
      expect(parseJsonContent(result?.content[0])).toEqual({
        reply: 'hello',
      });
      expect(result?.structuredContent).toEqual({ reply: 'hello' });
    });

    test('handler ignores trailVersion args for unversioned tools', async () => {
      const app = topo('myapp', { echoTrail });
      const tool = requireOnlyTool(buildTools(app));

      expect(
        (tool.inputSchema['properties'] as Record<string, unknown>)[
          'trailVersion'
        ]
      ).toBeUndefined();

      const result = await tool.handler(
        { message: 'hello', trailVersion: '2' },
        noExtra
      );

      expect(result?.isError).toBeUndefined();
      expect(result?.structuredContent).toEqual({ reply: 'hello' });
    });

    test('renders live versions and executes selected tool version', async () => {
      const versioned = trail('versioned.greet', {
        implementation: (input: { name: string }) =>
          Result.ok({ message: `Hello, ${input.name}!` }),
        input: z.object({ name: z.string() }),
        output: z.object({ message: z.string() }),
        version: 3,
        versions: {
          1: {
            input: z.object({ firstName: z.string(), legacyId: z.string() }),
            output: z.object({ message: z.string() }),
            status: { state: 'archived' },
            transpose: {
              input: ({ input }) => ({ name: input.firstName }),
              output: ({ output }) => output,
            },
          },
          2: {
            input: z.object({ firstName: z.string() }),
            output: z.object({ message: z.string() }),
            status: { note: 'Use name.', state: 'deprecated' },
            transpose: {
              input: ({ input }) => ({ name: input.firstName }),
              output: ({ output }) => output,
            },
          },
        },
      });
      const tool = requireOnlyTool(buildTools(topo('myapp', { versioned })));

      expect(tool.inputSchema).toMatchObject({
        properties: {
          trailVersion: { type: 'string' },
        },
      });
      expect(tool.versions?.map((entry) => entry.version)).toEqual([2, 3]);

      const result = await tool.handler(
        { firstName: 'Ada', trailVersion: '2' },
        noExtra
      );

      expect(result?.isError).toBeUndefined();
      expect(result?.structuredContent).toEqual({ message: 'Hello, Ada!' });
    });

    test('handler wraps non-object outputs as structured content data', async () => {
      const listTrail = trail('items.list', {
        implementation: () => Result.ok(['one', 'two']),
        input: z.object({}),
        output: z.array(z.string()),
      });

      const tool = requireOnlyTool(buildTools(topo('myapp', { listTrail })));
      const result = await tool.handler({}, noExtra);

      expect(result?.structuredContent).toEqual({ data: ['one', 'two'] });
    });

    test('passes topo to executeTrail so MCP-invoked producers can fan out', async () => {
      const captured: string[] = [];
      const consumer = trail('notify.email', {
        implementation: (input: { orderId: string }) => {
          captured.push(input.orderId);
          return Result.ok({ delivered: true });
        },
        input: z.object({ orderId: z.string() }),
        on: ['order.placed'],
      });
      const producer = trail('order.create', {
        fires: [orderPlaced],
        implementation: async (input: { orderId: string }, ctx) => {
          await requireFire(ctx.fire)(orderPlaced, {
            orderId: input.orderId,
          });
          return Result.ok({ ok: true });
        },
        input: z.object({ orderId: z.string() }),
      });
      const tool = requireTool(
        buildTools(topo('signal-mcp', { consumer, orderPlaced, producer })),
        'signal_mcp_order_create'
      );

      const result = await tool.handler({ orderId: 'o-mcp' }, noExtra);

      expect(result.isError).toBeUndefined();
      expect(captured).toEqual(['o-mcp']);
    });

    test('consumer trails with on: are not exposed as MCP tools', () => {
      const consumer = trail('notify.email', {
        implementation: () => Result.ok({ delivered: true }),
        input: z.object({ orderId: z.string() }),
        on: ['order.placed'],
      });
      const producer = trail('order.create', {
        fires: ['order.placed'],
        implementation: () => Result.ok({ ok: true }),
        input: z.object({ orderId: z.string() }),
      });
      const tools = buildTools(
        topo('signal-mcp', { consumer, orderPlaced, producer })
      );
      const toolNames = tools.map((t) => t.name);

      expect(toolNames).toContain('signal_mcp_order_create');
      expect(toolNames).not.toContain('signal_mcp_notify_email');
    });

    test('handler maps errors to isError content', async () => {
      const app = topo('myapp', { failTrail });
      const tool = requireOnlyTool(buildTools(app));

      const result = await tool.handler({ reason: 'broken' }, noExtra);
      expect(result?.isError).toBe(true);
      expect(textContent(result?.content[0])).toBe('Internal server error');
    });

    test('handler renders TrailsError metadata onto MCP tool-result errors', async () => {
      const app = topo('myapp', { notFoundTrail });
      const tool = requireOnlyTool(buildTools(app));

      const result = await tool.handler({ id: 'missing' }, noExtra);

      expect(result?.isError).toBe(true);
      expect(result?.content).toEqual([
        { text: 'Item not found', type: 'text' },
      ]);
      expect(result?._meta?.[MCP_TOOL_ERROR_META_KEY]).toEqual({
        category: 'not_found',
        code: -32_001,
        message: 'Item not found',
        name: 'NotFoundError',
        retryable: false,
        surface: 'mcp',
      });
      expect(result?.structuredContent).toBeUndefined();
    });

    test('handler redacts TrailsError metadata and model-visible text', async () => {
      const app = topo('myapp', { sensitivePermissionTrail });
      const tool = requireOnlyTool(buildTools(app));

      const result = await tool.handler({}, noExtra);

      expect(result?.isError).toBe(true);
      expect(result?.content).toEqual([
        { text: 'Denied [REDACTED]', type: 'text' },
      ]);
      expect(result?._meta?.[MCP_TOOL_ERROR_META_KEY]).toMatchObject({
        category: 'permission',
        message: 'Denied [REDACTED]',
        name: 'PermissionError',
      });
      expect(JSON.stringify(result)).not.toContain('abcdefghijklmnop');
    });

    test('handler catches thrown exceptions', async () => {
      const throwTrail = trail('throw', {
        implementation: () => {
          throw new Error('unexpected crash');
        },
        input: z.object({}),
      });

      const tool = requireOnlyTool(buildTools(topo('myapp', { throwTrail })));
      const result = await tool.handler({}, noExtra);

      expect(result?.isError).toBe(true);
      expect(textContent(result?.content[0])).toBe('Internal server error');
    });
  });

  describe('filters', () => {
    test('include filter limits which trails become tools', () => {
      const app = topo('myapp', { deleteTrail, echoTrail, failTrail });
      const tools = buildTools(app, {
        include: ['echo'],
      });

      expect(tools).toHaveLength(1);
      expect(requireOnlyTool(tools).name).toBe('myapp_echo');
    });

    test('exclude filter removes specific trails', () => {
      const app = topo('myapp', { deleteTrail, echoTrail, failTrail });
      const tools = buildTools(app, {
        exclude: ['fail'],
      });

      expect(tools).toHaveLength(2);
      const names = tools.map((t) => t.name);
      expect(names).not.toContain('myapp_fail');
    });

    test('exclude patterns apply before include narrowing', () => {
      const app = topo('myapp', { deleteTrail, echoTrail, failTrail });
      const tools = buildTools(app, {
        exclude: ['fail'],
        include: ['echo', 'fail'],
      });

      expect(tools).toHaveLength(1);
      const names = tools.map((t) => t.name);
      expect(names).toContain('myapp_echo');
      expect(names).not.toContain('myapp_fail');
    });

    test('exact include can expose an internal trail', () => {
      const app = topo('myapp', { echoTrail, internalTrail });
      const tools = buildTools(app, {
        include: ['internal.secret'],
      });

      expect(tools.map((tool) => tool.trailId)).toEqual(['internal.secret']);
    });

    test('wildcard include does not expose internal trails', () => {
      const app = topo('myapp', { echoTrail, internalTrail });
      const tools = buildTools(app, {
        include: ['**'],
      });

      expect(tools.map((tool) => tool.trailId)).toEqual(['echo']);
    });

    test('include narrows to a single trail and exclude drops another', () => {
      const app = topo('myapp', { deleteTrail, echoTrail, failTrail });
      const tools = buildTools(app, {
        exclude: ['fail'],
        include: ['echo'],
      });

      expect(tools.map((tool) => tool.trailId)).toEqual(['echo']);
    });

    test('intent filters narrow the tool list', () => {
      const app = topo('myapp', { deleteTrail, echoTrail, failTrail });
      const tools = buildTools(app, {
        intent: ['read'],
      });

      expect(tools.map((tool) => tool.trailId)).toEqual(['echo']);
    });

    test('intent filters compose with include patterns using AND logic', () => {
      const app = topo('myapp', { deleteTrail, echoTrail });
      const tools = buildTools(app, {
        include: ['item.*', 'echo'],
        intent: ['destroy'],
      });

      expect(tools.map((tool) => tool.trailId)).toEqual(['item.delete']);
    });
  });

  describe('trailheads', () => {
    const readTopoTrail = trail('topo.read', {
      description: 'Read topo.',
      implementation: (input) => Result.ok({ id: input.id, title: 'Topo' }),
      input: z.object({ id: z.string() }),
      intent: 'read',
      output: z.object({ id: z.string(), title: z.string() }),
    });
    const describeTopoTrail = trail('topo.describe', {
      description: 'Describe topo.',
      implementation: () => Result.ok({ summary: 'Topo summary' }),
      input: z.object({}),
      intent: 'read',
      output: z.object({ summary: z.string() }),
    });

    test('collapses selected member trails into one trailheaded tool', () => {
      const app = topo('myapp', {
        describeTopoTrail,
        echoTrail,
        readTopoTrail,
      });
      const tools = buildTools(app, {
        trailheads: {
          topo: {
            description: 'Read topo state.',
            mcp: { loading: 'deferred' },
            trails: 'topo.*',
          },
        },
      });

      expect(tools.map((tool) => tool.name).toSorted()).toEqual([
        'myapp_echo',
        'myapp_topo',
      ]);

      const trailheadTool = requireTool(tools, 'myapp_topo');
      expect(trailheadTool.trailId).toBeUndefined();
      expect(trailheadTool.trailheadId).toBe('topo');
      expect(trailheadTool.memberTrailIds).toEqual([
        'topo.describe',
        'topo.read',
      ]);
      expect(trailheadTool._meta?.[MCP_TOOL_DEFERRED_META_KEY]).toBe(true);
      expect(trailheadTool._meta?.[MCP_TOOL_TRAILHEAD_META_KEY]).toEqual({
        id: 'topo',
        memberTrailIds: ['topo.describe', 'topo.read'],
      });
      expect(trailheadTool.inputSchema).toMatchObject({
        properties: {
          trail: { enum: ['topo.describe', 'topo.read'], type: 'string' },
        },
        required: ['trail', 'input'],
        type: 'object',
      });
    });

    test('dispatches to the selected trail and correlates output', async () => {
      const app = topo('myapp', { describeTopoTrail, readTopoTrail });
      const tool = requireOnlyTool(
        buildTools(app, {
          trailheads: {
            topo: {
              description: 'Read topo state.',
              trails: 'topo.*',
            },
          },
        })
      );

      const result = await tool.handler(
        { input: { id: 'topo-1' }, trail: 'topo.read' },
        noExtra
      );

      expect(result.isError).toBeUndefined();
      expect(result.structuredContent).toEqual({
        output: { id: 'topo-1', title: 'Topo' },
        trail: 'topo.read',
      });
      expect(parseJsonContent(result.content[0])).toEqual({
        output: { id: 'topo-1', title: 'Topo' },
        trail: 'topo.read',
      });
    });

    test('returns a validation error for unknown trailhead trail selectors', async () => {
      const app = topo('myapp', { readTopoTrail });
      const tool = requireOnlyTool(
        buildTools(app, {
          trailheads: {
            topo: {
              description: 'Read topo state.',
              trails: 'topo.*',
            },
          },
        })
      );

      const result = await tool.handler(
        { input: {}, trail: 'topo.missing' },
        noExtra
      );

      expect(result.isError).toBe(true);
      expect(textContent(result.content[0])).toContain(
        'unknown trail selector'
      );
    });

    test('rejects trailhead selectors that overlap without narrowing', () => {
      const app = topo('myapp', { describeTopoTrail, readTopoTrail });
      const result = deriveMcpTools(app, {
        trailheads: {
          one: {
            description: 'One.',
            trails: 'topo.*',
          },
          two: {
            description: 'Two.',
            trails: ['topo.read'],
          },
        },
      });

      expect(result.isErr()).toBe(true);
      expect(result.error?.message).toMatch(/trailhead overlap/i);
    });

    describe('overlay mcp list bindings', () => {
      test('collapses selected member trails into one trailheaded tool', () => {
        const app = topo('myapp', {
          describeTopoTrail,
          echoTrail,
          readTopoTrail,
        });
        const tools = buildTools(app, {
          overlays: [surfaceOverlay({ mcp: { topo: ['topo.*'] } })],
        });

        expect(tools.map((tool) => tool.name).toSorted()).toEqual([
          'myapp_echo',
          'myapp_topo',
        ]);

        const trailheadTool = requireTool(tools, 'myapp_topo');
        expect(trailheadTool.trailId).toBeUndefined();
        expect(trailheadTool.trailheadId).toBe('topo');
        expect(trailheadTool.memberTrailIds).toEqual([
          'topo.describe',
          'topo.read',
        ]);
        expect(trailheadTool._meta?.[MCP_TOOL_TRAILHEAD_META_KEY]).toEqual({
          id: 'topo',
          memberTrailIds: ['topo.describe', 'topo.read'],
        });
        expect(trailheadTool.description).toBe(
          'Grouped MCP entry over: topo.describe, topo.read.'
        );
        expect(trailheadTool.inputSchema).toMatchObject({
          properties: {
            trail: { enum: ['topo.describe', 'topo.read'], type: 'string' },
          },
          required: ['trail', 'input'],
          type: 'object',
        });
      });

      test('dispatches to the selected trail and correlates output', async () => {
        const app = topo('myapp', { describeTopoTrail, readTopoTrail });
        const tool = requireOnlyTool(
          buildTools(app, {
            overlays: [surfaceOverlay({ mcp: { topo: ['topo.*'] } })],
          })
        );

        const result = await tool.handler(
          { input: { id: 'topo-1' }, trail: 'topo.read' },
          noExtra
        );

        expect(result.isError).toBeUndefined();
        expect(result.structuredContent).toEqual({
          output: { id: 'topo-1', title: 'Topo' },
          trail: 'topo.read',
        });
        expect(parseJsonContent(result.content[0])).toEqual({
          output: { id: 'topo-1', title: 'Topo' },
          trail: 'topo.read',
        });
      });

      test('returns a validation error for unknown trailhead trail selectors', async () => {
        const app = topo('myapp', { readTopoTrail });
        const tool = requireOnlyTool(
          buildTools(app, {
            overlays: [surfaceOverlay({ mcp: { topo: ['topo.*'] } })],
          })
        );

        const result = await tool.handler(
          { input: {}, trail: 'topo.missing' },
          noExtra
        );

        expect(result.isError).toBe(true);
        expect(textContent(result.content[0])).toContain(
          'unknown trail selector'
        );
      });

      test('rejects overlay group bindings that overlap without narrowing', () => {
        const app = topo('myapp', { describeTopoTrail, readTopoTrail });
        const result = deriveMcpTools(app, {
          overlays: [
            surfaceOverlay({
              mcp: {
                one: ['topo.*'],
                two: ['topo.read'],
              },
            }),
          ],
        });

        expect(result.isErr()).toBe(true);
        expect(result.error?.message).toMatch(/trailhead overlap/i);
      });

      test('rejects overlay group bindings that resolve to no trails', () => {
        const app = topo('myapp', { echoTrail });
        const result = deriveMcpTools(app, {
          overlays: [surfaceOverlay({ mcp: { topo: ['topo.*'] } })],
        });

        expect(result.isErr()).toBe(true);
        expect(result.error?.message).toContain('resolves to no trails');
      });

      test('the call-site trailhead map wins over the overlay default', () => {
        const app = topo('myapp', { describeTopoTrail, readTopoTrail });
        const tools = buildTools(app, {
          overlays: [surfaceOverlay({ mcp: { overlay_topo: ['topo.*'] } })],
          trailheads: {
            inspect: {
              description: 'Call-site inspection entry.',
              trails: ['topo.read'],
            },
          },
        });

        const names = tools.map((tool) => tool.name).toSorted();
        expect(names).toEqual(['myapp_inspect', 'myapp_topo_describe']);
        const trailheadTool = requireTool(tools, 'myapp_inspect');
        expect(trailheadTool.description).toBe('Call-site inspection entry.');
        expect(trailheadTool.memberTrailIds).toEqual(['topo.read']);
      });
    });

    describe('overlay mcp bindings beside surface filters', () => {
      const app = topo('myapp', {
        describeTopoTrail,
        echoTrail,
        readTopoTrail,
      });
      const toolNames = (options: Parameters<typeof deriveMcpTools>[1]) =>
        buildTools(app, options)
          .map((tool) => tool.name)
          .toSorted();

      test('narrows a group to the trails the surface keeps', () => {
        const tools = buildTools(app, {
          exclude: ['topo.describe'],
          overlays: [surfaceOverlay({ mcp: { inspect: ['topo.*'] } })],
        });

        const group = requireTool(tools, 'myapp_inspect');
        expect(group.memberTrailIds).toEqual(['topo.read']);
        expect(group.description).toBe('Grouped MCP entry over: topo.read.');
      });

      test('drops a group and a synonym whose trails were all filtered out', () => {
        expect(
          toolNames({
            exclude: ['topo.*'],
            overlays: [
              surfaceOverlay({
                mcp: { inspect: ['topo.describe'], peek: 'topo.read' },
              }),
            ],
          })
        ).toEqual(['myapp_echo']);
      });

      test.each([
        {
          error: 'myapp_topo_read',
          mcp: { myapp_topo_read: 'echo' },
          name: 'a synonym that takes a trail tool name',
        },
        {
          error: 'myapp_topo_read',
          mcp: { 'topo.read': ['echo'] },
          name: 'a group that takes a trail tool name',
        },
        {
          error: 'trailhead overlap',
          mcp: { one: ['echo', 'topo.read'], two: ['topo.*'] },
          name: 'groups that share a member',
        },
        {
          error: 'resolves to 2 trails',
          mcp: { peek: 'topo.*' },
          name: 'a synonym for more than one trail',
        },
      ])(
        'still rejects $name when a filter hides the conflict',
        ({ error, mcp }) => {
          const overlays = [surfaceOverlay({ mcp })];
          for (const filter of [
            {},
            { exclude: ['topo.read'] },
            { include: ['echo', 'topo.describe'] },
          ]) {
            const result = deriveMcpTools(app, { ...filter, overlays });
            expect(result.isErr()).toBe(true);
            expect(result.error?.message).toContain(error);
          }
        }
      );

      test('a binding can name an internal trail only when the surface includes it', () => {
        const hidden = trail('hidden.read', {
          implementation: () => Result.ok({ ok: true }),
          input: z.object({}),
          intent: 'read',
          output: z.object({ ok: z.boolean() }),
          visibility: 'internal',
        });
        const withHidden = topo('myapp', { echoTrail, hidden });
        const overlays = [surfaceOverlay({ mcp: { peek: 'hidden.read' } })];

        const refused = deriveMcpTools(withHidden, { overlays });
        expect(refused.error?.message).toContain('matched none');
        expect(
          buildTools(withHidden, { include: ['hidden.read'], overlays })
            .map((tool) => tool.name)
            .toSorted()
        ).toEqual(['myapp_hidden_read', 'peek']);
      });

      test('a synonym may take the tool name of a trail that a call-site map groups', () => {
        const options = {
          overlays: [surfaceOverlay({ mcp: { myapp_topo_read: 'echo' } })],
        };
        expect(
          toolNames({
            ...options,
            trailheads: {
              inspect: { description: 'Inspect', trails: ['topo.read'] },
            },
          })
        ).toEqual([
          'myapp_echo',
          'myapp_inspect',
          'myapp_topo_describe',
          'myapp_topo_read',
        ]);
        for (const exclude of [[], ['echo'], ['topo.read']]) {
          const refused = deriveMcpTools(app, {
            ...options,
            exclude,
            trailheads: {},
          });
          expect(refused.error?.message).toContain('myapp_topo_read');
        }
      });

      test('an empty call-site map suppresses authored groups that overlap', () => {
        expect(
          toolNames({
            overlays: [
              surfaceOverlay({ mcp: { one: ['topo.*'], two: ['topo.read'] } }),
            ],
            trailheads: {},
          })
        ).toEqual(['myapp_echo', 'myapp_topo_describe', 'myapp_topo_read']);
      });
    });

    describe('overlay mcp scalar bindings', () => {
      test('publishes an additional synonym tool with the binding name', async () => {
        const app = topo('myapp', { echoTrail });
        const tools = buildTools(app, {
          overlays: [surfaceOverlay({ mcp: { shout: 'echo' } })],
        });

        expect(tools.map((tool) => tool.name).toSorted()).toEqual([
          'myapp_echo',
          'shout',
        ]);

        const canonical = requireTool(tools, 'myapp_echo');
        const synonym = requireTool(tools, 'shout');
        expect(synonym.trailId).toBe('echo');
        expect(synonym.inputSchema).toEqual(canonical.inputSchema);
        expect(synonym.annotations).toEqual(canonical.annotations);
        expect(synonym.description).toBe(canonical.description);

        const result = await synonym.handler({ message: 'hi' }, noExtra);
        expect(result.structuredContent).toEqual({ reply: 'hi' });
      });

      test('rejects binding names that are not MCP-safe', () => {
        const app = topo('myapp', { echoTrail });
        const result = deriveMcpTools(app, {
          overlays: [surfaceOverlay({ mcp: { 'echo-alias': 'echo' } })],
        });

        expect(result.isErr()).toBe(true);
        expect(result.error?.message).toContain('echo-alias');
        expect(result.error?.message).toContain('MCP-safe');
        expect(result.error?.name).toBe('ValidationError');
      });

      test('rejects scalar bindings that expand to more than one trail', () => {
        const app = topo('myapp', { describeTopoTrail, readTopoTrail });
        const result = deriveMcpTools(app, {
          overlays: [surfaceOverlay({ mcp: { topo_any: 'topo.*' } })],
        });

        expect(result.isErr()).toBe(true);
        expect(result.error?.message).toContain('resolves to 2 trails');
        expect(result.error?.name).toBe('ValidationError');
      });

      test('rejects scalar bindings that expand to no trails', () => {
        const app = topo('myapp', { echoTrail });
        const result = deriveMcpTools(app, {
          overlays: [surfaceOverlay({ mcp: { missing: 'nope.*' } })],
        });

        expect(result.isErr()).toBe(true);
        expect(result.error?.message).toContain('matched none');
        expect(result.error?.name).toBe('ValidationError');
      });

      test('rejects synonym names that collide with derived tool names', () => {
        const app = topo('myapp', { echoTrail });
        const result = deriveMcpTools(app, {
          overlays: [surfaceOverlay({ mcp: { myapp_echo: 'echo' } })],
        });

        expect(result.isErr()).toBe(true);
        expect(result.error?.message).toMatch(/tool-name collision/i);
      });

      test('synonyms still apply when a call-site trailhead map overrides groups', async () => {
        const app = topo('myapp', { describeTopoTrail, echoTrail });
        const tools = buildTools(app, {
          overlays: [
            surfaceOverlay({
              mcp: { overlay_group: ['topo.*'], shout: 'echo' },
            }),
          ],
          trailheads: {
            inspect: {
              description: 'Call-site inspection entry.',
              trails: ['topo.*'],
            },
          },
        });

        expect(tools.map((tool) => tool.name).toSorted()).toEqual([
          'myapp_echo',
          'myapp_inspect',
          'shout',
        ]);

        const synonym = requireTool(tools, 'shout');
        const result = await synonym.handler({ message: 'hi' }, noExtra);
        expect(result.structuredContent).toEqual({ reply: 'hi' });
      });
    });
  });

  describe('composition', () => {
    test('layers compose and execute around the implementation', async () => {
      const calls: string[] = [];

      const testGate: Layer = {
        name: 'test-layer',
        wrap(_trail, impl) {
          return async (input, ctx) => {
            calls.push('before');
            const result = await impl(input, ctx);
            calls.push('after');
            return result;
          };
        },
      };

      const app = topo('myapp', { echoTrail });
      const tool = requireOnlyTool(buildTools(app, { layers: [testGate] }));

      await tool.handler({ message: 'hi' }, noExtra);
      expect(calls).toEqual(['before', 'after']);
    });

    test('topo, surface, and trail layers compose in documented order', async () => {
      const calls: string[] = [];
      const makeLayer = (name: string): Layer => ({
        name,
        wrap(_trail, impl) {
          return async (input, ctx) => {
            calls.push(`${name}:before`);
            const result = await impl(input, ctx);
            calls.push(`${name}:after`);
            return result;
          };
        },
      });

      const trailLayer = makeLayer('trail');
      const surfaceLayer = makeLayer('surface');
      const topoLayer = makeLayer('topo');
      const layeredTrail = trail('layered.echo', {
        implementation: (input) => {
          calls.push('implementation');
          return Result.ok({ reply: input.message });
        },
        input: z.object({ message: z.string() }),
        layers: [trailLayer],
        output: z.object({ reply: z.string() }),
      });
      const app = topo('myapp', { layeredTrail }, { layers: [topoLayer] });
      const tool = requireOnlyTool(buildTools(app, { layers: [surfaceLayer] }));

      await tool.handler({ message: 'hi' }, noExtra);

      expect(calls).toEqual([
        'topo:before',
        'surface:before',
        'trail:before',
        'implementation',
        'trail:after',
        'surface:after',
        'topo:after',
      ]);
    });

    test('AbortSignal propagates from MCP extra to TrailContext', async () => {
      let capturedSignal: AbortSignal | undefined;

      const signalTrail = trail('signal.check', {
        implementation: (_input, ctx) => {
          capturedSignal = ctx.abortSignal;
          return Result.ok({ ok: true });
        },
        input: z.object({}),
      });

      const controller = new AbortController();
      const tool = requireOnlyTool(buildTools(topo('myapp', { signalTrail })));

      await tool.handler({}, { abortSignal: controller.signal });
      expect(capturedSignal).toBe(controller.signal);
    });

    test('examples are rendered as structured MCP metadata', () => {
      const app = topo('myapp', { exampleTrail });
      const tool = requireOnlyTool(buildTools(app));

      expect(tool.description).toBe('A trail with examples');
      expect(tool._meta?.[MCP_TOOL_EXAMPLES_META_KEY]).toEqual([
        {
          expected: { greeting: 'hello world' },
          input: { name: 'world' },
          kind: 'success',
          name: 'basic',
          provenance: { source: 'trail.examples' },
        },
      ]);
    });

    test('custom createContext is used when provided', async () => {
      let contextUsed = false;
      let surfaceMarkerUsed = false;

      const ctxTrail = trail('ctx.check', {
        implementation: (_input, ctx) => {
          contextUsed = ctx.extensions?.['custom'] === true;
          surfaceMarkerUsed = ctx.extensions?.[SURFACE_KEY] === 'mcp';
          return Result.ok({ ok: true });
        },
        input: z.object({}),
      });

      const app = topo('myapp', { ctxTrail });
      const tool = requireOnlyTool(
        buildTools(app, {
          createContext: () => ({
            abortSignal: new AbortController().signal,
            extensions: { custom: true },
            requestId: 'test-id',
          }),
        })
      );

      await tool.handler({}, noExtra);
      expect(contextUsed).toBe(true);
      expect(surfaceMarkerUsed).toBe(true);
    });

    test('resource overrides are forwarded to executeTrail', async () => {
      const resourceTrail = trail('resource.check', {
        implementation: (_input, ctx) =>
          Result.ok({ source: dbResource.from(ctx).source as string }),
        input: z.object({}),
        output: z.object({ source: z.string() }),
        resources: [dbResource],
      });

      const tool = requireOnlyTool(
        buildTools(topo('myapp', { dbResource, resourceTrail }), {
          resources: { 'db.main': { source: 'override' } },
        })
      );

      const result = await tool.handler({}, noExtra);
      expect(result?.isError).toBeUndefined();
      expect(parseJsonContent(result?.content[0])).toEqual({
        source: 'override',
      });
    });

    test('host-provided permit from MCP extra lands in ctx.permit', async () => {
      let observedPermit: TrailContext['permit'];
      const protectedTrail = trail('permit.read', {
        implementation: (_input, ctx) => {
          observedPermit = ctx.permit;
          return Result.ok({ ok: true });
        },
        input: z.object({}),
        output: z.object({ ok: z.boolean() }),
        permit: { scopes: ['thing:read'] },
      });
      const tool = requireOnlyTool(
        buildTools(topo('myapp', { protectedTrail }))
      );

      const result = await tool.handler(
        {},
        { permit: { actors: [], id: 'user-1', scopes: ['thing:read'] } }
      );

      expect(result.isError ?? false).toBe(false);
      expect(observedPermit).toEqual({
        actors: [],
        id: 'user-1',
        scopes: ['thing:read'],
      });
    });

    test('MCP Bearer credentials resolve through the configured permit resolver', async () => {
      let seenMetadata: Readonly<Record<string, unknown>> | undefined;
      let observedPermit: TrailContext['permit'];
      const protectedTrail = trail('permit.token', {
        implementation: (_input, ctx) => {
          observedPermit = ctx.permit;
          return Result.ok({ ok: true });
        },
        input: z.object({}),
        output: z.object({ ok: z.boolean() }),
        permit: { scopes: ['thing:read'] },
      });
      const tool = requireOnlyTool(
        buildTools(topo('myapp', { protectedTrail }), {
          resolvePermit: ({ _meta, bearerToken }) => {
            seenMetadata = _meta;
            return Result.ok(
              bearerToken === 'good'
                ? { actors: [], id: 'user-1', scopes: ['thing:read'] }
                : { actors: [], id: 'user-1', scopes: [] }
            );
          },
        })
      );

      const result = await tool.handler(
        {},
        { _meta: { credential: 'fixture' }, authorization: 'Bearer good' }
      );

      expect(result.isError ?? false).toBe(false);
      expect(seenMetadata).toEqual({ credential: 'fixture' });
      expect(observedPermit).toEqual({
        actors: [],
        admission: { by: 'resolvePermit', kind: 'verified' },
        id: 'user-1',
        scopes: ['thing:read'],
      });
    });

    test('MCP Bearer credentials without a resolver do not block public tools', async () => {
      const publicTrail = trail('permit.public', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
        output: z.object({ ok: z.boolean() }),
      });
      const tool = requireOnlyTool(buildTools(topo('myapp', { publicTrail })));

      const result = await tool.handler(
        {},
        { authorization: 'Bearer gateway-token' }
      );

      expect(result.isError ?? false).toBe(false);
      expect(parseJsonContent(result.content[0])).toEqual({ ok: true });
    });

    test('MCP Bearer credentials without a resolver fall through to the permit gate', async () => {
      const protectedTrail = trail('permit.unresolved-token', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
        output: z.object({ ok: z.boolean() }),
        permit: { scopes: ['thing:read'] },
      });
      const tool = requireOnlyTool(
        buildTools(topo('myapp', { protectedTrail }))
      );

      const result = await tool.handler(
        {},
        { authorization: 'Bearer gateway-token' }
      );

      expect(result.isError).toBe(true);
      expect(textContent(result.content[0])).toContain('No permit provided');
    });

    test('host-provided MCP permit overrides request authorization', async () => {
      let observedPermit: TrailContext['permit'];
      const protectedTrail = trail('permit.override', {
        implementation: (_input, ctx) => {
          observedPermit = ctx.permit;
          return Result.ok({ ok: true });
        },
        input: z.object({}),
        output: z.object({ ok: z.boolean() }),
        permit: { scopes: ['thing:read'] },
      });
      const tool = requireOnlyTool(
        buildTools(topo('myapp', { protectedTrail }), {
          resolvePermit: () =>
            Result.ok({
              actors: [],
              id: 'resolver-user',
              scopes: ['thing:read'],
            }),
        })
      );

      const result = await tool.handler(
        {},
        {
          authorization: 'Bearer request-token',
          permit: { actors: [], id: 'override-user', scopes: ['thing:read'] },
        }
      );

      expect(result.isError ?? false).toBe(false);
      expect(observedPermit).toEqual({
        actors: [],
        id: 'override-user',
        scopes: ['thing:read'],
      });
    });

    test('missing MCP credentials on a protected tool returns a permit error response', async () => {
      const protectedTrail = trail('permit.missing', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
        permit: { scopes: ['thing:read'] },
      });
      const tool = requireOnlyTool(
        buildTools(topo('myapp', { protectedTrail }))
      );

      const result = await tool.handler({}, noExtra);

      expect(result.isError).toBe(true);
      expect(textContent(result.content[0])).toContain('No permit provided');
    });

    test('malformed MCP authorization fails before execution', async () => {
      let invoked = false;
      const protectedTrail = trail('permit.malformed', {
        implementation: () => {
          invoked = true;
          return Result.ok({ ok: true });
        },
        input: z.object({}),
        permit: { scopes: ['thing:read'] },
      });
      const tool = requireOnlyTool(
        buildTools(topo('myapp', { protectedTrail }))
      );

      const result = await tool.handler({}, { authorization: 'Basic nope' });

      expect(result.isError).toBe(true);
      expect(textContent(result.content[0])).toContain(
        'Malformed MCP authorization'
      );
      expect(invoked).toBe(false);
    });

    test('resolved MCP permit with missing scopes returns a permit error response', async () => {
      const protectedTrail = trail('permit.scope', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
        permit: { scopes: ['thing:read'] },
      });
      const tool = requireOnlyTool(
        buildTools(topo('myapp', { protectedTrail }), {
          resolvePermit: () =>
            Result.ok({ actors: [], id: 'user-1', scopes: [] }),
        })
      );

      const result = await tool.handler({}, { authorization: 'Bearer weak' });

      expect(result.isError).toBe(true);
      expect(textContent(result.content[0])).toContain('Missing scopes');
    });
  });

  describe('blob outputs', () => {
    test('BlobRef output converts to image content', async () => {
      const blobTrail = trail('blob.image', {
        implementation: () =>
          Result.ok(
            createBlobRef({
              data: new Uint8Array([1, 2, 3]),
              mimeType: 'image/png',
              name: 'test.png',
              size: 3,
            })
          ),
        input: z.object({}),
      });

      const tool = requireOnlyTool(buildTools(topo('myapp', { blobTrail })));
      const result = await tool.handler({}, noExtra);

      expect(result?.content[0]?.type).toBe('image');
      expect(imageContent(result?.content[0]).mimeType).toBe('image/png');
      expect(imageContent(result?.content[0]).data).toBeDefined();
    });

    test('BlobRef output converts to audio content', async () => {
      const blobTrail = trail('blob.audio', {
        implementation: () =>
          Result.ok(
            createBlobRef({
              data: new Uint8Array([1, 2, 3]),
              mimeType: 'audio/wav',
              name: 'call.wav',
              size: 3,
            })
          ),
        input: z.object({}),
      });

      const tool = requireOnlyTool(buildTools(topo('myapp', { blobTrail })));
      const result = await tool.handler({}, noExtra);

      expect(result.content[0]).toEqual({
        data: 'AQID',
        mimeType: 'audio/wav',
        type: 'audio',
      });
    });

    test('BlobRef output converts to resource content for other files', async () => {
      const blobTrail = trail('blob.file', {
        implementation: () =>
          Result.ok(
            createBlobRef({
              data: new Uint8Array([1, 2, 3]),
              mimeType: 'application/pdf',
              name: 'doc.pdf',
              size: 3,
            })
          ),
        input: z.object({}),
      });

      const tool = requireOnlyTool(buildTools(topo('myapp', { blobTrail })));
      const result = await tool.handler({}, noExtra);

      expect(result.content[0]).toEqual({
        resource: {
          blob: 'AQID',
          mimeType: 'application/pdf',
          uri: 'blob://doc.pdf',
        },
        type: 'resource',
      });
      expect(
        specTypeSchemas.CallToolResult['~standard'].validate(result).issues
      ).toBeUndefined();
    });

    test('BlobRef embeds non-image streams as readable binary content', async () => {
      const bytes = new Uint8Array([4, 5, 6]);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      });
      const blobTrail = trail('blob.file-stream', {
        implementation: () =>
          Result.ok(
            createBlobRef({
              data: stream,
              mimeType: 'application/pdf',
              name: 'doc.pdf',
              size: 3,
            })
          ),
        input: z.object({}),
      });

      const tool = requireOnlyTool(buildTools(topo('myapp', { blobTrail })));
      const result = await tool.handler({}, noExtra);
      const reader = stream.getReader();
      const read = await reader.read();
      reader.releaseLock();

      expect(result.content[0]).toEqual({
        resource: {
          blob: 'BAUG',
          mimeType: 'application/pdf',
          uri: 'blob://doc.pdf',
        },
        type: 'resource',
      });
      expect(
        specTypeSchemas.CallToolResult['~standard'].validate(result).issues
      ).toBeUndefined();
      expect(read.done).toBe(true);
    });

    test('BlobRef with ReadableStream data is collected and serialized', async () => {
      const bytes = new Uint8Array([10, 20, 30]);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      });
      const blobTrail = trail('blob.stream', {
        implementation: () =>
          Result.ok(
            createBlobRef({
              data: stream,
              mimeType: 'image/gif',
              name: 'anim.gif',
              size: 3,
            })
          ),
        input: z.object({}),
      });

      const tool = requireOnlyTool(buildTools(topo('myapp', { blobTrail })));
      const result = await tool.handler({}, noExtra);

      expect(result?.content[0]?.type).toBe('image');
      expect(imageContent(result?.content[0]).mimeType).toBe('image/gif');
      expect(imageContent(result?.content[0]).data).toBeDefined();
      expect(stream.locked).toBe(false);
    });

    test('BlobRef output with outputSchema keeps structuredContent present', async () => {
      const blobTrail = trail('blob.structured', {
        implementation: () =>
          Result.ok({
            attachment: createBlobRef({
              data: new Uint8Array([1, 2, 3]),
              mimeType: 'application/pdf',
              name: 'doc.pdf',
              size: 3,
            }),
            label: 'report',
          }),
        input: z.object({}),
        output: z.object({
          attachment: blobRefSchema,
          label: z.string(),
        }),
      });

      const tool = requireOnlyTool(buildTools(topo('myapp', { blobTrail })));
      expect(tool.outputSchema).toEqual({
        properties: {
          attachment: {
            properties: {
              kind: { const: 'blob' },
              mimeType: { type: 'string' },
              name: { type: 'string' },
              size: { type: 'number' },
              uri: { type: 'string' },
            },
            required: ['kind', 'mimeType', 'name', 'size', 'uri'],
            type: 'object',
          },
          label: { type: 'string' },
        },
        required: ['attachment', 'label'],
        type: 'object',
      });

      const result = await tool.handler({}, noExtra);

      expect(result?.content).toEqual([
        {
          text: JSON.stringify({ label: 'report' }),
          type: 'text',
        },
        {
          resource: {
            blob: 'AQID',
            mimeType: 'application/pdf',
            uri: 'blob://doc.pdf',
          },
          type: 'resource',
        },
      ]);
      expect(result?.structuredContent).toEqual({
        attachment: {
          kind: 'blob',
          mimeType: 'application/pdf',
          name: 'doc.pdf',
          size: 3,
          uri: 'blob://doc.pdf',
        },
        label: 'report',
      });
    });

    test('nested BlobRef output materializes MCP content entries', async () => {
      const blobTrail = trail('blob.nested', {
        implementation: () =>
          Result.ok({
            files: [
              createBlobRef({
                data: new Uint8Array([1, 2, 3]),
                mimeType: 'image/png',
                name: 'chart.png',
                size: 3,
              }),
            ],
            label: 'gallery',
          }),
        input: z.object({}),
        output: z.object({
          files: z.array(blobRefSchema),
          label: z.string(),
        }),
      });

      const tool = requireOnlyTool(buildTools(topo('myapp', { blobTrail })));
      const result = await tool.handler({}, noExtra);

      expect(parseJsonContent(result?.content[0])).toEqual({
        files: [
          {
            kind: 'blob',
            mimeType: 'image/png',
            name: 'chart.png',
            size: 3,
            uri: 'blob://chart.png',
          },
        ],
        label: 'gallery',
      });
      expect(result?.content[1]).toMatchObject({
        mimeType: 'image/png',
        type: 'image',
      });
      expect(imageContent(result?.content[1]).data).toBeDefined();
      expect(result?.structuredContent).toEqual({
        files: [
          {
            kind: 'blob',
            mimeType: 'image/png',
            name: 'chart.png',
            size: 3,
            uri: 'blob://chart.png',
          },
        ],
        label: 'gallery',
      });
    });

    test('nested BlobRef output preserves repeated shared references', async () => {
      const attachment = createBlobRef({
        data: new Uint8Array([1, 2, 3]),
        mimeType: 'application/pdf',
        name: 'shared.pdf',
        size: 3,
      });
      const shared = { attachment };
      const descriptor = {
        kind: 'blob',
        mimeType: 'application/pdf',
        name: 'shared.pdf',
        size: 3,
        uri: 'blob://shared.pdf',
      };
      const blobTrail = trail('blob.shared-reference', {
        implementation: () => Result.ok({ first: shared, second: shared }),
        input: z.object({}),
        output: z.object({
          first: z.object({ attachment: blobRefSchema }),
          second: z.object({ attachment: blobRefSchema }),
        }),
      });

      const tool = requireOnlyTool(buildTools(topo('myapp', { blobTrail })));
      const result = await tool.handler({}, noExtra);

      expect(parseJsonContent(result?.content[0])).toEqual({
        first: { attachment: descriptor },
        second: { attachment: descriptor },
      });
      expect(result?.content.slice(1)).toEqual([
        {
          resource: {
            blob: 'AQID',
            mimeType: 'application/pdf',
            uri: 'blob://shared.pdf',
          },
          type: 'resource',
        },
        {
          resource: {
            blob: 'AQID',
            mimeType: 'application/pdf',
            uri: 'blob://shared.pdf',
          },
          type: 'resource',
        },
      ]);
      expect(result?.structuredContent).toEqual({
        first: { attachment: descriptor },
        second: { attachment: descriptor },
      });
    });

    test('nested ReadableStream BlobRef output reuses materialized shared references', async () => {
      const bytes = new Uint8Array([7, 8, 9]);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      });
      const attachment = createBlobRef({
        data: stream,
        mimeType: 'image/png',
        name: 'shared-stream.png',
        size: 3,
      });
      const shared = { attachment };
      const descriptor = {
        kind: 'blob',
        mimeType: 'image/png',
        name: 'shared-stream.png',
        size: 3,
        uri: 'blob://shared-stream.png',
      };
      const blobTrail = trail('blob.shared-stream-reference', {
        implementation: () => Result.ok({ group: [shared, shared] }),
        input: z.object({}),
        output: z.object({
          group: z.array(z.object({ attachment: blobRefSchema })),
        }),
      });

      const tool = requireOnlyTool(buildTools(topo('myapp', { blobTrail })));
      const result = await tool.handler({}, noExtra);
      const imageContents = result?.content.slice(1);

      expect(parseJsonContent(result?.content[0])).toEqual({
        group: [{ attachment: descriptor }, { attachment: descriptor }],
      });
      expect(imageContents).toHaveLength(2);
      expect(imageContents?.[0]).toMatchObject({
        mimeType: 'image/png',
        type: 'image',
      });
      expect(imageContents?.[1]).toMatchObject({
        mimeType: 'image/png',
        type: 'image',
      });
      expect(imageContent(imageContents?.[0]).data).toBe(
        imageContent(imageContents?.[1]).data
      );
      expect(stream.locked).toBe(false);
    });

    test('nested BlobRef output cuts true cycles without dropping blob content', async () => {
      const attachment = createBlobRef({
        data: new Uint8Array([1, 2, 3]),
        mimeType: 'application/pdf',
        name: 'cycle.pdf',
        size: 3,
      });
      const cyclic: Record<string, unknown> = { attachment };
      cyclic['self'] = cyclic;
      const descriptor = {
        kind: 'blob',
        mimeType: 'application/pdf',
        name: 'cycle.pdf',
        size: 3,
        uri: 'blob://cycle.pdf',
      };
      const blobTrail = trail('blob.cycle', {
        implementation: () => Result.ok(cyclic),
        input: z.object({}),
        output: z.any(),
      });

      const tool = requireOnlyTool(buildTools(topo('myapp', { blobTrail })));
      const result = await tool.handler({}, noExtra);

      expect(parseJsonContent(result?.content[0])).toEqual({
        self: { attachment: descriptor },
      });
      expect(result?.content.slice(1)).toEqual([
        {
          resource: {
            blob: 'AQID',
            mimeType: 'application/pdf',
            uri: 'blob://cycle.pdf',
          },
          type: 'resource',
        },
        {
          resource: {
            blob: 'AQID',
            mimeType: 'application/pdf',
            uri: 'blob://cycle.pdf',
          },
          type: 'resource',
        },
      ]);
      expect(result?.structuredContent).toEqual({
        data: {
          attachment: descriptor,
          self: undefined,
        },
      });
    });
  });

  describe('tool-name collision detection', () => {
    test('returns Err on trails that produce the same derived tool name', () => {
      const dotTrail = trail('foo.bar', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
      });
      const underscoreTrail = trail('foo_bar', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
      });

      const app = topo('myapp', { dotTrail, underscoreTrail });
      const result = deriveMcpTools(app);
      expect(result.isErr()).toBe(true);
      expect(result.error?.message).toMatch(/tool-name collision/i);
    });

    test('returns Err on trails where hyphen and underscore collide', () => {
      const hyphenTrail = trail('foo-bar', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
      });
      const underscoreTrail = trail('foo_bar', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
      });

      const app = topo('myapp', { hyphenTrail, underscoreTrail });
      const result = deriveMcpTools(app);
      expect(result.isErr()).toBe(true);
      expect(result.error?.message).toMatch(/tool-name collision/i);
    });

    test('returns Ok when trail names are distinct after normalization', () => {
      const fooTrail = trail('foo', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
      });
      const barTrail = trail('bar', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
      });

      const app = topo('myapp', { barTrail, fooTrail });
      const result = deriveMcpTools(app);
      expect(result.isOk()).toBe(true);
    });
  });

  describe('end-to-end', () => {
    test('full pipeline from trail to MCP response', async () => {
      const greetTrail = trail('greet', {
        description: 'Greet someone',
        idempotent: true,
        implementation: (input) =>
          Result.ok({ greeting: `Hello, ${input.name}!` }),
        input: z.object({ name: z.string() }),
        intent: 'read',
        output: z.object({ greeting: z.string() }),
      });

      const tool = requireOnlyTool(buildTools(topo('testapp', { greetTrail })));

      expect(tool).toMatchObject({
        annotations: {
          idempotentHint: true,
          readOnlyHint: true,
        },
        description: 'Greet someone',
        name: 'testapp_greet',
      });
      expect(tool.inputSchema['type']).toBe('object');

      const successResult = await tool.handler({ name: 'World' }, noExtra);
      expect(successResult?.isError).toBeUndefined();
      expect(parseJsonContent(successResult?.content[0])).toEqual({
        greeting: 'Hello, World!',
      });
      expect(successResult?.structuredContent).toEqual({
        greeting: 'Hello, World!',
      });

      const errorResult = await tool.handler({}, noExtra);
      expect(errorResult?.isError).toBe(true);
    });
  });

  describe('established graph enforcement', () => {
    test('returns Err when draft contamination remains', () => {
      const draftTrail = trail('entity.export', {
        composes: ['_draft.entity.prepare'],
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
      });

      const result = deriveMcpTools(topo('myapp', { draftTrail }));

      expect(result.isErr()).toBe(true);
      expect(result.error?.message).toMatch(/draft/i);
    });
  });
});
