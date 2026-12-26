import { describe, expect, test } from 'bun:test';
import { Result, signal, topo, trail as defineTrail } from '@ontrails/core';
import { z } from 'zod';

import { LibraryNotFoundError } from '../errors.js';
import { runLibraryResult, surface } from '../surface.js';

const buildApp = () => {
  const executed: string[] = [];
  const record = (id: string) => () => {
    executed.push(id);
    return Result.ok({ ok: true });
  };
  const shape = {
    input: z.object({}),
    intent: 'read',
    output: z.object({ ok: z.boolean() }),
  } as const;
  const noteSaved = signal('note.saved', { payload: z.object({}) });

  const app = topo('direct-call-selection-app', {
    noteIndex: defineTrail('note.index', {
      ...shape,
      implementation: record('note.index'),
      visibility: 'internal',
    }),
    noteLegacy: defineTrail('note.legacy', {
      ...shape,
      implementation: record('note.legacy'),
      meta: { internal: true },
    }),
    noteList: defineTrail('note.list', {
      ...shape,
      implementation: record('note.list'),
    }),
    noteMirror: defineTrail('note.mirror', {
      ...shape,
      implementation: record('note.mirror'),
      on: [noteSaved],
    }),
    notePurge: defineTrail('note.purge', {
      ...shape,
      implementation: record('note.purge'),
    }),
    noteSaved,
  });
  return { app, executed };
};

describe('runLibraryResult follows the library rendering', () => {
  test('refuses a trail the rendering leaves out by visibility or activation', async () => {
    const { app, executed } = buildApp();
    const client = await surface(app);
    expect(Object.keys(client.call).toSorted()).toEqual([
      'noteList',
      'notePurge',
    ]);

    for (const id of ['note.index', 'note.legacy', 'note.mirror']) {
      const outcome = await runLibraryResult(app, id, {});
      expect(outcome.isErr()).toBe(true);
      if (outcome.isErr()) {
        expect(outcome.error).toBeInstanceOf(LibraryNotFoundError);
        expect(outcome.error.message).toContain(
          'not available on the library surface'
        );
      }
    }
    expect(executed).toEqual([]);
  });

  test('refuses a trail the options exclude or do not include', async () => {
    const { app, executed } = buildApp();

    for (const options of [
      { exclude: ['note.purge'] },
      { include: ['note.list'] },
    ]) {
      const refused = await runLibraryResult(app, 'note.purge', {}, options);
      expect(refused.isErr()).toBe(true);
      if (refused.isErr()) {
        expect(refused.error).toBeInstanceOf(LibraryNotFoundError);
      }
      const versioned = await runLibraryResult(
        app,
        'note.purge@1',
        {},
        options
      );
      expect(versioned.isErr()).toBe(true);
    }
    expect(executed).toEqual([]);

    const kept = await runLibraryResult(
      app,
      'note.list',
      {},
      {
        exclude: ['note.purge'],
      }
    );
    expect(kept.isOk()).toBe(true);
    expect(executed).toEqual(['note.list']);
  });

  test('runs a trail that only lost its export name to another trail', async () => {
    const answer = (from: string) => ({
      implementation: () => Result.ok({ from }),
      input: z.object({}),
      output: z.object({ from: z.string() }),
    });
    const app = topo('name-collision-app', {
      dashed: defineTrail('note-list', answer('dashed')),
      dotted: defineTrail('note.list', answer('dotted')),
    });
    const client = await surface(app);
    expect(client.rendering.exports).toHaveLength(1);
    expect(client.rendering.collisions).toHaveLength(1);

    for (const [id, from] of [
      ['note-list', 'dashed'],
      ['note.list', 'dotted'],
    ] as const) {
      const outcome = await runLibraryResult(app, id, {});
      expect(outcome.isOk() && outcome.value).toEqual({ from });
    }
    const excluded = await runLibraryResult(
      app,
      'note.list',
      {},
      { exclude: ['note.list'] }
    );
    expect(excluded.isErr()).toBe(true);
  });

  test('keeps the core error for an id the topo does not hold', async () => {
    const { app } = buildApp();
    const outcome = await runLibraryResult(app, 'note.absent', {});
    expect(outcome.isErr()).toBe(true);
    if (outcome.isErr()) {
      expect(outcome.error.message).not.toContain(
        'not available on the library surface'
      );
    }
  });
});
