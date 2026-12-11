import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { NotFoundError, Result, topo, trail } from '@ontrails/core';
import type { AnyTrail } from '@ontrails/core';
import { z } from 'zod';

import { deriveCliCommands } from '../build.js';
import type { ActionResultContext } from '../build.js';
import { outputModePreset } from '../flags.js';
import { createOnResult, defaultOnResult } from '../on-result.js';
import { textRenderer } from '../text-renderer.js';
import type { CliTextRendererMap } from '../text-renderer.js';

const stubTrail = (id = 'doctor') =>
  ({ id, kind: 'trail' }) as ActionResultContext['trail'];

const makeContext = (
  overrides: Partial<ActionResultContext> = {}
): ActionResultContext => ({
  args: {},
  flags: {},
  input: {},
  result: Result.ok({ ok: true, summary: 'All checks passed' }),
  topoName: 'dispatch',
  trail: stubTrail(),
  ...overrides,
});

describe('per-trail CLI text renderers', () => {
  let written: string[];
  let originalWrite: typeof process.stdout.write;
  let originalEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    written = [];
    originalEnv = { ...process.env };
    originalWrite = process.stdout.write;
    process.stdout.write = ((chunk: string | Uint8Array) => {
      written.push(
        typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk)
      );
      return true;
    }) as typeof process.stdout.write;
  });

  afterEach(() => {
    process.stdout.write = originalWrite;
    process.env = originalEnv;
  });

  describe('defaultOnResult and createOnResult', () => {
    test('invokes registered text renderer in text mode instead of JSON.stringify', async () => {
      const renderers: CliTextRendererMap = {
        doctor: (value: { ok: boolean; summary: string }, ctx) =>
          `[${ctx.topoName}:${ctx.trail.id}] ${value.ok ? 'OK' : 'FAIL'} - ${value.summary}`,
      };

      await defaultOnResult(makeContext(), { textRenderers: renderers });
      expect(written.join('')).toBe(
        '[dispatch:doctor] OK - All checks passed\n'
      );
    });

    test('supports async renderers, pre-terminated newlines, empty strings, and void return', async () => {
      const renderers: CliTextRendererMap = {
        asyncTrail: (value: { label: string }) =>
          Promise.resolve(`async: ${value.label}\n`),
        emptyTrail: () => '',
        voidTrail: (value: { note: string }) => {
          process.stdout.write(`direct: ${value.note}\n`);
        },
      };

      await defaultOnResult(
        makeContext({
          result: Result.ok({ label: 'done' }),
          trail: stubTrail('asyncTrail'),
        }),
        { textRenderers: renderers }
      );
      await defaultOnResult(
        makeContext({
          result: Result.ok({ hidden: true }),
          trail: stubTrail('emptyTrail'),
        }),
        { textRenderers: renderers }
      );
      await defaultOnResult(
        makeContext({
          result: Result.ok({ note: 'written' }),
          trail: stubTrail('voidTrail'),
        }),
        { textRenderers: renderers }
      );

      expect(written).toEqual(['async: done\n', 'direct: written\n']);
    });

    test('bypasses text renderer when --json, --jsonl, --output, or topo env selects structured output', async () => {
      let called = 0;
      const renderers: CliTextRendererMap = {
        doctor: () => {
          called += 1;
          return 'SHOULD_NOT_APPEAR';
        },
      };
      const payload = { ok: true, summary: 'healthy' };

      await defaultOnResult(
        makeContext({ flags: { json: true }, result: Result.ok(payload) }),
        { textRenderers: renderers }
      );
      await defaultOnResult(
        makeContext({
          flags: { jsonl: true },
          result: Result.ok([payload, { ok: false, summary: 'warn' }]),
        }),
        { textRenderers: renderers }
      );
      await defaultOnResult(
        makeContext({ flags: { output: 'json' }, result: Result.ok(payload) }),
        { textRenderers: renderers }
      );
      process.env['DISPATCH_JSONL'] = '1';
      await defaultOnResult(makeContext({ result: Result.ok(payload) }), {
        textRenderers: renderers,
      });

      expect(called).toBe(0);
      expect(written.join('')).toBe(
        `${JSON.stringify(payload, null, 2)}\n` +
          `${JSON.stringify(payload)}\n` +
          `${JSON.stringify({ ok: false, summary: 'warn' })}\n` +
          `${JSON.stringify(payload, null, 2)}\n` +
          `${JSON.stringify(payload)}\n`
      );
    });

    test('invokes text renderer when --output text overrides topo JSON env var', async () => {
      process.env['DISPATCH_JSON'] = '1';
      const onResult = createOnResult({
        textRenderers: {
          doctor: (value: { ok: boolean }) => (value.ok ? 'PASS' : 'FAIL'),
        },
      });

      await onResult(makeContext({ flags: { output: 'text' } }));
      expect(written.join('')).toBe('PASS\n');
    });

    test('falls back to existing formatting for trails without a registered renderer and ignores Object.prototype keys', async () => {
      const renderers: CliTextRendererMap = {
        doctor: () => 'custom',
      };

      await defaultOnResult(
        makeContext({
          result: Result.ok({ a: 1 }),
          trail: stubTrail('other'),
        }),
        { textRenderers: renderers }
      );
      await defaultOnResult(
        makeContext({
          result: Result.ok('plain string'),
          trail: stubTrail('toString'),
        }),
        { textRenderers: renderers }
      );

      expect(written.join('')).toBe(
        `${JSON.stringify({ a: 1 }, null, 2)}\nplain string\n`
      );
    });

    test('explicit options.textRenderers overrides or opts out of ctx.textRenderers per trail', async () => {
      const ctxRenderers: CliTextRendererMap = {
        doctor: () => 'from-context',
        setup: () => 'setup-from-context',
      };

      await defaultOnResult(
        makeContext({
          textRenderers: ctxRenderers,
          trail: stubTrail('doctor'),
        }),
        {
          textRenderers: {
            doctor: () => 'from-override',
          },
        }
      );
      await defaultOnResult(
        makeContext({
          result: Result.ok({ step: 1 }),
          textRenderers: ctxRenderers,
          trail: stubTrail('setup'),
        }),
        {
          textRenderers: {
            setup: undefined,
          },
        }
      );

      expect(written.join('')).toBe(
        `from-override\n${JSON.stringify({ step: 1 }, null, 2)}\n`
      );
    });

    test('skips renderer when streamed is true or result is Err', async () => {
      let called = 0;
      const renderers: CliTextRendererMap = {
        doctor: () => {
          called += 1;
          return 'rendered';
        },
      };

      await defaultOnResult(makeContext({ streamed: true }), {
        textRenderers: renderers,
      });
      await expect(
        defaultOnResult(
          makeContext({ result: Result.err(new NotFoundError('missing')) }),
          { textRenderers: renderers }
        )
      ).rejects.toThrow('missing');

      expect(called).toBe(0);
      expect(written).toEqual([]);
    });
  });

  describe('typed trail integration via deriveCliCommands', () => {
    test('infers trail output types via textRenderer() and handles text, --json, --jsonl, --all, and fallback', async () => {
      const doctor = trail('doctor', {
        implementation: () => Result.ok({ checks: 2, ok: true }),
        input: z.object({}),
        output: z.object({ checks: z.number(), ok: z.boolean() }),
      });
      const setup = trail('setup', {
        implementation: () => Result.ok({ configured: true }),
        input: z.object({}),
        output: z.object({ configured: z.boolean() }),
      });
      const itemsList = trail('items.list', {
        implementation: (input: { cursor?: string | undefined }) =>
          input.cursor === 'p2'
            ? Result.ok({ hasMore: false, items: ['b'] })
            : Result.ok({ hasMore: true, items: ['a'], nextCursor: 'p2' }),
        input: z.object({ cursor: z.string().optional() }),
        output: z.object({
          hasMore: z.boolean(),
          items: z.array(z.string()),
          nextCursor: z.string().optional(),
        }),
      });
      const app = topo('dispatch', { doctor, itemsList, setup });

      let listRenderCount = 0;
      const commands = deriveCliCommands(app, {
        presets: [outputModePreset()],
        textRenderers: {
          [doctor.id]: textRenderer(doctor, (report) => {
            const checksCount: number = report.checks;
            return `doctor: ${report.ok ? 'healthy' : 'failing'} (${checksCount} checks)`;
          }),
          [itemsList.id]: textRenderer(itemsList, (page) => {
            listRenderCount += 1;
            return `items: ${page.items.join(', ')}`;
          }),
        },
      }).unwrap();

      const doctorCmd = commands.find((c) => c.trail.id === 'doctor');
      const setupCmd = commands.find((c) => c.trail.id === 'setup');
      const itemsCmd = commands.find((c) => c.trail.id === 'items.list');

      await doctorCmd?.execute({}, {});
      await doctorCmd?.execute({}, { json: true });
      await setupCmd?.execute({}, {});
      await itemsCmd?.execute({}, { all: true });
      await itemsCmd?.execute({}, { all: true, jsonl: true });

      expect(listRenderCount).toBe(1);
      expect(written.join('')).toBe(
        'doctor: healthy (2 checks)\n' +
          `${JSON.stringify({ checks: 2, ok: true }, null, 2)}\n` +
          `${JSON.stringify({ configured: true }, null, 2)}\n` +
          'items: a, b\n' +
          '"a"\n"b"\n'
      );
    });

    test('textRenderer infers implementation-only output and rejects non-string/void returns', async () => {
      const inferred = trail('inferred', {
        implementation: () => Result.ok({ count: 3, label: 'ok' }),
        input: z.object({}),
      });
      const erased = stubTrail('erased') as unknown as AnyTrail;
      const fn = textRenderer(erased, (value) => {
        // @ts-expect-error -- value must remain unknown, not any
        const _unsafe: string = value;
        return String(_unsafe);
      });
      const inferredFn = textRenderer(
        inferred,
        (value, ctx) => `${ctx.topoName}:${value.label}:${value.count}`
      );
      // @ts-expect-error -- renderer must return string | undefined | void (or Promise)
      const _badReturn: CliTextRendererMap = { bad: () => 42 };
      void _badReturn;

      expect(typeof fn).toBe('function');
      expect(await inferredFn({ count: 3, label: 'ok' }, makeContext())).toBe(
        'dispatch:ok:3'
      );
    });
  });
});
