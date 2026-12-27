import { afterEach, describe, expect, test } from 'bun:test';
import {
  AlreadyExistsError,
  ConflictError,
  createTrailContext,
  executeTrail,
  InternalError,
  NetworkError,
  Result,
  TimeoutError,
  trail,
  ValidationError,
} from '@ontrails/core';
import { store as defineStore } from '@ontrails/store';
import type { AnyStoreDefinition } from '@ontrails/store';
import { sql } from 'drizzle-orm';
import { Client, Pool } from 'pg';
import { z } from 'zod';

import {
  connectPostgres,
  connectReadOnlyPostgres,
  renderPostgresSchemaSql,
} from '../index.js';
import type { PostgresStoreOptions } from '../index.js';
import {
  createContext,
  createTestSchema,
  hasServer,
  serverSuiteName,
} from './server.js';
import type { TestSchema } from './server.js';

const library = defineStore({
  authors: {
    generated: ['id'] as const,
    identity: 'id',
    schema: z.object({ id: z.number().int(), name: z.string() }),
  },
  books: {
    fixtures: [{ authorId: 1, id: 'fixture', title: 'Fixture' }],
    identity: 'id',
    references: { authorId: 'authors' },
    schema: z.object({
      authorId: z.number().int(),
      id: z.string(),
      title: z.string(),
    }),
  },
});

const categories = defineStore({
  categories: {
    identity: 'id',
    references: { parentId: 'categories' },
    schema: z.object({ id: z.string(), parentId: z.string().optional() }),
  },
});

const counters = defineStore({
  counters: {
    identity: 'id',
    schema: z.object({ id: z.string(), label: z.string() }),
    versioned: true,
  },
});

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) {
    await cleanup();
  }
});

const testSchema = async (): Promise<TestSchema> => {
  const schema = await createTestSchema();
  cleanups.push(schema.drop);
  return schema;
};

const open = async <TStore extends AnyStoreDefinition>(
  definition: TStore,
  options: PostgresStoreOptions<TStore>
) => {
  const db = connectPostgres(definition, options);
  const created = await db.create(createContext);
  const connection = created.unwrap();
  cleanups.push(async () => {
    await db.dispose?.(connection);
  });
  return { connection, db };
};

const failure = async (run: Promise<unknown>): Promise<Error> => {
  try {
    await run;
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
  }
  throw new Error('Expected the call to fail.');
};

describe.skipIf(!hasServer)(serverSuiteName('connectPostgres'), () => {
  test('keeps every kind of value, in any session time zone', async () => {
    const schema = await testSchema();
    const definition = defineStore({
      samples: {
        identity: 'id',
        schema: z.object({
          at: z.date(),
          big: z.number().int(),
          choice: z.enum(['a', 'b']),
          code: z.enum({ high: 2, low: 1 }),
          flag: z.boolean(),
          id: z.string(),
          maybe: z.string().optional(),
          nested: z.object({ list: z.array(z.number()) }),
          noList: z.array(z.string()).nullable(),
          nothing: z.string().nullable(),
          ratio: z.number(),
        }),
      },
    });
    const { connection } = await open(definition, {
      autoCreate: true,
      connection: schema.urlWith({ timezone: 'Asia/Kolkata' }),
    });
    const sample = {
      at: new Date('1800-06-01T12:34:56.789Z'),
      big: Number.MAX_SAFE_INTEGER,
      choice: 'b' as const,
      code: 2 as const,
      flag: true,
      id: 'one',
      nested: { list: [1, 2.5] },
      noList: null,
      nothing: null,
      ratio: 0.1,
    };

    expect(await connection.samples.insert(sample)).toEqual(sample);
    expect(await connection.samples.get('one')).toEqual(sample);
    for (const filter of [
      { at: sample.at },
      { noList: null, nothing: null },
      { nested: sample.nested },
      { code: 2 as const, flag: true, ratio: 0.1 },
    ]) {
      expect(await connection.samples.list(filter)).toEqual([sample]);
    }
    expect(await connection.samples.list({ flag: false })).toEqual([]);
  });

  test('lists pages in key order', async () => {
    const schema = await testSchema();
    const { connection } = await open(counters, {
      autoCreate: true,
      connection: schema.url,
    });
    for (const id of ['c', 'a', 'd', 'b']) {
      await connection.counters.insert({ id, label: id });
    }
    // An update moves a row to the end of the table on disk.
    await connection.counters.update('a', { label: 'moved' });

    const first = await connection.counters.list({}, { limit: 2 });
    const second = await connection.counters.list({}, { limit: 2, offset: 2 });
    expect([...first, ...second].map(({ id }) => id)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });

  test('counts on after rows that brought their own key', async () => {
    const schema = await testSchema();
    const { connection } = await open(library, {
      autoCreate: true,
      connection: schema.url,
      seed: {
        authors: [
          { id: 1, name: 'one' },
          { name: 'two' },
          { id: 7, name: '7' },
        ],
      },
    });
    expect(await connection.authors.list()).toEqual([
      { id: 1, name: 'one' },
      { id: 2, name: 'two' },
      { id: 7, name: '7' },
    ]);
    const inserted = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        connection.authors.insert({ name: `author ${index}` })
      )
    );
    expect(new Set(inserted.map(({ id }) => id)).size).toBe(12);
    expect(await connection.books.list()).toEqual([]);
  });

  test('seeds only a table that is empty', async () => {
    const schema = await testSchema();
    const options = {
      autoCreate: true,
      connection: schema.url,
      seed: { authors: [{ id: 1, name: 'seeded' }] },
    };
    const first = await open(library, options);
    await first.connection.authors.update(1, { name: 'changed' });

    const second = await open(library, options);
    expect(await second.connection.authors.list()).toEqual([
      { id: 1, name: 'changed' },
    ]);
  });

  test('lets processes that start together create the schema', async () => {
    const schema = await testSchema();
    const stores = await Promise.all(
      Array.from({ length: 6 }, () =>
        open(library, {
          autoCreate: true,
          connection: schema.url,
          seed: { authors: [{ id: 1, name: 'seeded' }] },
        })
      )
    );
    const lists = await Promise.all(
      stores.map(({ connection }) => connection.authors.list())
    );
    expect(lists).toEqual(lists.map(() => [{ id: 1, name: 'seeded' }]));
  });

  test('works on tables made from the rendered SQL', async () => {
    const schema = await testSchema();
    const client = new Client({ connectionString: schema.url });
    await client.connect();
    await client.query(renderPostgresSchemaSql(library));
    await client.end();

    const { connection } = await open(library, { connection: schema.url });
    expect(await connection.authors.insert({ name: 'Ada' })).toEqual({
      id: 1,
      name: 'Ada',
    });
  });

  test('commits every one of many upserts to one new key', async () => {
    const schema = await testSchema();
    const { connection } = await open(counters, {
      autoCreate: true,
      connection: schema.url,
    });
    const written = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        connection.counters.upsert({ id: 'one', label: `${index}` })
      )
    );
    expect(
      written.map(({ version }) => version).toSorted((a, b) => a - b)
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  test('lets one of two writers with the same expected version win', async () => {
    const schema = await testSchema();
    const { connection } = await open(counters, {
      autoCreate: true,
      connection: schema.url,
    });
    await connection.counters.insert({ id: 'one', label: 'first' });
    const results = await Promise.allSettled(
      ['left', 'right'].map((label) =>
        connection.counters.upsert({ id: 'one', label, version: 1 })
      )
    );
    expect(results.map(({ status }) => status).toSorted()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    const lost = results.find((result) => result.status === 'rejected');
    expect(lost?.reason).toBeInstanceOf(ConflictError);
  });

  test('reports broken constraints without the values', async () => {
    const schema = await testSchema();
    const { connection } = await open(library, {
      autoCreate: true,
      connection: schema.url,
    });
    await connection.authors.upsert({ id: 1, name: 'Ada' });
    await connection.books.insert({ authorId: 1, id: 'secret', title: 't' });

    const duplicate = await failure(
      connection.books.insert({ authorId: 1, id: 'secret', title: 't' })
    );
    expect(duplicate).toBeInstanceOf(AlreadyExistsError);
    const missing = await failure(
      connection.books.insert({ authorId: 987_654, id: 'other', title: 't' })
    );
    expect(missing).toBeInstanceOf(ValidationError);
    expect(await failure(connection.authors.remove(1))).toBeInstanceOf(
      ValidationError
    );
    for (const error of [duplicate, missing]) {
      expect(`${error.message} ${String(error.cause)}`).not.toMatch(
        /secret|987654/
      );
    }
  });

  test('says when the schema was never applied', async () => {
    const schema = await testSchema();
    const { connection } = await open(library, { connection: schema.url });
    const error = await failure(connection.authors.list());
    expect(error).toBeInstanceOf(InternalError);
    expect(error.message).toContain('Apply your migrations');
  });

  test('reports a statement that Postgres cancelled as a timeout', async () => {
    const schema = await testSchema();
    const setup = await open(counters, {
      autoCreate: true,
      connection: schema.url,
    });
    await setup.connection.counters.insert({ id: 'one', label: 'held' });
    const holder = new Client({ connectionString: schema.url });
    await holder.connect();
    cleanups.push(() => holder.end());
    await holder.query('BEGIN');
    await holder.query('SELECT * FROM counters FOR UPDATE');

    const { connection } = await open(counters, {
      connection: schema.urlWith({ lock_timeout: '100ms' }),
    });
    expect(
      await failure(connection.counters.update('one', { label: 'blocked' }))
    ).toBeInstanceOf(TimeoutError);
    await holder.query('ROLLBACK');
  });

  test('goes on after the server drops its idle connections', async () => {
    const schema = await testSchema();
    const { connection, db } = await open(counters, {
      autoCreate: true,
      connection: schema.urlWith({ application_name: schema.name }),
    });
    await connection.counters.insert({ id: 'one', label: 'kept' });
    const admin = new Client({ connectionString: schema.url });
    await admin.connect();
    cleanups.push(() => admin.end());
    const { rows } = await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1',
      [schema.name]
    );
    expect(rows.length).toBeGreaterThan(0);

    // The pool learns of the lost connection a moment later.
    await Bun.sleep(100);
    expect(await connection.counters.get('one')).toMatchObject({ id: 'one' });
    expect(await db.health?.(connection)).toEqual(Result.ok({ ok: true }));
  });

  test('uses one pool from the factory, and ends it', async () => {
    const schema = await testSchema();
    const pools: Pool[] = [];
    const db = connectPostgres(counters, {
      autoCreate: true,
      connection: () => {
        const pool = new Pool({ connectionString: schema.url });
        pools.push(pool);
        return pool;
      },
    });
    const created = await db.create(createContext);
    const connection = created.unwrap();
    expect(pools).toHaveLength(0);
    await Promise.all([
      connection.counters.insert({ id: 'one', label: '1' }),
      connection.counters.insert({ id: 'two', label: '2' }),
    ]);
    expect(await connection.counters.list()).toHaveLength(2);
    await db.dispose?.(connection);

    expect(pools.map(({ ended }) => ended)).toEqual([true]);
    expect(await failure(connection.counters.list())).toBeInstanceOf(
      InternalError
    );
  });

  test('keeps an open transaction apart from other calls', async () => {
    const schema = await testSchema();
    const { connection } = await open(counters, {
      autoCreate: true,
      connection: schema.url,
    });
    const rolledBack = await failure(
      connection.query(({ drizzle, tables }) =>
        drizzle.transaction(async (tx) => {
          await tx.delete(tables.counters);
          await connection.counters.insert({ id: 'one', label: 'kept' });
          throw new Error('undo');
        })
      )
    );
    expect(rolledBack.message).toBe('undo');
    expect(await connection.counters.list()).toHaveLength(1);
  });

  test('refuses a session whose dates it could not read back', async () => {
    const schema = await testSchema();
    const { connection } = await open(counters, {
      autoCreate: true,
      connection: schema.urlWith({ datestyle: 'German' }),
    });
    const error = await failure(connection.counters.list());
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toContain('DateStyle');
  });

  test('counts from one when a row brought a key below it', async () => {
    const schema = await testSchema();
    const { connection } = await open(library, {
      autoCreate: true,
      connection: schema.url,
      seed: { authors: [{ id: -3, name: 'below' }, { name: 'first' }] },
    });
    expect(await connection.authors.list()).toEqual([
      { id: -3, name: 'below' },
      { id: 1, name: 'first' },
    ]);
  });

  test('seeds a child that is listed before its parent', async () => {
    const schema = await testSchema();
    const rows = [
      { id: 'shoes', parentId: 'clothing' },
      { id: 'boots', parentId: 'shoes' },
      { id: 'clothing' },
      { id: 'misc', parentId: 'misc' },
    ];
    const options = {
      autoCreate: true,
      connection: schema.url,
      mockSeed: { categories: rows },
      seed: { categories: rows },
    };
    const { connection, db } = await open(categories, options);
    expect(await connection.categories.list()).toHaveLength(4);
    const mock = await db.mock?.();
    expect(await mock?.categories.list()).toHaveLength(4);
  });

  test('tries to connect again after a factory that failed', async () => {
    const schema = await testSchema();
    let attempts = 0;
    const { connection } = await open(counters, {
      autoCreate: true,
      connection: () => {
        attempts += 1;
        if (attempts === 1) {
          throw Object.assign(new Error('connect ECONNREFUSED'), {
            code: 'ECONNREFUSED',
          });
        }
        return new Pool({ connectionString: schema.url });
      },
    });
    expect(await failure(connection.counters.list())).toBeInstanceOf(
      NetworkError
    );
    expect(await connection.counters.list()).toEqual([]);
  });

  test('fires the change signals of a table', async () => {
    const schema = await testSchema();
    const { connection, db } = await open(counters, {
      autoCreate: true,
      connection: schema.url,
      id: 'main',
    });
    const fired: string[] = [];
    const bound = db.from(
      createTrailContext({
        extensions: { main: connection },
        fire: ((signal: { readonly id: string }) => {
          fired.push(signal.id);
          return Promise.resolve(Result.ok());
        }) as never,
      })
    );
    await bound.counters.insert({ id: 'one', label: '1' });
    await bound.counters.update('one', { label: '2' });
    await bound.counters.remove('one');
    expect(fired).toEqual([
      'main:counters.created',
      'main:counters.updated',
      'main:counters.removed',
    ]);
  });

  test('runs a hand-written query on the same tables', async () => {
    const schema = await testSchema();
    const { connection } = await open(counters, {
      autoCreate: true,
      connection: schema.url,
    });
    await connection.counters.insert({ id: 'one', label: '1' });
    expect(
      await connection.query(({ drizzle, tables }) =>
        drizzle.$count(tables.counters)
      )
    ).toBe(1);
  });

  test('a read-only store reads and cannot write', async () => {
    const schema = await testSchema();
    const writable = await open(counters, {
      autoCreate: true,
      connection: schema.url,
    });
    await writable.connection.counters.insert({ id: 'one', label: '1' });

    const db = connectReadOnlyPostgres(counters, { connection: schema.url });
    const created = await db.create(createContext);
    const connection = created.unwrap();
    cleanups.push(async () => {
      await db.dispose?.(connection);
    });
    expect(await connection.counters.list()).toHaveLength(1);
    expect(Object.keys(connection.counters).toSorted()).toEqual([
      'get',
      'list',
    ]);
    const refused = await failure(
      connection.query(({ drizzle }) =>
        drizzle.execute(sql`DELETE FROM counters`)
      )
    );
    expect(String(refused.cause)).toContain('read-only transaction');
    expect(await connection.counters.list()).toHaveLength(1);
  });
});

describe('connectPostgres options', () => {
  test('refuses an empty connection string', async () => {
    for (const connect of [connectPostgres, connectReadOnlyPostgres]) {
      const created = await connect(counters, { connection: ' ' }).create(
        createContext
      );
      expect(created.isErr() && created.error).toBeInstanceOf(ValidationError);
    }
  });

  test('refuses a seed without autoCreate', () => {
    expect(() =>
      connectPostgres(counters, {
        connection: 'postgres://localhost/app',
        seed: { counters: [{ id: 'one', label: '1' }] },
      })
    ).toThrow(ValidationError);
  });

  test('reports a server that is not there as a network error', async () => {
    const db = connectPostgres(counters, {
      connection: 'postgres://someone:hunter2@127.0.0.1:1/app',
    });
    const created = await db.create(createContext);
    const connection = created.unwrap();
    const health = await db.health?.(connection);
    const error = health?.isErr() === true ? health.error : undefined;
    expect(error).toBeInstanceOf(NetworkError);
    expect(error?.message).not.toContain('hunter2');
    expect(await failure(connection.counters.list())).toBeInstanceOf(
      NetworkError
    );
    await db.dispose?.(connection);
  });
});

describe('Postgres store mock', () => {
  const db = connectPostgres(library, {
    connection: '',
    id: 'library',
    mockSeed: { authors: [{ id: 1, name: 'Ada' }] },
  });

  test('starts from the seed and the fixtures', async () => {
    const connection = await db.mock?.();
    expect(await connection?.authors.list()).toEqual([{ id: 1, name: 'Ada' }]);
    expect(await connection?.books.list()).toHaveLength(1);
    expect(await connection?.authors.insert({ name: 'Bo' })).toEqual({
      id: 2,
      name: 'Bo',
    });
  });

  test('checks references as Postgres does', async () => {
    const connection = await db.mock?.();
    if (connection === undefined) {
      throw new Error('The Postgres store has no mock.');
    }
    expect(
      await failure(
        connection.books.insert({ authorId: 9, id: 'b', title: 't' })
      )
    ).toBeInstanceOf(ValidationError);
    expect(await failure(connection.authors.remove(1))).toBeInstanceOf(
      ValidationError
    );
    expect(await connection.books.remove('fixture')).toEqual({ deleted: true });
    expect(await connection.authors.remove(1)).toEqual({ deleted: true });
  });

  test('refuses a hand-written query', async () => {
    const connection = await db.mock?.();
    const error = await failure(
      connection?.query(() => 1) ?? Promise.resolve()
    );
    expect(error.message).toContain('needs a real database');
  });
});

const libraryDb = connectReadOnlyPostgres(library, {
  connection: '',
  id: 'library',
  mockSeed: { authors: [{ id: 1, name: 'Ada' }] },
});

const countBooks = trail('book.count', {
  implementation: async (_input, ctx) => {
    const books = await libraryDb.from(ctx).books.list();
    return Result.ok({ count: books.length });
  },
  input: z.object({}),
  intent: 'read',
  output: z.object({ count: z.number() }),
  resources: [libraryDb],
});

test('a trail reads the mock of a read-only store', async () => {
  const result = await executeTrail(
    countBooks,
    {},
    { resources: { library: await libraryDb.mock?.() } }
  );
  expect(result.unwrap()).toEqual({ count: 1 });
});
