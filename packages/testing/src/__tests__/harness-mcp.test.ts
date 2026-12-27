import { describe, expect, test } from 'bun:test';

import { CancelledError, resource, Result, topo, trail } from '@ontrails/core';
import { deriveToolName } from '@ontrails/mcp';
import { z } from 'zod';

import { createMcpHarness } from '../harness-mcp.js';

describe('createMcpHarness', () => {
  test('passes progress on with its message, and without an unknown total', async () => {
    const report = trail('report.progress', {
      implementation: (_input, ctx) => {
        const ts = '2026-01-01T00:00:00.000Z';
        ctx.progress?.({ current: 1, message: 'One', ts, type: 'progress' });
        ctx.progress?.({ current: 2, total: 2, ts, type: 'progress' });
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
    });
    const graph = topo('test-app', { report });
    const sent: unknown[][] = [];
    const harness = createMcpHarness({
      extra: {
        progressToken: 'tok-1',
        sendProgress: (...args) => {
          sent.push(args);
          return Promise.resolve();
        },
      },
      graph,
    });

    try {
      await harness.callTool(deriveToolName(graph.name, report.id), {});
      expect(sent).toEqual([
        [1, undefined, 'One'],
        [2, 2, undefined],
      ]);
    } finally {
      await harness.close();
    }
  });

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

  test.each([
    ['host', 'Basic rejected', 'Malformed MCP authorization'],
    ['network', 'Bearer unverified', 'no permit resolver'],
  ] as const)(
    'rejects invalid credentials on a public %s tool without a resolver',
    async (credentialPosture, authorization, message) => {
      let calls = 0;
      const read = trail('public.read', {
        implementation: () => {
          calls += 1;
          return Result.ok({ ok: true });
        },
        input: z.object({}),
        output: z.object({ ok: z.boolean() }),
      });
      const graph = topo('public-tool', { read });
      const harness = createMcpHarness({
        credentialPosture,
        extra: { authorization },
        graph,
      });
      try {
        const result = await harness.callTool(
          deriveToolName(graph.name, read.id),
          {}
        );
        expect(result.isError).toBe(true);
        expect(JSON.stringify(result.content)).toContain(message);
        expect(calls).toBe(0);
      } finally {
        await harness.close();
      }
    }
  );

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

  test('forwards opaque authorization and untrusted metadata to policy once', async () => {
    const observed: unknown[] = [];
    const read = trail('credential.read', {
      implementation: (_input, ctx) => Result.ok({ id: ctx.permit?.id }),
      input: z.object({}),
    });
    const graph = topo('opaque', { read });
    const harness = createMcpHarness({
      credentialPosture: 'network',
      extra: {
        _meta: { authorization: 'untrusted' },
        authorization: 'org-key',
        permit: { actors: [], id: 'seed', scopes: [] },
      },
      graph,
      resolvePermit: (candidate) => {
        observed.push(candidate);
        return Result.ok({ actors: [], id: 'verified', scopes: [] });
      },
    });
    try {
      const result = await harness.callTool(
        deriveToolName(graph.name, read.id),
        {}
      );
      expect(result.isError).toBe(false);
      expect(JSON.stringify(result.content)).toContain('verified');
      expect(observed).toEqual([
        {
          _meta: { authorization: 'untrusted' },
          authorization: 'org-key',
          bearerToken: undefined,
        },
      ]);
    } finally {
      await harness.close();
    }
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

  test('delivers an explicit host permit without verified admission', async () => {
    const protectedTrail = trail('permit.host', {
      implementation: (_input, ctx) =>
        Result.ok({
          admission: ctx.permit?.admission?.kind ?? 'none',
          id: ctx.permit?.id ?? 'anonymous',
        }),
      input: z.object({}),
      output: z.object({ admission: z.string(), id: z.string() }),
      permit: { scopes: ['thing:read'] },
    });
    const graph = topo('test-app', { protectedTrail });
    const harness = createMcpHarness({
      extra: { permit: { actors: [], id: 'host', scopes: ['thing:read'] } },
      graph,
      resolvePermit: () =>
        Result.ok({ actors: [], id: 'resolved', scopes: ['thing:read'] }),
    });

    try {
      const result = await harness.callTool(
        deriveToolName(graph.name, protectedTrail.id),
        {}
      );
      expect(result.structuredContent).toEqual({
        admission: 'asserted',
        id: 'host',
      });
    } finally {
      await harness.close();
    }
  });

  test('verifies a launch token through the supplied resolver', async () => {
    const protectedTrail = trail('permit.launch', {
      implementation: (_input, ctx) =>
        Result.ok({
          admission: ctx.permit?.admission?.kind ?? 'none',
          id: ctx.permit?.id ?? 'anonymous',
        }),
      input: z.object({}),
      output: z.object({ admission: z.string(), id: z.string() }),
      permit: { scopes: ['thing:read'] },
    });
    const graph = topo('test-app', { protectedTrail });
    const harness = createMcpHarness({
      graph,
      launchCredentials: { token: 'launch-token' },
      resolvePermit: ({ bearerToken }) =>
        Result.ok(
          bearerToken === undefined
            ? null
            : { actors: [], id: bearerToken, scopes: ['thing:read'] }
        ),
    });

    try {
      const result = await harness.callTool(
        deriveToolName(graph.name, protectedTrail.id),
        {}
      );
      expect(result.structuredContent).toEqual({
        admission: 'verified',
        id: 'launch-token',
      });
    } finally {
      await harness.close();
    }
  });

  test('refuses a launch token when no verifier is configured', async () => {
    let calls = 0;
    const publicTrail = trail('thing.open', {
      implementation: () => {
        calls += 1;
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
      permit: 'public',
    });
    const graph = topo('test-app', { publicTrail });
    const harness = createMcpHarness({
      graph,
      launchCredentials: { token: 'launch-token' },
    });

    try {
      const result = await harness.callTool(
        deriveToolName(graph.name, publicTrail.id),
        {}
      );
      expect(result.isError).toBe(true);
      expect(calls).toBe(0);
    } finally {
      await harness.close();
    }
  });
});
