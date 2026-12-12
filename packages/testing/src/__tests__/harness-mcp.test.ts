import { describe, expect, test } from 'bun:test';

import { CancelledError, resource, Result, topo, trail } from '@ontrails/core';
import { deriveToolName } from '@ontrails/mcp';
import { z } from 'zod';

import { createMcpHarness } from '../harness-mcp.js';

describe('createMcpHarness', () => {
  test('rejects a pre-aborted tool call without invoking the trail', async () => {
    let invocations = 0;
    const controller = new AbortController();
    controller.abort(new Error('cancel before call'));
    const cancellable = trail('cancel.preaborted', {
      implementation: () => {
        invocations += 1;
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
    });
    const graph = topo('test-app', { cancellable });
    const harness = createMcpHarness({
      extra: { abortSignal: controller.signal },
      graph,
    });

    try {
      await expect(
        harness.callTool(deriveToolName(graph.name, cancellable.id), {})
      ).rejects.toThrow('cancel before call');
      expect(invocations).toBe(0);
    } finally {
      await harness.close();
    }
  });

  test('cancels an in-flight tool through the server request signal', async () => {
    const started = Promise.withResolvers<AbortSignal>();
    const cancelled = Promise.withResolvers<true>();
    const controller = new AbortController();
    const cancellable = trail('cancel.inflight', {
      implementation: async (_input, ctx) => {
        const serverCancelled = Promise.withResolvers<true>();
        started.resolve(ctx.abortSignal);
        ctx.abortSignal.addEventListener(
          'abort',
          () => serverCancelled.resolve(true),
          {
            once: true,
          }
        );
        await serverCancelled.promise;
        cancelled.resolve(true);
        return Result.err(new CancelledError('server request cancelled'));
      },
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
    });
    const graph = topo('test-app', { cancellable });
    const harness = createMcpHarness({
      extra: { abortSignal: controller.signal },
      graph,
    });

    try {
      const call = harness.callTool(
        deriveToolName(graph.name, cancellable.id),
        {}
      );
      const serverSignal = await started.promise;
      expect(serverSignal).not.toBe(controller.signal);
      controller.abort(new Error('cancel in flight'));
      await expect(call).rejects.toThrow('cancel in flight');
      await expect(cancelled.promise).resolves.toBe(true);
      expect(serverSignal.aborted).toBe(true);
    } finally {
      await harness.close();
    }
  });

  test('threads resource overrides through MCP rendering options', async () => {
    const dbResource = resource('db.main', {
      create: () => Result.ok({ source: 'factory' }),
    });
    const readResource = trail('resource.read', {
      implementation: (_input, ctx) =>
        Result.ok({ source: dbResource.from(ctx).source as string }),
      input: z.object({}),
      output: z.object({ source: z.string() }),
      resources: [dbResource],
    });
    const graph = topo('test-app', { dbResource, readResource });
    const harness = createMcpHarness({
      graph,
      resources: {
        'db.main': { source: 'override' },
      },
    });

    const result = await harness.callTool(
      deriveToolName(graph.name, readResource.id),
      {}
    );

    expect(result.isError).toBe(false);
    expect(JSON.stringify(result.content)).toContain('override');
  });

  test('forwards authorization through the harness so bearer-token permits enforce', async () => {
    // Regression for TRL-1176: the harness used to drop authorization and
    // permit from options.extra, so permit-guarded tools always failed with
    // "No permit provided" even for valid tokens. Permits resolve per request
    // from the bearer credential; there is no protocol session id (TRL-1458).
    const protectedTrail = trail('permit.guarded', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
      permit: { scopes: ['thing:read'] },
    });
    const graph = topo('test-app', { protectedTrail });
    const buildHarness = (authorization: string) =>
      createMcpHarness({
        extra: { authorization },
        graph,
        resolvePermit: ({ bearerToken }) =>
          Result.ok(
            bearerToken === 'admin-token'
              ? { actors: [], id: 'admin', scopes: ['thing:read'] }
              : { actors: [], id: 'guest', scopes: [] }
          ),
      });
    const toolName = deriveToolName(graph.name, protectedTrail.id);

    const accepted = await buildHarness('Bearer admin-token').callTool(
      toolName,
      {}
    );
    expect(accepted.isError).toBe(false);
    expect(JSON.stringify(accepted.content)).toContain('true');

    const rejected = await buildHarness('Bearer guest-token').callTool(
      toolName,
      {}
    );
    expect(rejected.isError).toBe(true);
    expect(JSON.stringify(rejected.content)).toContain('Missing scopes');
  });

  test('forwards an explicit permit from options.extra', async () => {
    const protectedTrail = trail('permit.direct', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
      permit: { scopes: ['thing:read'] },
    });
    const graph = topo('test-app', { protectedTrail });
    const harness = createMcpHarness({
      extra: { permit: { actors: [], id: 'direct', scopes: ['thing:read'] } },
      graph,
    });

    const result = await harness.callTool(
      deriveToolName(graph.name, protectedTrail.id),
      {}
    );

    expect(result.isError).toBe(false);
  });
});
