import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { store } from '@ontrails/store';
import { Miniflare } from 'miniflare';
import { z } from 'zod';

import { connectD1, renderD1SchemaSql } from '../index.js';
import type { CloudflareD1Database } from '../index.js';

const definition = store({
  notes: {
    identity: 'id',
    indexes: ['ownerId', 'pinned', 'rank'],
    schema: z.object({
      id: z.string(),
      ownerId: z.string(),
      pinned: z.boolean().optional(),
      rank: z.number().nullable(),
    }),
  },
});

const rows = [
  { id: 'c', ownerId: 'ada', pinned: true, rank: 1 },
  { id: 'a', ownerId: 'ada', pinned: false, rank: 0.1 },
  { id: 'b', ownerId: 'bob', rank: null },
  { id: 'd', ownerId: '1', pinned: true, rank: 1 },
];

let runtime: Miniflare;
let database: CloudflareD1Database;

beforeAll(async () => {
  runtime = new Miniflare({
    workers: [
      {
        config: {
          compatibilityDate: '2026-12-04',
          env: { DB: { id: 'DB', type: 'd1' } },
          manifest: {
            mainModule: 'worker.mjs',
            modules: {
              'worker.mjs': {
                contents: 'export default {fetch(){return new Response("ok")}}',
                type: 'esm',
              },
            },
          },
          name: 'd1-indexes-fixture',
        },
      },
    ],
  });
  await runtime.ready;
  database = await runtime.getD1Database('DB');
}, 120_000);

afterAll(async () => {
  await runtime?.dispose();
});

/** Records each statement, with SQLite's plan for the reads. */
const observe = () => {
  const reads: { sql: string; values: readonly unknown[] }[] = [];
  const observed: CloudflareD1Database = {
    exec: (sql) => database.exec(sql),
    prepare: (sql) => {
      const statement = database.prepare(sql);
      return {
        all: () => statement.all(),
        bind: (...values) => {
          reads.push({ sql, values });
          return statement.bind(...values);
        },
        first: () => statement.first(),
        run: () => statement.run(),
      };
    },
  };
  const lastPlan = async (): Promise<string> => {
    const read = reads.at(-1);
    if (read === undefined) {
      throw new Error('Nothing was read.');
    }
    const plan = await database
      .prepare(`EXPLAIN QUERY PLAN ${read.sql}`)
      .bind(...read.values)
      .all<{ detail: string }>();
    return (plan.results ?? []).map(({ detail }) => detail).join('; ');
  };
  return { lastPlan, observed };
};

const seeded = async (tablePrefix: string) => {
  const { lastPlan, observed } = observe();
  const connection = connectD1(definition, observed, {
    autoCreate: true,
    seed: { notes: rows },
    tablePrefix,
  });
  return { connection, lastPlan };
};

const ids = (entities: readonly { readonly id: string }[]) =>
  entities.map(({ id }) => id);

describe('D1 secondary indexes', () => {
  test('renders one create-only index for each declared field', () => {
    const [table, ...indexes] = renderD1SchemaSql(definition)
      .trim()
      .split('\n');
    expect(table).toStartWith('CREATE TABLE IF NOT EXISTS "store.notes"');
    expect(indexes).toEqual([
      `CREATE INDEX IF NOT EXISTS "store.notes.ownerId_idx" ON "store.notes" (json_extract(entity, '$."ownerId"'), id);`,
      `CREATE INDEX IF NOT EXISTS "store.notes.pinned_idx" ON "store.notes" (json_extract(entity, '$."pinned"'), id);`,
      `CREATE INDEX IF NOT EXISTS "store.notes.rank_idx" ON "store.notes" (json_extract(entity, '$."rank"'), id);`,
    ]);
  });

  test('names stay distinct when table and field names run together', () => {
    const schema = z.object({ b_c: z.string(), c: z.string(), id: z.string() });
    const sql = renderD1SchemaSql(
      store({
        a: { identity: 'id', indexes: ['b_c'], schema },
        a_b: { identity: 'id', indexes: ['c'], schema },
      })
    );
    expect(sql).toContain('"store.a.b_c_idx"');
    expect(sql).toContain('"store.a_b.c_idx"');
  });

  test('a filter on an indexed field searches the index and keeps the order', async () => {
    const { connection, lastPlan } = await seeded('search');
    expect(ids(await connection.notes.list({ ownerId: 'ada' }))).toEqual([
      'a',
      'c',
    ]);
    const plan = await lastPlan();
    expect(plan).toContain('SEARCH');
    expect(plan).toContain('search.notes.ownerId_idx');
    expect(plan).not.toContain('TEMP B-TREE');
  });

  test('filters mean the same with and without an index', async () => {
    const { connection } = await seeded('same');
    const list = async (filters: Parameters<typeof connection.notes.list>[0]) =>
      ids(await connection.notes.list(filters));
    expect(await list({ pinned: true })).toEqual(['c', 'd']);
    expect(await list({ pinned: false })).toEqual(['a']);
    expect(await list({ rank: 1 })).toEqual(['c', 'd']);
    expect(await list({ rank: 0.1 })).toEqual(['a']);
    expect(await list({ rank: null })).toEqual(['b']);
    expect(await list({ ownerId: '1' })).toEqual(['d']);
    expect(await list({ ownerId: 'ada', pinned: true })).toEqual(['c']);
    expect(await list({ id: 'b' })).toEqual(['b']);
    expect(
      ids(await connection.notes.list({ rank: 1 }, { offset: 1 }))
    ).toEqual(['d']);
  });

  test('an updated row moves in the index', async () => {
    const { connection } = await seeded('update');
    await connection.notes.upsert({ id: 'a', ownerId: 'bob', rank: 2 });
    expect(ids(await connection.notes.list({ ownerId: 'ada' }))).toEqual(['c']);
    expect(ids(await connection.notes.list({ ownerId: 'bob' }))).toEqual([
      'a',
      'b',
    ]);
  });

  test('works before the indexes exist, and gains them from the rendered SQL', async () => {
    await database.exec(
      'CREATE TABLE "older.notes" (id TEXT PRIMARY KEY, entity TEXT NOT NULL, version INTEGER);'
    );
    const { lastPlan, observed } = observe();
    const { notes } = connectD1(definition, observed, { tablePrefix: 'older' });
    await notes.upsert({ id: 'a', ownerId: 'ada', rank: 1 });
    expect(ids(await notes.list({ ownerId: 'ada' }))).toEqual(['a']);
    expect(await lastPlan()).toContain('SCAN');

    await database.exec(
      renderD1SchemaSql(definition, { tablePrefix: 'older' })
    );
    expect(ids(await notes.list({ ownerId: 'ada' }))).toEqual(['a']);
    expect(await lastPlan()).toContain('older.notes.ownerId_idx');
  });

  test('does not index a field whose stored value can differ from its parsed value', async () => {
    const loose = store({
      entries: {
        identity: 'id',
        indexes: [
          'at',
          'coerced',
          'defaulted',
          'homepage',
          'lowered',
          'rewritten',
          'email',
          'state',
          'checked',
        ],
        schema: z.object({
          at: z.coerce.date(),
          checked: z.string().check((payload) => {
            payload.value = payload.value.trim();
          }),
          coerced: z.coerce.string(),
          defaulted: z.string().default('open'),
          email: z.email().min(3),
          homepage: z.url(),
          id: z.string(),
          lowered: z.string().toLowerCase(),
          rewritten: z.string().transform((value) => value.trim()),
          state: z.enum(['open', 'done']).refine((value) => value.length > 0),
        }),
      },
    });
    const sql = renderD1SchemaSql(loose, { tablePrefix: 'loose' });
    expect([...sql.matchAll(/entries\.(\w+)_idx/gu)].map(([, f]) => f)).toEqual(
      ['email', 'state']
    );

    // A row from before `defaulted` existed still matches the default. Text
    // from before a field had a transform is read as it was saved.
    await database.exec(sql);
    await database
      .prepare('INSERT INTO "loose.entries" (id, entity) VALUES (?, ?)')
      .bind(
        '"old"',
        JSON.stringify({
          at: '2026-01-01',
          checked: ' padded ',
          coerced: 5,
          email: 'a@example.com',
          homepage: 'https://example.com',
          id: 'old',
          lowered: 'Mixed',
          rewritten: ' padded ',
          state: 'open',
        })
      )
      .run();
    const { entries } = connectD1(loose, database, { tablePrefix: 'loose' });
    for (const filters of [
      { defaulted: 'open' },
      { checked: ' padded ' },
      { coerced: '5' },
      { lowered: 'Mixed' },
      { rewritten: ' padded ' },
      { at: new Date('2026-01-01') },
      { state: 'open' as const },
    ]) {
      expect(ids(await entries.list(filters))).toEqual(['old']);
    }
  });
});
