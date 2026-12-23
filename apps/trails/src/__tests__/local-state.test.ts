import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { Database } from 'bun:sqlite';

import { deriveTrailsDbPath, openWriteTrailsDb, Result } from '@ontrails/core';

import { localState } from '../local-state.js';
import type { LocalState } from '../local-state.js';

let scratch: string;
let root: string;
let stateHome: string | undefined;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'local-state-'));
  root = join(scratch, 'app');
  mkdirSync(root);
  stateHome = process.env['TRAILS_STATE_HOME'];
  process.env['TRAILS_STATE_HOME'] = join(scratch, 'state');
});

afterEach(() => {
  if (stateHome === undefined) {
    delete process.env['TRAILS_STATE_HOME'];
  } else {
    process.env['TRAILS_STATE_HOME'] = stateHome;
  }
  rmSync(scratch, { force: true, recursive: true });
});

const expectOk = <T>(result: Result<T, Error>): T => {
  if (result.isErr()) {
    throw result.error;
  }
  return result.value;
};

const openLive = async (): Promise<LocalState> =>
  expectOk(await localState.create({ config: undefined } as never));

const openDryRun = async (live: LocalState): Promise<LocalState> => {
  const staged = expectOk(
    (await localState.dryRun?.(live)) ??
      Result.err(new Error('local.state has no dry run'))
  );
  return staged.instance;
};

const addNote =
  (text: string) =>
  (db: Database): Result<void, Error> => {
    db.run('CREATE TABLE IF NOT EXISTS notes (text TEXT)');
    db.run('INSERT INTO notes VALUES (?)', [text]);
    return Result.ok();
  };

const readNotes = (state: LocalState): readonly string[] =>
  expectOk(
    state.change(root, (db) =>
      Result.ok(
        db
          .query<{ text: string }, []>('SELECT text FROM notes ORDER BY text')
          .all()
          .map((row) => row.text)
      )
    )
  );

describe('local state', () => {
  test('a dry run creates no file when there is no database', async () => {
    const staged = await openDryRun(await openLive());

    expect(staged.exists(root)).toBe(false);
    expectOk(staged.change(root, addNote('staged')));

    expect(staged.exists(root)).toBe(true);
    expect(readNotes(staged)).toEqual(['staged']);
    expect(existsSync(join(scratch, 'state'))).toBe(false);
  });

  test('a dry run sees the real records and keeps its own to itself', async () => {
    const live = await openLive();
    expectOk(live.change(root, addNote('live')));
    const staged = await openDryRun(live);

    expectOk(staged.change(root, addNote('staged')));

    expect(readNotes(staged)).toEqual(['live', 'staged']);
    expect(readNotes(live)).toEqual(['live']);
  });

  test('a dry run sees records that are still in the write-ahead log', async () => {
    const live = await openLive();
    const writer = openWriteTrailsDb({ rootDir: root });
    try {
      expectOk(addNote('uncheckpointed')(writer));

      expect(readNotes(await openDryRun(live))).toEqual(['uncheckpointed']);
    } finally {
      writer.close();
    }
  });

  test('a dry run leaves no files beside a database nobody has open', async () => {
    const live = await openLive();
    expectOk(live.change(root, addNote('live')));
    const directory = dirname(deriveTrailsDbPath({ rootDir: root }));
    const before = readdirSync(directory);
    const staged = await openDryRun(live);

    expectOk(staged.change(root, addNote('staged')));

    expect(readNotes(staged)).toEqual(['live', 'staged']);
    expect(readdirSync(directory)).toEqual(before);
  });

  test('a dry run lists the files it would remove, and only it sees them gone', async () => {
    const live = await openLive();
    expectOk(live.change(root, addNote('live')));
    mkdirSync(join(root, '.trails/state'), { recursive: true });
    writeFileSync(join(root, '.trails/state/trails.db'), 'old');
    const staged = await openDryRun(live);
    const dbPath = deriveTrailsDbPath({ rootDir: root });

    const planned = expectOk(staged.remove(root));

    expect(planned).toContain(dbPath);
    expect(planned).toContain('.trails/state/trails.db');
    expect(staged.exists(root)).toBe(false);
    expect(expectOk(staged.remove(root))).toEqual([]);
    expect(live.exists(root)).toBe(true);

    expect(expectOk(live.remove(root))).toEqual(planned);
    expect(live.exists(root)).toBe(false);
    expect(readdirSync(join(root, '.trails/state'))).toEqual([]);
  });

  test('a removed database starts empty again', async () => {
    const live = await openLive();
    expectOk(live.change(root, addNote('live')));
    const staged = await openDryRun(live);

    expectOk(staged.remove(root));
    expectOk(staged.change(root, addNote('new')));

    expect(readNotes(staged)).toEqual(['new']);
    expect(readNotes(live)).toEqual(['live']);
  });

  test('a copy of a dry run starts from what it staged', async () => {
    const staged = await openDryRun(await openLive());
    expectOk(staged.change(root, addNote('staged')));

    const copy = staged.fork();
    expectOk(copy.change(root, addNote('copied')));

    expect(readNotes(copy)).toEqual(['copied', 'staged']);
    expect(readNotes(staged)).toEqual(['staged']);
  });

  test('an unreadable database is reported, not thrown', async () => {
    const live = await openLive();
    const dbPath = deriveTrailsDbPath({ rootDir: root });
    mkdirSync(join(dbPath, '..'), { recursive: true });
    writeFileSync(dbPath, 'not a database');
    const staged = await openDryRun(live);

    expect(staged.change(root, addNote('x')).isErr()).toBe(true);
    expect(live.change(root, addNote('x')).isErr()).toBe(true);
  });
});
