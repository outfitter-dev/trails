/* oxlint-disable require-await -- implementations satisfy async interface without awaiting */
import { describe, test, expect } from 'bun:test';

import { z } from 'zod';

import { run } from '../run';
import { InternalError, NotFoundError, ValidationError } from '../errors';
import { executeTrail } from '../execute';
import type { Layer } from '../layer';
import { Result } from '../result';
import { resource } from '../resource';
import { signal } from '../signal';
import { topo } from '../topo';
import { trail } from '../trail';
import type { TrailContext, TrailContextInit } from '../types';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const echoTrail = trail('echo', {
  implementation: (input) => Result.ok({ value: input.value }),
  input: z.object({ value: z.string() }),
  output: z.object({ value: z.string() }),
});

const throwingTrail = trail('throws', {
  implementation: () => {
    throw new Error('kaboom');
  },
  input: z.object({}),
});

const testTopo = topo('test', { echoTrail, throwingTrail });

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('run', () => {
  describe('happy path', () => {
    test('executes by ID and returns Result.ok with expected value', async () => {
      const result = await run(testTopo, 'echo', { value: 'hello' });

      expect(result.isOk()).toBe(true);
      expect(result.unwrap()).toEqual({ value: 'hello' });
    });

    test('passes resource overrides through to executeTrail', async () => {
      const id = `run.resource.${Bun.randomUUIDv7()}`;
      const db = resource(id, {
        create: () => Result.ok({ source: 'factory' }),
      });
      const searchTrail = trail('search', {
        implementation: (_input, ctx) =>
          Result.ok({ source: db.from(ctx).source }),
        input: z.object({}),
        output: z.object({ source: z.string() }),
        resources: [db],
      });
      const searchTopo = topo('resource-test', { searchTrail });

      const result = await run(
        searchTopo,
        'search',
        {},
        {
          resources: { [id]: { source: 'override' } },
        }
      );

      expect(result.isOk()).toBe(true);
      expect(result.unwrap()).toEqual({ source: 'override' });
    });
  });

  describe('not found', () => {
    test('returns NotFoundError for unknown trail ID', async () => {
      const result = await run(testTopo, 'nonexistent', {});

      expect(result.isErr()).toBe(true);
      expect(result.error).toBeInstanceOf(NotFoundError);
      expect(result.error.message).toContain('nonexistent');
      expect(result.error.message).toContain('test');
    });
  });

  describe('validation', () => {
    test('returns ValidationError for invalid input', async () => {
      const result = await run(testTopo, 'echo', { value: 42 });

      expect(result.isErr()).toBe(true);
      expect(result.error).toBeInstanceOf(ValidationError);
    });
  });

  describe('layers', () => {
    test('layer composition works through run', async () => {
      const log: string[] = [];
      const layer: Layer = {
        name: 'test-layer',
        wrap(_trail, impl) {
          return async (input, ctx) => {
            log.push('before');
            const r = await impl(input, ctx);
            log.push('after');
            return r;
          };
        },
      };

      const result = await run(
        testTopo,
        'echo',
        { value: 'x' },
        { layers: [layer] }
      );

      expect(result.isOk()).toBe(true);
      expect(log).toEqual(['before', 'after']);
    });

    test('forwards topo.layers by default once at the outermost scope', async () => {
      const log: string[] = [];
      let topoCalls = 0;
      const makeLayer = (label: string, onWrap?: () => void): Layer => ({
        name: label,
        wrap(_trail, impl) {
          return async (input, ctx) => {
            onWrap?.();
            log.push(`${label}:before`);
            const r = await impl(input, ctx);
            log.push(`${label}:after`);
            return r;
          };
        },
      });
      const topoLayer = makeLayer('topo', () => {
        topoCalls += 1;
      });
      const surfaceLayer = makeLayer('surface');
      const trailLayer = makeLayer('trail');
      const execLayer = makeLayer('exec');

      const scopedTrail = trail('scoped', {
        implementation: (input) => {
          log.push(`impl:${input.value}`);
          return Result.ok({ value: input.value.toUpperCase() });
        },
        input: z.object({ value: z.string() }),
        layers: [trailLayer],
        output: z.object({ value: z.string() }),
      });
      const layeredTopo = topo(
        'layered-run',
        { scopedTrail },
        { layers: [topoLayer] }
      );

      const result = await run(
        layeredTopo,
        'scoped',
        { value: 'hello' },
        { layers: [execLayer], surfaceLayers: [surfaceLayer] }
      );

      expect(result.isOk()).toBe(true);
      expect(result.unwrap()).toEqual({ value: 'HELLO' });
      expect(topoCalls).toBe(1);
      expect(log).toEqual([
        'topo:before',
        'surface:before',
        'trail:before',
        'exec:before',
        'impl:hello',
        'exec:after',
        'trail:after',
        'surface:after',
        'topo:after',
      ]);
    });

    test('preserves explicit empty topoLayers: [] and nonempty overrides', async () => {
      const log: string[] = [];
      const makeLayer = (label: string): Layer => ({
        name: label,
        wrap(_trail, impl) {
          return async (input, ctx) => {
            log.push(label);
            return await impl(input, ctx);
          };
        },
      });
      const authoredLayer = makeLayer('authored-topo');
      const overrideLayer = makeLayer('override-topo');
      const trailLayer = makeLayer('trail');

      const itemTrail = trail('item', {
        implementation: (input) => Result.ok({ value: input.value }),
        input: z.object({ value: z.string() }),
        layers: [trailLayer],
        output: z.object({ value: z.string() }),
      });
      const app = topo(
        'override-test',
        { itemTrail },
        { layers: [authoredLayer] }
      );

      const emptyOverride = await run(
        app,
        'item',
        { value: 'empty' },
        { topoLayers: [] }
      );
      expect(emptyOverride.isOk()).toBe(true);
      expect(emptyOverride.unwrap()).toEqual({ value: 'empty' });
      expect(log).toEqual(['trail']);

      log.length = 0;
      const customOverride = await run(
        app,
        'item',
        { value: 'custom' },
        { topoLayers: [overrideLayer] }
      );
      expect(customOverride.isOk()).toBe(true);
      expect(customOverride.unwrap()).toEqual({ value: 'custom' });
      expect(log).toEqual(['override-topo', 'trail']);
    });

    test('does not double-apply topo layers across ctx.compose or ctx.fire', async () => {
      const log: string[] = [];
      const topoLayer: Layer = {
        name: 'topo-wrap',
        wrap(t, impl) {
          return async (input, ctx) => {
            log.push(`topo:before:${t.id}`);
            const r = await impl(input, ctx);
            log.push(`topo:after:${t.id}`);
            return r;
          };
        },
      };
      const doneSignal = signal('job.done', {
        payload: z.object({ id: z.string() }),
      });
      const childTrail = trail('child', {
        implementation: (input) => {
          log.push(`impl:child:${input.id}`);
          return Result.ok({ child: input.id });
        },
        input: z.object({ id: z.string() }),
        output: z.object({ child: z.string() }),
      });
      const consumerTrail = trail('consumer', {
        implementation: (input) => {
          log.push(`impl:consumer:${input.id}`);
          return Result.ok({ consumed: input.id });
        },
        input: z.object({ id: z.string() }),
        on: ['job.done'],
      });
      const parentTrail = trail('parent', {
        composes: ['child'],
        fires: ['job.done'],
        implementation: async (input, ctx) => {
          log.push(`impl:parent:${input.id}`);
          const child = await ctx.compose('child', { id: input.id });
          if (child.isErr()) {
            return child;
          }
          await ctx.fire?.(doneSignal, { id: input.id });
          return Result.ok({ ok: true });
        },
        input: z.object({ id: z.string() }),
        output: z.object({ ok: z.boolean() }),
      });

      const app = topo(
        'compose-fire-topo',
        { childTrail, consumerTrail, doneSignal, parentTrail },
        { layers: [topoLayer] }
      );

      const result = await run(app, 'parent', { id: '42' });

      expect(result.isOk()).toBe(true);
      expect(result.unwrap()).toEqual({ ok: true });
      expect(log).toEqual([
        'topo:before:parent',
        'impl:parent:42',
        'topo:before:child',
        'impl:child:42',
        'topo:after:child',
        'topo:after:parent',
        'topo:before:consumer',
        'impl:consumer:42',
        'topo:after:consumer',
      ]);
    });

    test('leaves low-level executeTrail without automatic topo.layers discovery', async () => {
      const log: string[] = [];
      const topoLayer: Layer = {
        name: 'topo-only',
        wrap(_t, impl) {
          return async (input, ctx) => {
            log.push('topo-only');
            return await impl(input, ctx);
          };
        },
      };
      const target = trail('direct', {
        implementation: (input) => Result.ok({ value: input.value }),
        input: z.object({ value: z.string() }),
        output: z.object({ value: z.string() }),
      });
      const app = topo('direct-app', { target }, { layers: [topoLayer] });

      const direct = await executeTrail(
        target,
        { value: 'raw' },
        { topo: app }
      );
      expect(direct.isOk()).toBe(true);
      expect(log).toEqual([]);

      const headless = await run(app, 'direct', { value: 'headless' });
      expect(headless.isOk()).toBe(true);
      expect(log).toEqual(['topo-only']);
    });
  });

  describe('context', () => {
    test('context overrides work through run', async () => {
      let capturedCtx: TrailContext | undefined;
      const ctxTrail = trail('ctx-run-test', {
        implementation: (_input, ctx) => {
          capturedCtx = ctx;
          return Result.ok(null);
        },
        input: z.object({}),
      });

      const ctxTopo = topo('ctx-test', { ctxTrail });
      await run(
        ctxTopo,
        'ctx-run-test',
        {},
        { ctx: { requestId: 'override-id' } }
      );

      expect(capturedCtx?.requestId).toBe('override-id');
    });

    test('createContext factory works through run', async () => {
      let capturedCtx: TrailContext | undefined;
      const ctxTrail = trail('factory-run-test', {
        implementation: (_input, ctx) => {
          capturedCtx = ctx;
          return Result.ok(null);
        },
        input: z.object({}),
      });

      const ctxTopo = topo('factory-test', { ctxTrail });
      const customCtx: TrailContextInit = {
        abortSignal: new AbortController().signal,
        cwd: '/custom',
        requestId: 'factory-id',
      };

      await run(
        ctxTopo,
        'factory-run-test',
        {},
        { createContext: () => customCtx }
      );

      expect(capturedCtx?.requestId).toBe('factory-id');
      expect(capturedCtx?.cwd).toBe('/custom');
    });
  });

  describe('error handling', () => {
    test('never throws — exceptions become InternalError', async () => {
      const result = await run(testTopo, 'throws', {});

      expect(result.isErr()).toBe(true);
      expect(result.error).toBeInstanceOf(InternalError);
      expect(result.error.message).toBe('kaboom');
    });
  });
});
