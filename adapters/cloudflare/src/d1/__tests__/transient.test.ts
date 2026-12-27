import { describe, expect, test } from 'bun:test';

import {
  NetworkError,
  queue,
  resource,
  Result,
  topo,
  trail,
} from '@ontrails/core';
import { store } from '@ontrails/store';
import { z } from 'zod';

import { createQueueHandler } from '../../queues/index.js';
import { connectD1 } from '../index.js';
import type {
  CloudflareD1Database,
  CloudflareD1PreparedStatement,
} from '../index.js';

const definition = store({
  notes: {
    identity: 'id',
    schema: z.object({ id: z.string(), title: z.string() }),
  },
});

const LOST = 'D1_ERROR: Network connection lost.';
const NO_TABLE = 'D1_ERROR: no such table: store_notes: SQLITE_ERROR';

/** A database whose every query fails with `error`. */
const failingDatabase = (error: Error): CloudflareD1Database => {
  const fail = async () => {
    throw error;
  };
  const statement: CloudflareD1PreparedStatement = {
    all: fail,
    bind: () => statement,
    first: fail,
    run: fail,
  };
  return { exec: fail, prepare: () => statement };
};

const notesFailingWith = (error: Error, autoCreate = false) =>
  connectD1(definition, failingDatabase(error), { autoCreate }).notes;

type Notes = ReturnType<typeof notesFailingWith>;

const methods: [string, (notes: Notes) => Promise<unknown>][] = [
  ['get', async (notes) => await notes.get('n1')],
  ['list', async (notes) => await notes.list()],
  ['insert', async (notes) => await notes.insert({ id: 'n1', title: 'a' })],
  ['update', async (notes) => await notes.update('n1', { title: 'b' })],
  ['upsert', async (notes) => await notes.upsert({ id: 'n1', title: 'a' })],
  ['remove', async (notes) => await notes.remove('n1')],
];

const rejection = async (run: () => Promise<unknown>): Promise<unknown> => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error('Expected a rejection');
};

describe('passing D1 failures', () => {
  test.each(methods)('%s rejects with a NetworkError', async (_name, call) => {
    const original = new Error(LOST);

    const error = await rejection(
      async () => await call(notesFailingWith(original))
    );

    expect(error).toBeInstanceOf(NetworkError);
    expect(error).toMatchObject({ cause: original, retryable: true });
  });

  test.each([
    'D1_ERROR: Internal error in D1 DB storage caused object to be reset.',
    'D1_ERROR: D1 DB reset because its code was updated.',
    'D1_ERROR: Cannot resolve D1 DB due to transient issue on remote node.',
  ])('recognizes "%s"', async (message) => {
    const error = await rejection(
      async () => await notesFailingWith(new Error(message)).get('n1')
    );
    expect(error).toBeInstanceOf(NetworkError);
  });

  test('covers creating the tables', async () => {
    const error = await rejection(
      async () => await notesFailingWith(new Error(LOST), true).get('n1')
    );
    expect(error).toBeInstanceOf(NetworkError);
  });

  test('leaves other errors as they are', async () => {
    const original = new Error(NO_TABLE);
    for (const [, call] of methods) {
      const error = await rejection(
        async () => await call(notesFailingWith(original))
      );
      expect(error).toBe(original);
    }
  });

  test.each([
    [LOST, { acked: 0, retried: 1 }],
    [NO_TABLE, { acked: 1, retried: 0 }],
  ])('a queue message meets "%s"', async (failure, expected) => {
    const db = resource('notes', {
      create: () => Result.ok(notesFailingWith(new Error(failure))),
    });
    const consume = trail('note.save', {
      implementation: async (input, ctx) =>
        Result.ok(await db.from(ctx).upsert(input)),
      input: z.object({ id: z.string(), title: z.string() }),
      on: [
        queue('queue.notes', {
          parse: z.object({ id: z.string(), title: z.string() }),
          queue: 'notes',
        }),
      ],
      output: z.object({ id: z.string(), title: z.string() }),
      resources: [db],
    });
    const seen = { acked: 0, retried: 0 };

    await createQueueHandler(topo('notes', { consume, db }))({
      ackAll: () => {},
      messages: [
        {
          ack: () => {
            seen.acked += 1;
          },
          attempts: 1,
          body: { id: 'n1', title: 'a' },
          id: 'm1',
          retry: () => {
            seen.retried += 1;
          },
          timestamp: new Date(0),
        },
      ],
      queue: 'notes',
      retryAll: () => {},
    });

    expect(seen).toEqual(expected);
  });
});
