import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import {
  Result,
  deriveTrailVersionMarkers,
  forkVersion,
  topo,
  trail,
} from '@ontrails/core';
import { paginatedOutput } from '@ontrails/core/patterns';
import { z } from 'zod';

import { deriveCliCommands } from '../build.js';
import type { ActionResultContext } from '../build.js';
import { outputModePreset } from '../flags.js';
import { defaultOnResult } from '../on-result.js';
import { textRenderer } from '../text-renderer.js';

describe('per-trail CLI text renderers — pagination and version safety', () => {
  let written: string[];
  let originalWrite: typeof process.stdout.write;

  beforeEach(() => {
    written = [];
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
  });

  test('skips TrailOutput-typed renderer on --all aggregate when paginatedOutput requires total', async () => {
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
    const app = topo('dispatch', { itemsList });

    let rendererCalls = 0;
    const commands = deriveCliCommands(app, {
      presets: [outputModePreset()],
      textRenderers: {
        [itemsList.id]: textRenderer(itemsList, (page) => {
          rendererCalls += 1;
          return `${page.items.length} of ${page.total.toLocaleString()}`;
        }),
      },
    }).unwrap();
    const cmd = commands.find((entry) => entry.trail.id === 'items.list');

    await cmd?.execute({}, {});
    await cmd?.execute({}, { all: true });
    await cmd?.execute({}, { all: true, jsonl: true });

    expect(rendererCalls).toBe(1);
    expect(written.join('')).toBe(
      `1 of 2\n${JSON.stringify({ hasMore: false, items: ['a', 'b'] }, null, 2)}\n"a"\n"b"\n`
    );
  });

  test('falls back on historical --trail-version (number and marker prefix) unless <trailId>@<version> is registered', async () => {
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
    const gearInspect = trail('gear.inspect', {
      implementation: (input: { name: string }) =>
        Result.ok({ label: input.name, unit: 'g' }),
      input: z.object({ name: z.string() }),
      output: z.object({ label: z.string(), unit: z.string() }),
      version: 2,
      versions: {
        1: {
          input: z.object({ legacyName: z.string() }),
          output: z.object({ legacyLabel: z.string() }),
          transpose: {
            input: ({ input }) => ({ name: input.legacyName }),
            output: ({ output }) => ({ legacyLabel: output.label }),
          },
        },
      },
    });

    const markers = deriveTrailVersionMarkers(gearCreate);
    const v1Marker = markers.find((record) => record.version === 1)?.marker;
    const v2Marker = markers.find((record) => record.version === 2)?.marker;
    expect(v1Marker).toBeDefined();
    expect(v2Marker).toBeDefined();

    const app = topo('packlist', { gearCreate, gearInspect });
    const commands = deriveCliCommands(app, {
      presets: [outputModePreset()],
      textRenderers: {
        [gearCreate.id]: textRenderer(
          gearCreate,
          (gear) => `${gear.name}: ${gear.weightGrams.toFixed(1)} g`
        ),
        [gearInspect.id]: textRenderer(
          gearInspect,
          (item) => `${item.label} (${item.unit})`
        ),
      },
    }).unwrap();

    const createCmd = commands.find(
      (entry) => entry.trail.id === 'gear.create'
    );
    const inspectCmd = commands.find(
      (entry) => entry.trail.id === 'gear.inspect'
    );

    await createCmd?.execute({}, { name: 'Tent', weightGrams: 950 });
    await createCmd?.execute(
      {},
      { name: 'Tent', trailVersion: '2', weightGrams: 950 }
    );
    await createCmd?.execute(
      {},
      { name: 'Tent', trailVersion: v2Marker?.slice(0, 8), weightGrams: 950 }
    );
    await createCmd?.execute(
      {},
      { name: 'Tent', trailVersion: '1', weightOz: 33 }
    );
    await createCmd?.execute(
      {},
      { name: 'Tent', trailVersion: v1Marker?.slice(0, 8), weightOz: 33 }
    );
    await inspectCmd?.execute({}, { legacyName: 'Pack', trailVersion: '1' });

    expect(written.join('')).toBe(
      'Tent: 950.0 g\n' +
        'Tent: 950.0 g\n' +
        'Tent: 950.0 g\n' +
        `${JSON.stringify({ name: 'Tent', weightOz: 33 }, null, 2)}\n` +
        `${JSON.stringify({ name: 'Tent', weightOz: 33 }, null, 2)}\n` +
        `${JSON.stringify({ legacyLabel: 'Pack' }, null, 2)}\n`
    );
  });

  test('invokes explicit <trailId>@<version> renderer on historical versions and resolves flags in direct defaultOnResult calls', async () => {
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
    const app = topo('packlist', { gearCreate });
    const renderers = {
      [gearCreate.id]: textRenderer(
        gearCreate,
        (gear) => `${gear.name}: ${gear.weightGrams.toFixed(1)} g`
      ),
      'gear.create@1': (gear: { name: string; weightOz: number }) =>
        `${gear.name}: ${gear.weightOz.toFixed(1)} oz`,
    };

    const commands = deriveCliCommands(app, {
      textRenderers: renderers,
    }).unwrap();
    await commands[0]?.execute(
      {},
      { name: 'Stove', trailVersion: '1', weightOz: 4 }
    );

    const directCtx: ActionResultContext = {
      args: {},
      flags: { 'trail-version': '1' },
      input: {},
      result: Result.ok({ name: 'Direct', weightOz: 2 }),
      topoName: 'packlist',
      trail: gearCreate as unknown as ActionResultContext['trail'],
    };
    await defaultOnResult(directCtx, { textRenderers: renderers });

    expect(written.join('')).toBe('Stove: 4.0 oz\nDirect: 2.0 oz\n');
  });
});
