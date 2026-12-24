import { beforeEach, describe, expect, test } from 'bun:test';

import { resource, Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { surface } from '../surface.js';

const saved: string[] = [];

beforeEach(() => {
  saved.length = 0;
});

const notes = resource<{ readonly add: (note: string) => void }>('notes', {
  create: () =>
    Result.ok({
      add: (note) => {
        saved.push(note);
      },
    }),
  dryRun: () => Result.ok({ instance: { add: () => saved.length } }),
  mock: () => ({ add: () => saved.length }),
});

const input = z.object({ note: z.string() });
const output = z.object({ added: z.string() });

const add = trail('note.add', {
  implementation: ({ note }, ctx) => {
    notes.from(ctx).add(note);
    return Result.ok({ added: note });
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
    return Result.ok({ added: note });
  },
  input,
  intent: 'write',
  output,
});

const app = topo('notes-app', { add, notes, send });

describe('library dry run', () => {
  test('the call option changes nothing on either lane', async () => {
    const { call, result } = await surface(app);
    expect(await call['noteAdd']?.({ note: 'one' }, { dryRun: true })).toEqual({
      added: 'one',
    });
    const outcome = await result['noteAdd']?.(
      { note: 'two' },
      { dryRun: true }
    );
    expect(outcome?.isOk()).toBe(true);
    expect(saved).toEqual([]);
    await call['noteAdd']?.({ note: 'three' });
    expect(saved).toEqual(['three']);
  });

  test('the call option wins over the client option', async () => {
    const { call } = await surface(app, { dryRun: true });
    await call['noteAdd']?.({ note: 'one' });
    expect(saved).toEqual([]);
    await call['noteAdd']?.({ note: 'two' }, { dryRun: false });
    expect(saved).toEqual(['two']);
  });

  test('a trail without support refuses instead of writing', async () => {
    const { result } = await surface(app);
    const refused = await result['noteSend']?.(
      { note: 'one' },
      { dryRun: true }
    );
    expect(refused?.isErr()).toBe(true);
    expect(saved).toEqual([]);
  });
});
