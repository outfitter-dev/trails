import { beforeEach, describe, expect, test } from 'bun:test';

import { resource, Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { deriveMcpTools, MCP_TOOL_DRY_RUN_META_KEY } from '../index.js';

const saved: string[] = [];

beforeEach(() => {
  saved.length = 0;
});

interface Notes {
  readonly add: (note: string) => void;
  readonly list: () => readonly string[];
}

const notes = resource<Notes>('notes', {
  create: () =>
    Result.ok({
      add: (note) => {
        saved.push(note);
      },
      list: () => [...saved],
    }),
  dryRun: (live) => {
    const staged: string[] = [];
    return Result.ok({
      instance: {
        add: (note) => {
          staged.push(note);
        },
        list: () => [...live.list(), ...staged],
      },
    });
  },
  mock: () => ({ add: () => saved.length, list: () => [] }),
});

const input = z.object({ note: z.string() });
const output = z.object({ notes: z.array(z.string()) });

const add = trail('note.add', {
  implementation: ({ note }, ctx) => {
    const store = notes.from(ctx);
    store.add(note);
    return note === 'broken'
      ? Result.err(new Error('broken note'))
      : Result.ok({ notes: [...store.list()] });
  },
  input,
  intent: 'write',
  output,
  resources: [notes],
});

/** Writes with nothing to derive a dry run from. */
const send = trail('note.send', {
  implementation: ({ note }) => {
    saved.push(note);
    return Result.ok({ notes: [note] });
  },
  input,
  intent: 'write',
  output,
});

const list = trail('note.list', {
  implementation: () => Result.ok({ notes: [...saved] }),
  input: z.object({}),
  intent: 'read',
  output,
});

/** Previews through an input of its own, as trails did before the argument. */
const legacy = trail('note.legacy', {
  implementation: ({ dryRun }) => Result.ok({ notes: [String(dryRun)] }),
  input: z.object({ dryRun: z.boolean().describe('Mine') }),
  intent: 'write',
  output,
});

/** The same, on one branch of a union. */
const choice = trail('note.choice', {
  implementation: (value) =>
    Result.ok({ notes: ['dryRun' in value ? value.dryRun : value.note] }),
  input: z.union([z.object({ dryRun: z.string() }), input]),
  intent: 'write',
  output,
  resources: [notes],
});

/** The current version has a `dryRun` field of its own; version 1 does not. */
const move = trail('note.move', {
  implementation: ({ dryRun }) => Result.ok({ notes: [dryRun] }),
  input: z.object({ dryRun: z.string() }),
  intent: 'write',
  output,
  version: 2,
  versions: {
    1: {
      implementation: ({ note }) => {
        saved.push(note);
        return Result.ok({ notes: [note] });
      },
      input,
      output,
    },
  },
});

/** The other way round: only version 1 has the field. */
const rename = trail('note.rename', {
  implementation: ({ note }) => Result.ok({ notes: [note] }),
  input,
  intent: 'write',
  output,
  version: 2,
  versions: {
    1: {
      implementation: ({ dryRun }) => Result.ok({ notes: [dryRun] }),
      input: z.object({ dryRun: z.string() }),
      output,
    },
  },
});

const app = topo('notes-app', {
  add,
  choice,
  legacy,
  list,
  move,
  notes,
  rename,
  send,
});
const tools = deriveMcpTools(app).unwrap();
const tool = (trailId: string) => {
  const found = tools.find((entry) => entry.trailId === trailId);
  if (!found) {
    throw new Error(`Expected a tool for ${trailId}`);
  }
  return found;
};
const property = (trailId: string) =>
  z
    .object({ properties: z.record(z.string(), z.unknown()).optional() })
    .parse(tool(trailId).inputSchema).properties?.['dryRun'];

describe('MCP dry run', () => {
  test('offers the argument only on writes that support it', () => {
    expect(property('note.add')).toEqual({
      description: 'Run without making any change',
      type: 'boolean',
    });
    expect(property('note.send')).toBeUndefined();
    expect(property('note.list')).toBeUndefined();
  });

  test('changes nothing and says so in the result metadata', async () => {
    const result = await tool('note.add').handler(
      { dryRun: true, note: 'one' },
      {}
    );
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toEqual({ notes: ['one'] });
    expect(result._meta?.[MCP_TOOL_DRY_RUN_META_KEY]).toBe(true);
    expect(saved).toEqual([]);
  });

  test.each([{}, { dryRun: false }])('%p writes', async (extra) => {
    const result = await tool('note.add').handler(
      { note: 'one', ...extra },
      {}
    );
    expect(result._meta?.[MCP_TOOL_DRY_RUN_META_KEY]).toBeUndefined();
    expect(saved).toEqual(['one']);
  });

  test('a failed dry run carries the evidence too', async () => {
    const result = await tool('note.add').handler(
      { dryRun: true, note: 'broken' },
      {}
    );
    expect(result.isError).toBe(true);
    expect(result._meta?.[MCP_TOOL_DRY_RUN_META_KEY]).toBe(true);
    expect(saved).toEqual([]);
  });

  test.each([
    ['note.send', true],
    ['note.add', 'true'],
  ])('%s refuses dryRun: %p instead of writing', async (trailId, dryRun) => {
    const result = await tool(trailId).handler({ dryRun, note: 'one' }, {});
    expect(result.isError).toBe(true);
    expect(saved).toEqual([]);
  });

  test("a trail's own dryRun field wins over the argument", async () => {
    expect(property('note.legacy')).toMatchObject({ description: 'Mine' });
    const result = await tool('note.legacy').handler({ dryRun: true }, {});
    expect(result.structuredContent).toEqual({ notes: ['true'] });
    expect(result._meta?.[MCP_TOOL_DRY_RUN_META_KEY]).toBeUndefined();
  });

  test('a field on one union branch wins over the argument', async () => {
    expect(property('note.choice')).toBeUndefined();
    const result = await tool('note.choice').handler({ dryRun: 'mine' }, {});
    expect(result.structuredContent).toEqual({ notes: ['mine'] });
    expect(result._meta?.[MCP_TOOL_DRY_RUN_META_KEY]).toBeUndefined();
  });

  test('the selected version decides who owns the argument', async () => {
    const refused = await tool('note.move').handler(
      { dryRun: true, note: 'one', trailVersion: 1 },
      {}
    );
    expect(refused.isError).toBe(true);
    expect(saved).toEqual([]);

    const current = await tool('note.move').handler({ dryRun: 'mine' }, {});
    const older = await tool('note.rename').handler(
      { dryRun: 'mine', trailVersion: 1 },
      {}
    );
    for (const result of [current, older]) {
      expect(result.structuredContent).toEqual({ notes: ['mine'] });
      expect(result._meta?.[MCP_TOOL_DRY_RUN_META_KEY]).toBeUndefined();
    }
  });

  describe('on a trailhead', () => {
    const [grouped] = deriveMcpTools(app, {
      trailheads: { notes: { description: 'Notes.', trails: 'note.*' } },
    }).unwrap();

    test("takes the argument inside the selected trail's input", async () => {
      const result = await grouped?.handler(
        { input: { dryRun: true, note: 'one' }, trail: 'note.add' },
        {}
      );
      expect(result?._meta?.[MCP_TOOL_DRY_RUN_META_KEY]).toBe(true);
      expect(saved).toEqual([]);
    });

    test('refuses it beside the input instead of writing', async () => {
      const result = await grouped?.handler(
        { dryRun: true, input: { note: 'one' }, trail: 'note.add' },
        {}
      );
      expect(result?.isError).toBe(true);
      expect(JSON.stringify(result?.content)).toContain('inside');
      expect(saved).toEqual([]);
    });
  });
});
