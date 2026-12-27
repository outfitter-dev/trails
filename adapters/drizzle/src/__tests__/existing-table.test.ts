import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import {
  AlreadyExistsError,
  ConflictError,
  ValidationError,
  renderPublicError,
} from '@ontrails/core';
import { store as defineStore } from '@ontrails/store';
import { testTempDir } from '@ontrails/test-support';
import { sql } from 'drizzle-orm';
import { join } from 'node:path';
import { z } from 'zod';

import { connectDrizzle, connectReadOnlyDrizzle } from '../index.js';

const makeFile = (...statements: readonly string[]): string => {
  const root = testTempDir('store-drizzle-existing-');
  const url = join(root, 'peaks.sqlite');
  const client = new Database(url, { create: true });
  for (const statement of statements) {
    client.run(statement);
  }
  client.close();
  return url;
};

interface Unwrappable<T> {
  unwrap(): T;
}

const input = { config: undefined, cwd: '/', env: {}, workspaceRoot: '/' };

const open = async <T>(db: {
  create(context: typeof input): PromiseLike<Unwrappable<T>> | Unwrappable<T>;
}): Promise<T> => {
  const created = await db.create(input);
  return created.unwrap();
};

const peaks = defineStore({
  peaks: {
    indexes: ['route'],
    primaryKey: 'id',
    schema: z.object({
      id: z.string(),
      name: z.string(),
      route: z.string().default('unknown'),
    }),
  },
});

const PEAKS_WITHOUT_ROUTE = [
  'CREATE TABLE peaks (id TEXT NOT NULL PRIMARY KEY, name TEXT NOT NULL)',
  "INSERT INTO peaks VALUES ('rainier', 'Rainier')",
] as const;

const failureOf = async (work: Promise<unknown>): Promise<Error> => {
  try {
    await work;
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
  }
  throw new Error('Expected the store call to fail');
};

describe('a table that lacks a column', () => {
  test('refuses every accessor call and names the column', async () => {
    const db = connectDrizzle(peaks, { url: makeFile(...PEAKS_WITHOUT_ROUTE) });
    const connection = await open(db);
    const calls = [
      () => connection.peaks.get('rainier'),
      () => connection.peaks.list(),
      () => connection.peaks.insert({ id: 'adams', name: 'Adams' }),
      () => connection.peaks.update('rainier', { name: 'Tahoma' }),
      () => connection.peaks.upsert({ id: 'adams', name: 'Adams' }),
      () => connection.peaks.remove('rainier'),
    ];

    for (const call of calls) {
      const failure = await failureOf(call());
      expect(failure).toBeInstanceOf(ValidationError);
      expect(renderPublicError(failure).message).toBe(
        'Store table "peaks" exists without a column for: route. The Drizzle store never alters an existing table. Add the missing columns, then try again.'
      );
    }
    await db.dispose?.(connection);
  });

  test('refuses reads through a read-only store', async () => {
    const db = connectReadOnlyDrizzle(peaks, {
      url: makeFile(...PEAKS_WITHOUT_ROUTE),
    });
    const connection = await open(db);

    expect(await failureOf(connection.peaks.list())).toBeInstanceOf(
      ValidationError
    );
    await db.dispose?.(connection);
  });

  test('works again once the column is added, also through query()', async () => {
    const db = connectDrizzle(peaks, { url: makeFile(...PEAKS_WITHOUT_ROUTE) });
    const connection = await open(db);
    await failureOf(connection.peaks.list());

    await connection.query(({ drizzle }) =>
      drizzle.run(sql`ALTER TABLE peaks ADD COLUMN route TEXT`)
    );

    // The old row has no value for the field, so it reads as the default.
    expect(await connection.peaks.list()).toEqual([
      { id: 'rainier', name: 'Rainier', route: 'unknown' },
    ]);
    await db.dispose?.(connection);
  });

  test('is noticed when another connection drops the column', async () => {
    const url = makeFile();
    const db = connectDrizzle(peaks, { url });
    const connection = await open(db);
    await connection.peaks.insert({ id: 'adams', name: 'Adams' });

    const other = new Database(url);
    other.run('DROP INDEX peaks_route_idx');
    other.run('ALTER TABLE peaks DROP COLUMN route');
    other.close();

    expect(await failureOf(connection.peaks.get('adams'))).toBeInstanceOf(
      ValidationError
    );
    await db.dispose?.(connection);
  });

  test('refuses seed rows', async () => {
    const db = connectDrizzle(peaks, {
      seed: { peaks: [{ id: 'adams', name: 'Adams' }] },
      url: makeFile(...PEAKS_WITHOUT_ROUTE),
    });
    const connection = await open(db);

    expect(await failureOf(connection.peaks.list())).toBeInstanceOf(
      ValidationError
    );
    await db.dispose?.(connection);
  });

  test('is noticed when a table is named like the SQLite function', async () => {
    const db = connectDrizzle(peaks, {
      url: makeFile(
        ...PEAKS_WITHOUT_ROUTE,
        'CREATE TABLE pragma_table_xinfo (id TEXT)'
      ),
    });
    const connection = await open(db);

    const failure = await failureOf(connection.peaks.list());
    expect(failure).toBeInstanceOf(ValidationError);
    expect(failure.message).toContain('without a column for: route');
    await db.dispose?.(connection);
  });

  test('matches column names without regard to case', async () => {
    const db = connectDrizzle(peaks, {
      url: makeFile(
        'CREATE TABLE peaks (ID TEXT NOT NULL PRIMARY KEY, Name TEXT NOT NULL, Route TEXT)'
      ),
    });
    const connection = await open(db);

    expect(await connection.peaks.list()).toEqual([]);
    await db.dispose?.(connection);
  });
});

describe('constraint failures', () => {
  test('keep SQL and row data out of the public message', async () => {
    const db = connectDrizzle(peaks, {
      url: makeFile(
        "CREATE TABLE peaks (id TEXT NOT NULL PRIMARY KEY, name TEXT NOT NULL CHECK (name <> 'Secret'), route TEXT, height INTEGER NOT NULL DEFAULT 0)"
      ),
    });
    const connection = await open(db);
    await connection.peaks.insert({ id: 'adams', name: 'Adams' });

    const duplicate = await failureOf(
      connection.peaks.insert({ id: 'adams', name: 'Adams' })
    );
    const refused = await failureOf(
      connection.peaks.insert({ id: 'hood', name: 'Secret' })
    );

    expect(duplicate).toBeInstanceOf(AlreadyExistsError);
    expect(refused).toBeInstanceOf(ValidationError);
    for (const failure of [duplicate, refused]) {
      expect(renderPublicError(failure).message).not.toMatch(
        /adams|secret|<>|insert into/i
      );
    }
    await db.dispose?.(connection);
  });

  test('name a column that the schema no longer has', async () => {
    const db = connectDrizzle(peaks, {
      url: makeFile(
        'CREATE TABLE peaks (id TEXT NOT NULL PRIMARY KEY, name TEXT NOT NULL, route TEXT, height INTEGER NOT NULL)'
      ),
    });
    const connection = await open(db);

    const failure = await failureOf(
      connection.peaks.insert({ id: 'adams', name: 'Adams' })
    );

    expect(failure).toBeInstanceOf(ValidationError);
    expect(failure.message).toContain('"height"');
    await db.dispose?.(connection);
  });

  test('report a removal that another row blocks as a conflict', async () => {
    const db = connectDrizzle(
      defineStore({
        climbs: {
          primaryKey: 'id',
          references: { peakId: 'peaks' },
          schema: z.object({ id: z.string(), peakId: z.string() }),
        },
        peaks: {
          primaryKey: 'id',
          schema: z.object({ id: z.string() }),
        },
      }),
      { url: makeFile() }
    );
    const connection = await open(db);
    await connection.peaks.insert({ id: 'adams' });
    await connection.climbs.insert({ id: 'first', peakId: 'adams' });

    expect(await failureOf(connection.peaks.remove('adams'))).toBeInstanceOf(
      ConflictError
    );
    await db.dispose?.(connection);
  });
});

describe('optional fields', () => {
  test('are saved without a value, read back and listed', async () => {
    const db = connectDrizzle(
      defineStore({
        climbs: {
          primaryKey: 'id',
          schema: z.object({
            climbedAt: z.date().optional(),
            id: z.string(),
            notes: z.string().nullable().optional(),
            partners: z.array(z.string()).optional(),
            route: z.string().optional(),
          }),
        },
      }),
      { url: makeFile() }
    );
    const connection = await open(db);

    const saved = await connection.climbs.insert({ id: 'first', notes: null });
    await connection.climbs.upsert({ id: 'second', route: 'Emmons' });

    expect(saved).toEqual({ id: 'first', notes: null });
    expect(await connection.climbs.get('first')).toEqual(saved);
    expect(await connection.climbs.list()).toHaveLength(2);
    expect(
      await connection.climbs.update('first', { route: 'Liberty Ridge' })
    ).toEqual({ id: 'first', notes: null, route: 'Liberty Ridge' });
    await db.dispose?.(connection);
  });
});
