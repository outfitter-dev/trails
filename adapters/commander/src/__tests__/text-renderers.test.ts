import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import {
  NotFoundError,
  Result,
  deriveTrailVersionMarkers,
  forkVersion,
  surfaceOverlay,
  topo,
  trail,
} from '@ontrails/core';
import { paginatedOutput } from '@ontrails/core/patterns';
import { defaultOnResult, outputModePreset, textRenderer } from '@ontrails/cli';
import { z } from 'zod';

import { createProgram } from '../surface.js';

describe('@ontrails/commander per-trail textRenderers', () => {
  let stdout: string[];
  let stderr: string[];
  let origStdoutWrite: typeof process.stdout.write;
  let origStderrWrite: typeof process.stderr.write;
  let origExit: typeof process.exit;
  let origEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    stdout = [];
    stderr = [];
    origEnv = { ...process.env };
    origStdoutWrite = process.stdout.write;
    origStderrWrite = process.stderr.write;
    origExit = process.exit;

    process.stdout.write = ((chunk: string | Uint8Array) => {
      stdout.push(
        typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk)
      );
      return true;
    }) as typeof process.stdout.write;

    process.stderr.write = ((chunk: string | Uint8Array) => {
      stderr.push(
        typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk)
      );
      return true;
    }) as typeof process.stderr.write;

    process.exit = ((code?: number) => {
      throw new Error(`process.exit(${code ?? 0})`);
    }) as typeof process.exit;
  });

  afterEach(() => {
    process.stdout.write = origStdoutWrite;
    process.stderr.write = origStderrWrite;
    process.exit = origExit;
    process.env = origEnv;
  });

  const createTestApp = () => {
    const doctor = trail('system.doctor', {
      implementation: (input: { verbose: boolean }) =>
        Result.ok({
          checks: ['runtime', 'storage'],
          ok: true,
          verbose: input.verbose,
        }),
      input: z.object({ verbose: z.boolean().default(false) }),
      output: z.object({
        checks: z.array(z.string()),
        ok: z.boolean(),
        verbose: z.boolean(),
      }),
    });
    const serverStatus = trail('server.status', {
      implementation: () => Result.ok({ port: 4321, running: true }),
      input: z.object({}),
      output: z.object({ port: z.number(), running: z.boolean() }),
    });
    const listItems = trail('items.list', {
      implementation: (input: { cursor?: string | undefined }) =>
        input.cursor === 'next'
          ? Result.ok({ hasMore: false, items: [{ id: '2' }] })
          : Result.ok({
              hasMore: true,
              items: [{ id: '1' }],
              nextCursor: 'next',
            }),
      input: z.object({ cursor: z.string().optional() }),
      output: z.object({
        hasMore: z.boolean(),
        items: z.array(z.object({ id: z.string() })),
        nextCursor: z.string().optional(),
      }),
    });
    const failTrail = trail('fail.missing', {
      implementation: () => Result.err(new NotFoundError('Resource missing')),
      input: z.object({}),
      output: z.object({ id: z.string() }),
    });

    return {
      doctor,
      failTrail,
      graph: topo('dispatch', { doctor, failTrail, listItems, serverStatus }),
      listItems,
      serverStatus,
    };
  };

  test('renders registered trails in text mode, keeps fallback unchanged, and preserves trail.id across aliases', async () => {
    const { doctor, graph } = createTestApp();
    const program = createProgram(graph, {
      overlays: [surfaceOverlay({ cli: { check: 'system.doctor' } })],
      presets: [outputModePreset()],
      textRenderers: {
        [doctor.id]: textRenderer(doctor, (report) =>
          report.verbose
            ? `Doctor OK: ${report.checks.join(', ')}`
            : 'Doctor OK'
        ),
      },
    });

    await program.parseAsync(['node', 'dispatch', 'system', 'doctor']);
    await program.parseAsync(['node', 'dispatch', 'check', '--verbose']);
    await program.parseAsync(['node', 'dispatch', 'server', 'status']);

    expect(stdout.join('')).toBe(
      'Doctor OK\n' +
        'Doctor OK: runtime, storage\n' +
        `${JSON.stringify({ port: 4321, running: true }, null, 2)}\n`
    );
  });

  test('bypasses text renderer for --json, --jsonl, -o jsonl, --quiet + -ojson, and streams --all --jsonl', async () => {
    const { doctor, graph, listItems } = createTestApp();
    let listTextCalls = 0;
    const program = createProgram(graph, {
      presets: [outputModePreset()],
      textRenderers: {
        [doctor.id]: textRenderer(doctor, () => 'Doctor OK'),
        [listItems.id]: textRenderer(listItems, (page) => {
          listTextCalls += 1;
          return `Items (${page.items.length})`;
        }),
      },
    });

    await program.parseAsync([
      'node',
      'dispatch',
      'system',
      'doctor',
      '--json',
    ]);
    await program.parseAsync([
      'node',
      'dispatch',
      'system',
      'doctor',
      '--jsonl',
    ]);
    await program.parseAsync([
      'node',
      'dispatch',
      'system',
      'doctor',
      '-q',
      '-o',
      'json',
    ]);
    await program.parseAsync([
      'node',
      'dispatch',
      'system',
      'doctor',
      '--quiet',
    ]);
    await program.parseAsync(['node', 'dispatch', 'items', 'list', '--all']);
    await program.parseAsync([
      'node',
      'dispatch',
      'items',
      'list',
      '--all',
      '--jsonl',
    ]);

    const expectedDoctor = {
      checks: ['runtime', 'storage'],
      ok: true,
      verbose: false,
    };
    expect(listTextCalls).toBe(1);
    expect(stdout.join('')).toBe(
      `${JSON.stringify(expectedDoctor, null, 2)}\n` +
        `${JSON.stringify(expectedDoctor)}\n` +
        `${JSON.stringify(expectedDoctor, null, 2)}\n` +
        'Doctor OK\n' +
        'Items (2)\n' +
        '{"id":"1"}\n{"id":"2"}\n'
    );
  });

  test('does not invoke text renderer on error results and preserves textRenderers through custom onResult wrapping defaultOnResult', async () => {
    const { failTrail, graph, serverStatus } = createTestApp();
    let errorRendererCalls = 0;
    const program = createProgram(graph, {
      onResult: async (ctx) => {
        await defaultOnResult(ctx);
      },
      presets: [outputModePreset()],
      textRenderers: {
        [failTrail.id]: textRenderer(failTrail, () => {
          errorRendererCalls += 1;
          return 'SHOULD_NOT_RUN';
        }),
        [serverStatus.id]: textRenderer(
          serverStatus,
          (status) => `Server port ${status.port}`
        ),
      },
    });

    await program.parseAsync(['node', 'dispatch', 'server', 'status']);
    await expect(
      program.parseAsync(['node', 'dispatch', 'fail', 'missing'])
    ).rejects.toThrow('process.exit(2)');

    expect(errorRendererCalls).toBe(0);
    expect(stdout.join('')).toBe('Server port 4321\n');
    expect(stderr.join('')).toContain('Resource missing');
  });

  test('falls back safely on paginatedOutput --all and historical --trail-version marker/number requests', async () => {
    const itemsList = trail('items.list', {
      implementation: (input: { cursor?: string | undefined }) =>
        input.cursor === 'p2'
          ? Result.ok({ hasMore: false, items: ['b'], total: 2 })
          : Result.ok({
              hasMore: true,
              items: ['a'],
              nextCursor: 'p2',
              total: 2,
            }),
      input: z.object({ cursor: z.string().optional() }),
      output: paginatedOutput(z.string()),
    });
    const gearCreate = trail('gear.create', {
      implementation: (input: { name: string; weightGrams: number }) =>
        Result.ok({ name: input.name, weightGrams: input.weightGrams }),
      input: z.object({ name: z.string(), weightGrams: z.number() }),
      output: z.object({ name: z.string(), weightGrams: z.number() }),
      version: 2,
      versions: {
        1: forkVersion({
          implementation: (input) =>
            Result.ok({ name: input.name, weightOz: input.weightOz }),
          input: z.object({ name: z.string(), weightOz: z.number() }),
          output: z.object({ name: z.string(), weightOz: z.number() }),
        }),
      },
    });
    const v1Marker = deriveTrailVersionMarkers(gearCreate).find(
      (record) => record.version === 1
    )?.marker;
    const v2Marker = deriveTrailVersionMarkers(gearCreate).find(
      (record) => record.version === 2
    )?.marker;

    const program = createProgram(topo('packlist', { gearCreate, itemsList }), {
      presets: [outputModePreset()],
      textRenderers: {
        [gearCreate.id]: textRenderer(
          gearCreate,
          (gear) => `${gear.name}: ${gear.weightGrams.toFixed(1)} g`
        ),
        [itemsList.id]: textRenderer(
          itemsList,
          (page) => `items ${page.items.length}/${page.total.toLocaleString()}`
        ),
      },
    });

    await program.parseAsync(['node', 'packlist', 'items', 'list']);
    await program.parseAsync(['node', 'packlist', 'items', 'list', '--all']);
    await program.parseAsync([
      'node',
      'packlist',
      'items',
      'list',
      '--all',
      '--jsonl',
    ]);
    await program.parseAsync([
      'node',
      'packlist',
      'gear',
      'create',
      '--name',
      'Pot',
      '--weight-grams',
      '120',
      '--trail-version',
      v2Marker?.slice(0, 8) ?? '2',
    ]);
    await program.parseAsync([
      'node',
      'packlist',
      'gear',
      'create',
      '--input-json',
      '{"name":"Pot","weightOz":4}',
      '--trail-version',
      v1Marker?.slice(0, 8) ?? '1',
    ]);
    await program.parseAsync([
      'node',
      'packlist',
      'gear',
      'create',
      '--input-json',
      '{"name":"Pot","weightOz":4}',
      '--trail-version',
      '1',
    ]);

    expect(stdout.join('')).toBe(
      'items 1/2\n' +
        `${JSON.stringify({ hasMore: false, items: ['a', 'b'] }, null, 2)}\n` +
        '"a"\n"b"\n' +
        'Pot: 120.0 g\n' +
        `${JSON.stringify({ name: 'Pot', weightOz: 4 }, null, 2)}\n` +
        `${JSON.stringify({ name: 'Pot', weightOz: 4 }, null, 2)}\n`
    );
  });
});
