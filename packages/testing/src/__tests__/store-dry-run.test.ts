import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { deriveCliCommands } from '@ontrails/cli';
import { InternalError, run, topo } from '@ontrails/core';
import type { Resource, Result, Topo } from '@ontrails/core';
import { connectDrizzle, connectReadOnlyDrizzle } from '@ontrails/drizzle';
import { store } from '@ontrails/store';
import { jsonFile } from '@ontrails/store/jsonfile';
import { crud } from '@ontrails/store/trails';
import { z } from 'zod';

import { assertDryRunIsolated } from '../index.js';

const notes = store({
  notes: {
    primaryKey: 'id',
    schema: z.object({ id: z.string(), text: z.string() }),
  },
});

const expectOk = <T>(result: Result<T, Error>): T => {
  if (result.isErr()) {
    throw result.error;
  }
  return result.value;
};

const expectError = (result: Result<unknown, Error>): Error => {
  if (result.isOk()) {
    throw new Error('Expected an error');
  }
  return result.error;
};

const connect = async <T>(resource: Resource<T>): Promise<T> =>
  expectOk(await resource.create({ config: undefined, env: {} }));

const startDryRun = async <T>(resource: Resource<T>, live: T) => {
  if (resource.dryRun === undefined) {
    throw new Error('Expected a dry run');
  }
  return expectOk(await resource.dryRun(live));
};

let scratch: string;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'store-dry-run-'));
});

afterEach(() => {
  rmSync(scratch, { force: true, recursive: true });
});

describe('JSON file store', () => {
  const open = () => jsonFile(notes, { dir: scratch, id: 'json.notes' });

  test('passes the resource contract test', async () => {
    const resource = open();
    const live = await connect(resource);
    await live.notes.upsert({ id: 'a', text: 'live' });

    await assertDryRunIsolated(resource, {
      live,
      snapshot: (connection) => connection.notes.list(),
      write: (connection) => connection.notes.upsert({ id: 'b', text: 'b' }),
    });
    await assertDryRunIsolated(resource, {
      snapshot: (connection) => connection.notes.list(),
      write: (connection) => connection.notes.upsert({ id: 'b', text: 'b' }),
    });
  });

  test('stages updates and removals, and leaves the files alone', async () => {
    const resource = open();
    const live = await connect(resource);
    await live.notes.upsert({ id: 'a', text: 'live' });
    await live.notes.upsert({ id: 'b', text: 'live' });
    const [file = ''] = readdirSync(scratch);
    const before = readFileSync(join(scratch, file), 'utf8');

    const { instance } = await startDryRun(resource, live);
    await instance.notes.upsert({ id: 'a', text: 'staged' });
    await instance.notes.remove('b');

    expect(await instance.notes.list()).toEqual([{ id: 'a', text: 'staged' }]);
    expect(await live.notes.get('a')).toEqual({ id: 'a', text: 'live' });
    expect(await live.notes.get('b')).toEqual({ id: 'b', text: 'live' });
    expect(readFileSync(join(scratch, file), 'utf8')).toBe(before);
  });

  test('connecting and a dry run create no files', async () => {
    const resource = open();
    const live = await connect(resource);
    const { instance } = await startDryRun(resource, live);
    await instance.notes.upsert({ id: 'a', text: 'staged' });

    expect(readdirSync(scratch)).toEqual([]);

    await live.notes.upsert({ id: 'a', text: 'live' });
    expect(readdirSync(scratch)).toHaveLength(1);
  });
});

describe('Drizzle SQLite store', () => {
  const file = () => join(scratch, 'notes.sqlite');
  const open = (url = file()) =>
    connectDrizzle(notes, { id: 'sqlite.notes', url });
  const readFileRows = (): unknown[] => {
    const client = new Database(file(), { readonly: true });
    try {
      return client.query('SELECT id, text FROM notes ORDER BY id').all();
    } finally {
      client.close();
    }
  };

  test.each([
    ['a file', () => file()],
    ['an in-memory database', () => ':memory:'],
  ])('passes the resource contract test on %s', async (_name, url) => {
    const resource = open(url());
    const live = await connect(resource);
    await live.notes.insert({ id: 'a', text: 'live' });

    await assertDryRunIsolated(resource, {
      live,
      snapshot: (connection) => connection.notes.list(),
      write: (connection) => connection.notes.insert({ id: 'b', text: 'b' }),
    });
  });

  test('covers the raw query handle', async () => {
    const resource = open();
    const live = await connect(resource);
    await live.notes.insert({ id: 'a', text: 'live' });

    await assertDryRunIsolated(resource, {
      live,
      snapshot: (connection) =>
        connection.query(({ drizzle, tables }) =>
          drizzle.select().from(tables.notes).all()
        ),
      write: (connection) =>
        connection.query(({ drizzle, tables }) =>
          drizzle.update(tables.notes).set({ text: 'staged' }).run()
        ),
    });
    expect(readFileRows()).toEqual([{ id: 'a', text: 'live' }]);
  });

  test('connecting and a dry run create no file', async () => {
    const resource = open();
    const live = await connect(resource);
    const { dispose, instance } = await startDryRun(resource, live);

    await instance.notes.insert({ id: 'a', text: 'staged' });

    expect(await instance.notes.list()).toHaveLength(1);
    expect(existsSync(file())).toBe(false);
    await dispose?.();

    // The live store still works, and creates its file on first use.
    expect(await live.notes.list()).toEqual([]);
    expect(existsSync(file())).toBe(true);
  });

  test('copies rows another connection wrote, without opening the store', async () => {
    const writer = await connect(open());
    await writer.notes.insert({ id: 'a', text: 'written' });

    const resource = open();
    const live = await connect(resource);
    const { instance } = await startDryRun(resource, live);
    await instance.notes.remove('a');

    expect(await instance.notes.list()).toEqual([]);
    expect(await writer.notes.list()).toEqual([{ id: 'a', text: 'written' }]);
  });

  test('leaves the log of a writer that never closed alone', async () => {
    // Copying an open database's files is what an unclean exit leaves behind.
    const crashed = join(scratch, 'crashed.sqlite');
    const writer = await connect(open(crashed));
    await writer.notes.insert({ id: 'a', text: 'logged' });
    copyFileSync(crashed, file());
    copyFileSync(`${crashed}-wal`, `${file()}-wal`);
    const read = () => [readFileSync(file()), readFileSync(`${file()}-wal`)];
    const before = read();

    const resource = open();
    const { instance } = await startDryRun(resource, await connect(resource));

    expect(await instance.notes.list()).toEqual([{ id: 'a', text: 'logged' }]);
    await instance.notes.remove('a');
    expect(read()).toEqual(before);
  });

  test('sets up a missing schema in the copy only', async () => {
    const other = new Database(file(), { create: true });
    other.run('CREATE TABLE other (id TEXT)');
    other.close();

    const resource = open();
    const { instance } = await startDryRun(resource, await connect(resource));
    await instance.notes.insert({ id: 'a', text: 'staged' });

    const client = new Database(file(), { readonly: true });
    expect(client.query('SELECT name FROM sqlite_master').all()).toEqual([
      { name: 'other' },
    ]);
    client.close();
  });

  test('sees seed rows it has not written to the file', async () => {
    const resource = connectDrizzle(notes, {
      id: 'sqlite.seeded',
      seed: { notes: [{ id: 'seed', text: 'seeded' }] },
      url: file(),
    });
    const { instance } = await startDryRun(resource, await connect(resource));

    expect(await instance.notes.list()).toEqual([
      { id: 'seed', text: 'seeded' },
    ]);
    expect(existsSync(file())).toBe(false);
  });

  test('refuses use after either connection is disposed', async () => {
    const resource = open();
    const live = await connect(resource);
    const { dispose, instance } = await startDryRun(resource, live);
    await dispose?.();

    await expect(instance.notes.list()).rejects.toThrow('closed');
    expect(await live.notes.list()).toEqual([]);

    await resource.dispose?.(live);
    await expect(live.notes.list()).rejects.toThrow('closed');
  });

  test('refuses a connection it did not open', async () => {
    const resource = open();
    const live = await connect(resource);
    const result = await resource.dryRun?.({ ...live });

    expect(result && expectError(result)).toBeInstanceOf(InternalError);
  });

  test('still reports an unusable path when connecting', async () => {
    const corrupt = join(scratch, 'corrupt.sqlite');
    writeFileSync(corrupt, 'this is not a database, but it is long enough');
    mkdirSync(join(scratch, 'directory'));

    for (const url of [
      corrupt,
      join(scratch, 'directory'),
      join(scratch, 'missing', 'notes.sqlite'),
      join(corrupt, 'notes.sqlite'),
    ]) {
      const result = await open(url).create({ config: undefined, env: {} });
      expect(expectError(result)).toBeInstanceOf(InternalError);
    }
  });

  test.skipIf(process.getuid?.() === 0)(
    'dry runs a file it may only read',
    async () => {
      const writer = open();
      const connection = await connect(writer);
      await connection.notes.insert({ id: 'a', text: 'live' });
      await writer.dispose?.(connection);
      chmodSync(file(), 0o444);

      const resource = open();
      const { instance } = await startDryRun(resource, await connect(resource));
      await instance.notes.remove('a');
      expect(await instance.notes.list()).toEqual([]);
    }
  );
});

describe('support', () => {
  const expectDerivedDryRun = async (app: Topo): Promise<void> => {
    const offered = expectOk(deriveCliCommands(app)).filter((command) =>
      command.flags.some((flag) => flag.name === 'dry-run')
    );
    expect(offered.map((command) => command.trail.id).toSorted()).toEqual([
      'notes.create',
      'notes.delete',
      'notes.update',
    ]);

    const result = await run(
      app,
      'notes.create',
      { id: 'a', text: 'staged' },
      { dryRun: true }
    );
    expect(expectOk(result)).toEqual({ id: 'a', text: 'staged' });
    expect(readdirSync(scratch)).toEqual([]);
  };

  test('derived CRUD trails on a JSON file store need no declaration', async () => {
    const resource = jsonFile(notes, { dir: scratch, id: 'store.notes' });
    const trails = crud(notes.tables.notes, resource);
    await expectDerivedDryRun(topo('notes', { resource, ...trails }));
  });

  test('derived CRUD trails on a Drizzle store need no declaration', async () => {
    const resource = connectDrizzle(notes, {
      id: 'store.notes',
      url: join(scratch, 'notes.sqlite'),
    });
    const trails = crud(notes.tables.notes, resource);
    await expectDerivedDryRun(topo('notes', { resource, ...trails }));
  });

  test('a store bound as readonly says so', () => {
    const resource = connectReadOnlyDrizzle(notes, {
      id: 'readonly.notes',
      url: ':memory:',
    });
    expect(resource.access).toBe('readonly');
    expect(resource.dryRun).toBeUndefined();
  });
});
