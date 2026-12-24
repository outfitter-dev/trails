import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { deriveTrailsDbPath } from '@ontrails/core';

import type { TraceRecord } from '@ontrails/core';

import type { DevStore } from '../dev/store.js';
import { createDevStore } from '../dev/store.js';

/** Build a minimal TraceRecord for testing. */
const makeRecord = (overrides?: Partial<TraceRecord>): TraceRecord => ({
  attrs: {},
  endedAt: Date.now(),
  id: `rec-${crypto.randomUUID()}`,
  kind: 'trail',
  name: 'test-trail',
  rootId: 'root-1',
  startedAt: Date.now() - 100,
  status: 'ok',
  traceId: 'trace-1',
  trailId: 'test-trail',
  ...overrides,
});

const DAY_MS = 24 * 60 * 60 * 1000;

const makeOrderedRecords = (): {
  readonly newer: TraceRecord;
  readonly older: TraceRecord;
} => {
  const now = Date.now();
  return {
    newer: makeRecord({
      id: 'rec-new',
      name: 'second',
      startedAt: now - 1000,
    }),
    older: makeRecord({
      id: 'rec-old',
      name: 'first',
      startedAt: now - 2000,
    }),
  };
};

const writeRecords = (
  store: DevStore,
  records: readonly TraceRecord[]
): void => {
  for (const record of records) {
    store.write(record);
  }
};

const queryIds = (store: DevStore): readonly string[] =>
  store.query().map((record) => record.id);

describe('createDevStore', () => {
  let tmpDir: string;
  let store: DevStore | undefined;

  const makeTmpDir = (): string => {
    tmpDir = mkdtempSync(join(tmpdir(), 'dev-store-'));
    return tmpDir;
  };

  afterEach(() => {
    store?.close();
    store = undefined;
    if (tmpDir) {
      rmSync(tmpDir, { force: true, recursive: true });
    }
  });

  describe('lifecycle', () => {
    test('defaults to the shared XDG state path under rootDir', () => {
      const dir = makeTmpDir();
      const env = { XDG_STATE_HOME: join(dir, 'state-home') };

      store = createDevStore({ env, rootDir: dir });
      store.write(makeRecord());

      expect(existsSync(deriveTrailsDbPath({ env, rootDir: dir }))).toBe(true);
      expect(existsSync(join(dir, '.trails', 'state', 'trails.db'))).toBe(
        false
      );
    });

    test('creates a database file at the specified path', () => {
      const dir = makeTmpDir();
      const dbPath = join(dir, 'tracing.db');

      store = createDevStore({ path: dbPath });

      expect(existsSync(dbPath)).toBe(true);
    });

    test('close() closes the database connection', () => {
      const dir = makeTmpDir();
      store = createDevStore({ path: join(dir, 'tracing.db') });
      store.write(makeRecord());

      store.close();

      // Querying after close should throw
      expect(() => store?.query()).toThrow();
      /* Prevent double-close in afterEach */
      store = undefined;
    });
  });

  describe('write()', () => {
    test('persists a TraceRecord', () => {
      const dir = makeTmpDir();
      store = createDevStore({ path: join(dir, 'tracing.db') });
      const record = makeRecord();

      store.write(record);
      const results = store.query();

      expect(results).toHaveLength(1);
      expect(results[0]?.id).toBe(record.id);
      expect(results[0]?.name).toBe('test-trail');
    });

    test('persists attrs as JSON', () => {
      const dir = makeTmpDir();
      store = createDevStore({ path: join(dir, 'tracing.db') });
      const record = makeRecord({ attrs: { count: 42, key: 'value' } });

      store.write(record);
      const results = store.query();

      expect(results[0]?.attrs).toEqual({ count: 42, key: 'value' });
    });

    test('persists permit fields', () => {
      const dir = makeTmpDir();
      store = createDevStore({ path: join(dir, 'tracing.db') });
      const record = makeRecord({
        permit: { id: 'permit-1', tenantId: 'tenant-1' },
      });

      store.write(record);
      const results = store.query();

      expect(results[0]?.permit).toEqual({
        id: 'permit-1',
        tenantId: 'tenant-1',
      });
    });

    test('upserts duplicate record ids instead of throwing', () => {
      const dir = makeTmpDir();
      store = createDevStore({ path: join(dir, 'tracing.db') });

      store.write(makeRecord({ id: 'dup', name: 'first' }));
      store.write(makeRecord({ id: 'dup', name: 'updated' }));

      const results = store.query();
      expect(results).toHaveLength(1);
      expect(results[0]?.name).toBe('updated');
    });
  });

  describe('query()', () => {
    test('returns persisted records ordered by startedAt descending', () => {
      const dir = makeTmpDir();
      store = createDevStore({ path: join(dir, 'tracing.db') });
      const { newer, older } = makeOrderedRecords();

      writeRecords(store, [older, newer]);
      expect(queryIds(store)).toEqual(['rec-new', 'rec-old']);
    });

    test('filters by trailId', () => {
      const dir = makeTmpDir();
      store = createDevStore({ path: join(dir, 'tracing.db') });

      store.write(makeRecord({ id: 'a', trailId: 'users.list' }));
      store.write(makeRecord({ id: 'b', trailId: 'users.get' }));
      store.write(makeRecord({ id: 'c', trailId: 'users.list' }));

      const results = store.query({ trailId: 'users.list' });

      expect(results).toHaveLength(2);
      expect(results.every((r) => r.trailId === 'users.list')).toBe(true);
    });

    test('filters by traceId', () => {
      const dir = makeTmpDir();
      store = createDevStore({ path: join(dir, 'tracing.db') });

      store.write(makeRecord({ id: 'a', traceId: 'trace-abc' }));
      store.write(makeRecord({ id: 'b', traceId: 'trace-xyz' }));

      const results = store.query({ traceId: 'trace-abc' });

      expect(results).toHaveLength(1);
      expect(results[0]?.traceId).toBe('trace-abc');
    });

    test('stores attrs that JSON cannot hold in a readable form', () => {
      const dir = makeTmpDir();
      store = createDevStore({ path: join(dir, 'tracing.db') });
      const cyclic: Record<string, unknown> = { name: 'root' };
      cyclic['self'] = cyclic;

      store.write(
        makeRecord({
          attrs: { cyclic, error: new TypeError('bad input'), rows: 12n },
        })
      );

      expect(store.query()[0]?.attrs).toEqual({
        cyclic: { name: 'root', self: '[Circular]' },
        error: { message: 'bad input', name: 'TypeError' },
        rows: '12',
      });
    });

    test('filters by errorsOnly', () => {
      const dir = makeTmpDir();
      store = createDevStore({ path: join(dir, 'tracing.db') });

      store.write(makeRecord({ id: 'ok-1', status: 'ok' }));
      store.write(
        makeRecord({
          errorCategory: 'NotFoundError',
          id: 'err-1',
          status: 'err',
        })
      );
      store.write(makeRecord({ id: 'ok-2', status: 'ok' }));

      const results = store.query({ errorsOnly: true });

      expect(results).toHaveLength(1);
      expect(results[0]?.status).toBe('err');
    });

    test('limits results', () => {
      const dir = makeTmpDir();
      store = createDevStore({ path: join(dir, 'tracing.db') });

      for (let i = 0; i < 10; i += 1) {
        store.write(makeRecord({ id: `rec-${String(i)}` }));
      }

      const results = store.query({ limit: 5 });

      expect(results).toHaveLength(5);
    });
  });

  describe('retention', () => {
    test('defaults maxAge to seven days when not provided explicitly', () => {
      const dir = makeTmpDir();
      store = createDevStore({ path: join(dir, 'tracing.db') });

      store.write(
        makeRecord({ id: 'old', startedAt: Date.now() - 8 * DAY_MS })
      );
      store.write(makeRecord({ id: 'fresh', startedAt: Date.now() }));

      const results = store.query();
      expect(results).toHaveLength(1);
      expect(results[0]?.id).toBe('fresh');
    });

    test('enforces maxRecords by pruning oldest entries', () => {
      const dir = makeTmpDir();
      store = createDevStore({
        maxRecords: 5,
        path: join(dir, 'tracing.db'),
      });

      const now = Date.now();
      for (let i = 0; i < 8; i += 1) {
        store.write(
          makeRecord({ id: `rec-${String(i)}`, startedAt: now - i * 1000 })
        );
      }

      const results = store.query();

      expect(results.length).toBe(5);
    });

    test('prunes records older than maxAge', () => {
      const dir = makeTmpDir();
      store = createDevStore({
        maxAge: 1000,
        path: join(dir, 'tracing.db'),
      });

      store.write(makeRecord({ id: 'old', startedAt: Date.now() - 5000 }));
      store.write(makeRecord({ id: 'fresh', startedAt: Date.now() }));

      const results = store.query();
      expect(results).toHaveLength(1);
      expect(results[0]?.id).toBe('fresh');
    });
  });

  describe('count()', () => {
    test('returns the number of retained records', () => {
      const dir = makeTmpDir();
      store = createDevStore({
        maxRecords: 2,
        path: join(dir, 'tracing.db'),
      });
      const now = Date.now();

      store.write(makeRecord({ id: 'a', startedAt: now - 3000 }));
      store.write(makeRecord({ id: 'b', startedAt: now - 2000 }));
      store.write(makeRecord({ id: 'c', startedAt: now - 1000 }));

      expect(store.count()).toBe(2);
      expect(store.query()).toHaveLength(2);
    });
  });
});
