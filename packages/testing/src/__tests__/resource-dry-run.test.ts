import { InternalError, Result, resource } from '@ontrails/core';
import type { DryRunInstance } from '@ontrails/core';
import { describe, expect, test } from 'bun:test';

import { assertDryRunIsolated } from '../resource-dry-run.js';

interface Notes {
  readonly add: (note: string) => void;
  readonly list: () => readonly string[];
}

const createNotes = (notes: string[] = []): Notes => ({
  add: (note) => {
    notes.push(note);
  },
  // Hands back live state on purpose, so a snapshot has to be copied.
  list: () => notes,
});

const stage = (live: Notes): Notes => createNotes([...live.list()]);

const defineNotes = (
  dryRun?: (live: Notes) => Result<DryRunInstance<Notes>, Error>
) =>
  resource('notes', {
    create: () => Result.ok(createNotes()),
    ...(dryRun === undefined ? {} : { dryRun }),
    mock: () => createNotes(['existing']),
  });

const check = {
  snapshot: (notes: Notes) => notes.list(),
  write: (notes: Notes) => notes.add('hello'),
};

describe('assertDryRunIsolated', () => {
  test('accepts a dry run that keeps its writes and disposes it once', async () => {
    let disposed = 0;
    const notes = defineNotes((live) =>
      Result.ok({
        dispose: () => {
          disposed += 1;
        },
        instance: stage(live),
      })
    );

    await assertDryRunIsolated(notes, check);

    expect(disposed).toBe(1);
  });

  test('checks the live instance it is given', async () => {
    const live = createNotes(['given']);
    const seen: Notes[] = [];
    const notes = defineNotes((instance) => {
      seen.push(instance);
      return Result.ok({ instance: stage(instance) });
    });

    await assertDryRunIsolated(notes, { ...check, live });

    expect(seen).toEqual([live]);
    expect(live.list()).toEqual(['given']);
  });

  test.each([
    [
      'a write that reaches the live instance',
      (live: Notes) => Result.ok({ instance: live }),
      'changed its live instance during a dry run',
    ],
    [
      'a dry run that drops its writes',
      (live: Notes) =>
        Result.ok({
          instance: {
            add: () => {
              // Drops the note.
            },
            list: live.list,
          },
        }),
      'does not show a dry run its own write',
    ],
    [
      'a dry run that changes the live instance as it starts',
      (live: Notes) => {
        live.add('started');
        return Result.ok({ instance: stage(live) });
      },
      'changed its live instance while starting a dry run',
    ],
    [
      'a dispose that writes to the live instance',
      (live: Notes) =>
        Result.ok({
          dispose: () => live.add('flushed'),
          instance: stage(live),
        }),
      'changed its live instance when its dry run was disposed',
    ],
    [
      'a dry run that starts from other state and drops its writes',
      () => Result.ok({ instance: { add: () => {}, list: () => ['other'] } }),
      'does not show a dry run its own write',
    ],
    [
      'a dry run that cannot start',
      () => Result.err(new InternalError('no space')),
      'no space',
    ],
  ])('rejects %s', async (_name, dryRun, message) => {
    await expect(
      assertDryRunIsolated(defineNotes(dryRun), check)
    ).rejects.toThrow(message);
  });

  test('disposes the dry run when a check fails', async () => {
    let disposed = false;
    const notes = defineNotes((live) =>
      Result.ok({
        dispose: () => {
          disposed = true;
        },
        instance: live,
      })
    );

    await expect(assertDryRunIsolated(notes, check)).rejects.toThrow();

    expect(disposed).toBe(true);
  });

  test('explains a resource it cannot check', async () => {
    await expect(assertDryRunIsolated(defineNotes(), check)).rejects.toThrow(
      'Resource "notes" does not declare dryRun.'
    );

    const unmocked = resource('unmocked', {
      create: () => Result.ok(createNotes()),
      dryRun: (live: Notes) => Result.ok({ instance: stage(live) }),
    });
    await expect(assertDryRunIsolated(unmocked, check)).rejects.toThrow(
      'Resource "unmocked" has no mock. Pass `live` to check its dry run.'
    );
  });
});
