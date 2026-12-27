import { describe, expect, test } from 'bun:test';

import { NotFoundError, resource, Result } from '@ontrails/core';

import { createResourceContractCases } from '../index.js';
import type { ResourceContractExample } from '../index.js';

interface Note {
  readonly id: string;
  readonly text: string;
}

interface Notes {
  readonly add: (text: string) => Promise<Note>;
  readonly get: (id: string) => Result<Note, Error>;
  readonly list: () => readonly Note[];
  readonly remove: (id: string) => void;
}

const createNotes = (): Notes => {
  const notes = new Map<string, Note>();
  return {
    add: async (text) => {
      const note = { id: crypto.randomUUID(), text };
      notes.set(note.id, note);
      return await Promise.resolve(note);
    },
    get: (id) => {
      const note = notes.get(id);
      return note === undefined
        ? Result.err(new NotFoundError(`No note ${id}`))
        : Result.ok(note);
    },
    list: () => [...notes.values()],
    remove: (id) => {
      if (!notes.delete(id)) {
        throw new NotFoundError(`No note ${id}`);
      }
    },
  };
};

let created = 0;
const notesResource = resource('notes', {
  create: () => {
    created += 1;
    return Result.ok(createNotes());
  },
  mock: createNotes,
});

const examples = [
  { expected: [], method: 'list', name: 'starts empty' },
  {
    args: ['hello'],
    expected: { text: 'hello' },
    ignore: ['id'],
    method: 'add',
    name: 'returns the new note',
  },
  {
    before: [
      { args: ['one'], method: 'add' },
      { args: ['two'], method: 'add' },
    ],
    expected: [{ text: 'one' }, { text: 'two' }],
    ignore: ['*.id'],
    method: 'list',
    name: 'lists notes in the order they were added',
  },
  {
    args: ['hello'],
    expectedMatch: { text: 'hello' },
    method: 'add',
    name: 'matches part of a value',
  },
  {
    args: ['missing'],
    error: 'NotFoundError',
    method: 'get',
    name: 'returns an error for an unknown note',
  },
  {
    args: ['missing'],
    error: 'NotFoundError',
    method: 'remove',
    name: 'throws for an unknown note',
  },
] as const satisfies readonly ResourceContractExample<Notes>[];

/** Run every case and list the ones that fail. */
const failures = async (
  instance: Notes,
  cases: readonly ResourceContractExample<Notes>[] = examples
): Promise<string[]> => {
  const failed: string[] = [];
  const checks = createResourceContractCases(notesResource, cases, {
    createSubject: () => ({ instance }),
  });
  for (const { check, name } of checks) {
    try {
      await check();
    } catch {
      failed.push(name);
    }
  }
  return failed;
};

describe('createResourceContractCases', () => {
  describe('against the mock', () => {
    for (const { check, name } of createResourceContractCases(
      notesResource,
      examples
    )) {
      test(name, check);
    }
  });

  test('the real instance is not created unless a subject asks for it', async () => {
    expect(created).toBe(0);
    const [first] = createResourceContractCases(notesResource, examples, {
      createSubject: async () => {
        const real = await notesResource.create({
          config: undefined,
          cwd: '/',
          env: {},
          workspaceRoot: undefined,
        });
        return { instance: real.unwrap() };
      },
    });
    await first?.check();
    expect(created).toBe(1);
  });

  test('a mock that differs from the contract fails', async () => {
    const instance: Notes = {
      add: async (text) =>
        await Promise.resolve({ id: '1', text: text.toUpperCase() }),
      get: () => Result.ok({ id: '1', text: 'always found' }),
      list: () => [{ id: '1', text: 'left over' }],
      remove: () => {
        throw new TypeError('not supported');
      },
    };

    expect(await failures(instance)).toEqual(
      examples.map(({ name }) => `notes: ${name}`)
    );
  });

  test('a setup call that fails, fails the case', async () => {
    const instance: Notes = {
      ...createNotes(),
      add: async () => await Promise.reject(new Error('full')),
    };

    expect(
      await failures(instance, [
        {
          before: [{ args: ['one'], method: 'add' }],
          expected: [],
          method: 'list',
          name: 'after a failed add',
        },
      ])
    ).toEqual(['notes: after a failed add']);
  });

  test('ignored paths apply to nothing else', async () => {
    const instance: Notes = {
      ...createNotes(),
      list: () => [{ id: '1', text: 'one' }],
    };
    const example = { method: 'list', name: 'list' } as const;

    expect(
      await failures(instance, [
        { ...example, expected: [{ text: 'one' }], ignore: ['0.id'] },
      ])
    ).toEqual([]);
    expect(
      await failures(instance, [
        { ...example, expected: [{ text: 'two' }], ignore: ['*.id'] },
      ])
    ).toEqual(['notes: list']);
    expect(
      await failures(instance, [
        { ...example, expected: [{ text: 'one' }], ignore: ['1.id'] },
      ])
    ).toEqual(['notes: list']);
  });

  test('ignored paths count array items as the method returned them', async () => {
    const note = (text: string): Note => ({ id: text, text });
    const instance: Notes = {
      ...createNotes(),
      list: () => [note('a'), note('b'), note('wrong')],
    };
    const example = {
      expected: [note('x'), note('y'), note('right')],
      method: 'list',
    } as const;

    expect(
      await failures(instance, [
        { ...example, ignore: ['0', '1'], name: 'first two' },
        { ...example, ignore: ['1', '0'], name: 'in reverse' },
        { ...example, ignore: ['0', '1', '2'], name: 'all' },
      ])
    ).toEqual(['notes: first two', 'notes: in reverse']);
  });

  test('ignored paths reach into maps and leave class instances whole', async () => {
    const store = resource('dated', {
      create: () => Result.err(new Error('not used')),
      mock: () => ({
        byId: () => new Map([['a', { at: new Date(0), id: 1, name: 'one' }]]),
      }),
    });
    const outcomes = await Promise.allSettled(
      createResourceContractCases(store, [
        {
          expected: new Map([['a', { at: new Date(0), name: 'one' }]]),
          ignore: ['*.id', '*.at.time'],
          method: 'byId',
          name: 'same',
        },
        {
          expected: new Map([['a', { at: new Date(0), name: 'two' }]]),
          ignore: ['*.id'],
          method: 'byId',
          name: 'another name',
        },
        {
          expected: new Map([['a', { at: new Date(1), name: 'one' }]]),
          ignore: ['*.id'],
          method: 'byId',
          name: 'another date',
        },
      ]).map(({ check }) => check())
    );

    expect(outcomes.map(({ status }) => status)).toEqual([
      'fulfilled',
      'rejected',
      'rejected',
    ]);
  });

  test('every subject is disposed, also after a failure', async () => {
    let disposed = 0;
    const checks = createResourceContractCases(
      notesResource,
      [
        { expected: [], method: 'list', name: 'passes' },
        { expected: ['nothing'], method: 'list', name: 'fails' },
      ],
      {
        createSubject: () => ({
          dispose: () => {
            disposed += 1;
          },
          instance: createNotes(),
        }),
      }
    );
    const outcomes = await Promise.allSettled(
      checks.map(({ check }) => check())
    );

    expect(outcomes.map(({ status }) => status)).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(disposed).toBe(2);
  });

  test('a resource without a mock needs a subject', async () => {
    const live = resource('live', { create: () => Result.ok(createNotes()) });
    const [first] = createResourceContractCases(live, examples);

    await expect(first?.check()).rejects.toThrow(
      'Resource "live" has no mock. Pass `createSubject`'
    );
  });
});
