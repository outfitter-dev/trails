import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  readdir,
  stat,
  symlink,
} from 'node:fs/promises';
import { join } from 'node:path';
import { ConflictError, Result, topo, trail } from '@ontrails/core';
import { store as defineStore } from '@ontrails/store';
import { testTempDir } from '@ontrails/test-support';
import { beforeEach, describe, expect, test } from 'bun:test';
import { z } from 'zod';

import { connectJsonFile, jsonFile } from '../jsonfile/index.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const itemSchema = z.object({
  category: z.string().optional(),
  id: z.string(),
  name: z.string(),
});

const versionedSchema = z.object({
  id: z.string(),
  title: z.string(),
});

const timestampedSchema = z.object({
  body: z.string(),
  createdAt: z.string(),
  id: z.string(),
});

const fullTimestampSchema = z.object({
  body: z.string(),
  createdAt: z.string(),
  id: z.string(),
  updatedAt: z.string(),
});

const itemStore = defineStore({
  items: { identity: 'id', schema: itemSchema },
});

const autoIdStore = defineStore({
  items: { generated: ['id'] as const, identity: 'id', schema: itemSchema },
});

const generatedNameStore = defineStore({
  items: {
    generated: ['name'] as const,
    identity: 'id',
    schema: itemSchema,
  },
});

const fixtureStore = defineStore({
  items: {
    fixtures: [{ id: 'fixture-1', name: 'Fixture row' }],
    identity: 'id',
    schema: itemSchema,
  },
});

const versionedStore = defineStore({
  docs: { identity: 'id', schema: versionedSchema, versioned: true },
});

const timestampedStore = defineStore({
  notes: {
    generated: ['createdAt'] as const,
    identity: 'id',
    schema: timestampedSchema,
  },
});

const fullTimestampStore = defineStore({
  entries: {
    generated: ['createdAt', 'updatedAt'] as const,
    identity: 'id',
    schema: fullTimestampSchema,
  },
});

// ---------------------------------------------------------------------------
// Test setup
// ---------------------------------------------------------------------------

let dir: string;

beforeEach(async () => {
  dir = testTempDir('jsonfile-test-');
});

const expectConflictError = async (
  run: () => unknown,
  messagePart: string
): Promise<void> => {
  const outcome = await Promise.resolve()
    .then(run)
    .then(() => null)
    .catch((error: unknown) => error);
  if (outcome === null) {
    throw new Error('Expected a ConflictError');
  }
  expect(outcome).toBeInstanceOf(ConflictError);
  expect(String(outcome)).toContain(messagePart);
};

/** Copy a JSON table file into a fresh directory and load it via a new connection. */
const reloadAndList = async (
  sourceDir: string,
  fileName: string
): Promise<readonly z.infer<typeof itemSchema>[]> => {
  const reloadDir = testTempDir('jsonfile-reload-');
  await copyFile(join(sourceDir, fileName), join(reloadDir, fileName));
  const conn = await connectJsonFile(itemStore, { dir: reloadDir });
  return await conn.items.list();
};

const createMockConnection = async <TConnection>(
  factory: (() => TConnection | Promise<TConnection>) | undefined
): Promise<TConnection> => {
  if (factory === undefined) {
    throw new Error('Expected jsonfile store mock factory to be defined');
  }

  return await factory();
};

const stableGeneratedId = (): string => 'generated-id';

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('jsonfile adapter', () => {
  describe('upsert and get', () => {
    test('creates new entity', async () => {
      const conn = await connectJsonFile(itemStore, { dir });
      const result = await conn.items.upsert({ id: '1', name: 'Widget' });
      expect(result.id).toBe('1');
      expect(result.name).toBe('Widget');

      const fetched = await conn.items.get('1');
      expect(fetched).toEqual(result);
    });

    test('replaces existing entity', async () => {
      const conn = await connectJsonFile(itemStore, { dir });
      await conn.items.upsert({ id: '1', name: 'Original' });
      const updated = await conn.items.upsert({ id: '1', name: 'Updated' });
      expect(updated.name).toBe('Updated');

      const fetched = await conn.items.get('1');
      expect(fetched?.name).toBe('Updated');
    });
  });

  describe('get', () => {
    test('returns null for missing entity', async () => {
      const conn = await connectJsonFile(itemStore, { dir });
      const result = await conn.items.get('nonexistent');
      expect(result).toBeNull();
    });
  });

  describe('list', () => {
    test('returns all entities', async () => {
      const conn = await connectJsonFile(itemStore, { dir });
      await conn.items.upsert({ id: '1', name: 'A' });
      await conn.items.upsert({ id: '2', name: 'B' });
      await conn.items.upsert({ id: '3', name: 'C' });

      const all = await conn.items.list();
      expect(all).toHaveLength(3);
    });

    test('filters by field', async () => {
      const conn = await connectJsonFile(itemStore, { dir });
      await conn.items.upsert({ category: 'x', id: '1', name: 'A' });
      await conn.items.upsert({ category: 'y', id: '2', name: 'B' });
      await conn.items.upsert({ category: 'x', id: '3', name: 'C' });

      const filtered = await conn.items.list({ category: 'x' });
      expect(filtered).toHaveLength(2);
      expect(filtered.every((e) => e.category === 'x')).toBe(true);
    });

    test('limit restricts number of results', async () => {
      const conn = await connectJsonFile(itemStore, { dir });
      await conn.items.upsert({ id: '1', name: 'A' });
      await conn.items.upsert({ id: '2', name: 'B' });
      await conn.items.upsert({ id: '3', name: 'C' });

      const limited = await conn.items.list(undefined, { limit: 2 });
      expect(limited).toHaveLength(2);
    });

    test('offset skips first N results', async () => {
      const conn = await connectJsonFile(itemStore, { dir });
      await conn.items.upsert({ id: '1', name: 'A' });
      await conn.items.upsert({ id: '2', name: 'B' });
      await conn.items.upsert({ id: '3', name: 'C' });

      const skipped = await conn.items.list(undefined, { offset: 1 });
      expect(skipped).toHaveLength(2);
    });

    test('limit and offset together paginate correctly', async () => {
      const conn = await connectJsonFile(itemStore, { dir });
      await conn.items.upsert({ id: '1', name: 'A' });
      await conn.items.upsert({ id: '2', name: 'B' });
      await conn.items.upsert({ id: '3', name: 'C' });
      await conn.items.upsert({ id: '4', name: 'D' });

      const page = await conn.items.list(undefined, { limit: 2, offset: 1 });
      expect(page).toHaveLength(2);
      expect(page[0]?.name).toBe('B');
      expect(page[1]?.name).toBe('C');
    });
  });

  describe('remove', () => {
    test('deletes existing entity', async () => {
      const conn = await connectJsonFile(itemStore, { dir });
      await conn.items.upsert({ id: '1', name: 'A' });

      const result = await conn.items.remove('1');
      expect(result.deleted).toBe(true);

      const fetched = await conn.items.get('1');
      expect(fetched).toBeNull();
    });

    test('returns false for missing entity', async () => {
      const conn = await connectJsonFile(itemStore, { dir });
      const result = await conn.items.remove('nonexistent');
      expect(result.deleted).toBe(false);
    });
  });

  describe('versioning', () => {
    test('version conflict on stale upsert', async () => {
      const conn = await connectJsonFile(versionedStore, { dir });
      await conn.docs.upsert({ id: '1', title: 'Draft' });

      await expect(
        conn.docs.upsert({ id: '1', title: 'Stale', version: 99 })
      ).rejects.toBeInstanceOf(ConflictError);
    });

    test('version auto-increments', async () => {
      const conn = await connectJsonFile(versionedStore, { dir });
      const v1 = await conn.docs.upsert({ id: '1', title: 'Draft' });
      expect(v1.version).toBe(1);

      const v2 = await conn.docs.upsert({
        id: '1',
        title: 'Revised',
        version: 1,
      });
      expect(v2.version).toBe(2);
    });
  });

  describe('persistence', () => {
    test('data persists to JSON file', async () => {
      const conn = await connectJsonFile(itemStore, { dir });
      await conn.items.upsert({ id: '1', name: 'Persisted' });

      const file = Bun.file(join(dir, 'items.json'));
      const raw = await file.json();
      expect(raw).toHaveLength(1);
      expect(raw[0].name).toBe('Persisted');
    });

    test('fresh connection loads data from disk', async () => {
      // Write data through the first connection.
      const conn1 = await connectJsonFile(itemStore, { dir });
      await conn1.items.upsert({ id: '1', name: 'First' });
      await conn1.items.upsert({ id: '2', name: 'Second' });

      // Create a second temp directory and copy the persisted JSON file into
      // it. Because the module-level tableRegistry is keyed by resolved file
      // path, pointing connectJsonFile at a new directory produces a fresh
      // accessor that must load from disk rather than returning a cached
      // in-memory instance.
      const all = await reloadAndList(dir, 'items.json');
      expect(all).toHaveLength(2);
      expect(all.map((e) => e.name).toSorted()).toEqual(['First', 'Second']);
    });
  });

  describe('date fields', () => {
    test('stay dates after the table is loaded from disk', async () => {
      const eventStore = defineStore({
        events: {
          identity: 'id',
          schema: z.object({
            at: z.date(),
            endedAt: z.date().nullable().optional(),
            id: z.string(),
            log: z.array(z.object({ seenAt: z.date() })).default([]),
            note: z.string(),
          }),
        },
      });
      const at = new Date('2026-01-02T03:04:05.000Z');
      const event = {
        at,
        endedAt: null,
        id: 'event_1',
        log: [{ seenAt: at }],
        // A string field keeps text that looks like a date.
        note: at.toISOString(),
      };
      const before = await connectJsonFile(eventStore, { dir });
      await before.events.upsert(event);

      const reloadDir = join(dir, 'reloaded');
      await mkdir(reloadDir);
      await copyFile(join(dir, 'events.json'), join(reloadDir, 'events.json'));
      const after = await connectJsonFile(eventStore, { dir: reloadDir });

      expect(await after.events.get('event_1')).toEqual(event);
      expect(await after.events.list({ at: new Date(at) })).toEqual([event]);
      expect(await after.events.list({ at: new Date(0) })).toEqual([]);
    });

    test('are dates in generated timestamps, before and after a reload', async () => {
      const entryStore = defineStore({
        entries: {
          generated: ['createdAt', 'updatedAt'] as const,
          identity: 'id',
          schema: z.object({
            body: z.string(),
            createdAt: z.date(),
            id: z.string(),
            updatedAt: z.date(),
          }),
        },
      });
      const before = await connectJsonFile(entryStore, { dir });
      const created = await before.entries.upsert({ body: 'one', id: 'e1' });
      expect(created.createdAt).toBeInstanceOf(Date);
      expect(created.updatedAt).toBeInstanceOf(Date);
      expect(await before.entries.get('e1')).toEqual(created);

      const reloadDir = join(dir, 'reloaded');
      await mkdir(reloadDir);
      await copyFile(
        join(dir, 'entries.json'),
        join(reloadDir, 'entries.json')
      );
      const after = await connectJsonFile(entryStore, { dir: reloadDir });
      expect(await after.entries.get('e1')).toEqual(created);

      const updated = await after.entries.upsert({ body: 'two', id: 'e1' });
      expect(updated.createdAt).toEqual(created.createdAt);
      expect(updated.updatedAt).toBeInstanceOf(Date);
    });
  });

  describe('overlapping connections', () => {
    test('keep a write made while another connection is still loading', async () => {
      const rows = Array.from({ length: 300 }, (_, index) => ({
        id: `row-${index}`,
        name: 'old',
      }));
      for (let round = 0; round < 40; round += 1) {
        const roundDir = join(dir, `round-${round}`);
        const file = join(roundDir, 'items.json');
        await Bun.write(file, JSON.stringify(rows));

        const first = connectJsonFile(itemStore, { dir: roundDir });
        const second = connectJsonFile(itemStore, { dir: roundDir });
        const writer = await Promise.race([first, second]);
        await writer.items.upsert({ id: 'row-0', name: 'new' });
        await Promise.all([first, second]);
        await writer.items.upsert({ id: 'other', name: 'unrelated' });

        expect(await writer.items.get('row-0')).toEqual({
          id: 'row-0',
          name: 'new',
        });
        const stored = await Bun.file(file).json();
        expect(stored[0]).toEqual({ id: 'row-0', name: 'new' });
      }
    });

    test('a reader never sees a partly written table file', async () => {
      const conn = await connectJsonFile(itemStore, { dir });
      const file = join(dir, 'items.json');
      const name = 'x'.repeat(2_000_000);
      await conn.items.upsert({ id: 'row', name });

      const progress = { writing: true };
      const reader = (async () => {
        while (progress.writing) {
          expect(JSON.parse(await Bun.file(file).text())).toHaveLength(1);
        }
      })();
      for (let write = 0; write < 12; write += 1) {
        await conn.items.upsert({ id: 'row', name: `${name}${write}` });
      }
      progress.writing = false;
      await reader;

      expect(await readdir(dir)).toEqual(['items.json']);
    });

    test('keeps the table file permissions and a linked file in place', async () => {
      const target = join(dir, 'shared', 'items.json');
      await Bun.write(target, '[]');
      await chmod(target, 0o600);
      const linkedDir = join(dir, 'linked');
      await mkdir(linkedDir);
      await symlink(target, join(linkedDir, 'items.json'));

      const conn = await connectJsonFile(itemStore, { dir: linkedDir });
      await conn.items.upsert({ id: 'row', name: 'saved' });

      expect(await Bun.file(target).json()).toEqual([
        { id: 'row', name: 'saved' },
      ]);
      const saved = await stat(target);
      expect(saved.mode % 0o1000).toBe(0o600);
      const link = await lstat(join(linkedDir, 'items.json'));
      expect(link.isSymbolicLink()).toBe(true);
    });

    test('creates the target of a link that points at no file yet', async () => {
      const target = join(dir, 'later.json');
      const linkedDir = join(dir, 'linked');
      await mkdir(linkedDir);
      await symlink(target, join(linkedDir, 'items.json'));

      const conn = await connectJsonFile(itemStore, { dir: linkedDir });
      await conn.items.upsert({ id: 'row', name: 'saved' });

      expect(await Bun.file(target).json()).toEqual([
        { id: 'row', name: 'saved' },
      ]);
      const link = await lstat(join(linkedDir, 'items.json'));
      expect(link.isSymbolicLink()).toBe(true);
    });

    // Root may write anywhere, so the directory would not refuse the new file.
    test.skipIf(process.getuid?.() === 0)(
      'writes a table file in a directory that accepts no new files',
      async () => {
        const file = join(dir, 'items.json');
        await Bun.write(file, '[]');
        await chmod(dir, 0o500);
        try {
          const conn = await connectJsonFile(itemStore, { dir });
          await conn.items.upsert({ id: 'row', name: 'saved' });
          expect(await Bun.file(file).json()).toEqual([
            { id: 'row', name: 'saved' },
          ]);
        } finally {
          await chmod(dir, 0o700);
        }
      }
    );
  });

  describe('table reuse', () => {
    test('reuses the same table accessor when the config matches', async () => {
      const first = await connectJsonFile(autoIdStore, {
        dir,
        generateIdentity: stableGeneratedId,
      });
      await first.items.upsert({ name: 'First' });

      const second = await connectJsonFile(autoIdStore, {
        dir,
        generateIdentity: stableGeneratedId,
      });

      await expect(second.items.get('generated-id')).resolves.toEqual(
        expect.objectContaining({
          id: 'generated-id',
          name: 'First',
        })
      );
    });

    test('throws when a shared path is reused with a different table config', async () => {
      await connectJsonFile(itemStore, { dir });

      await expectConflictError(
        () => connectJsonFile(generatedNameStore, { dir }),
        'generatedFields'
      );
    });

    test('throws when a shared path is reused with a different identity generator', async () => {
      await connectJsonFile(autoIdStore, {
        dir,
        generateIdentity: () => 'first-id',
      });

      await expectConflictError(
        () =>
          connectJsonFile(autoIdStore, {
            dir,
            generateIdentity: () => 'second-id',
          }),
        'generateIdentity'
      );
    });

    describe('two definitions of one table', () => {
      const hikeStore = (schema: { status: string }) =>
        defineStore({
          hikes: {
            identity: 'id',
            schema: z.object({
              id: z.string(),
              status: z.string().default(schema.status),
            }),
          },
        });

      const dated = defineStore({
        hikes: {
          identity: 'id',
          schema: z.object({ id: z.string(), on: z.date() }),
        },
      });
      const texted = defineStore({
        hikes: {
          identity: 'id',
          schema: z.object({ id: z.string(), on: z.string() }),
        },
      });
      const on = '2026-07-04T09:00:00.000Z';

      test('each fills its own defaults over shared rows', async () => {
        const first = await connectJsonFile(hikeStore({ status: 'planned' }), {
          dir,
        });
        const second = await connectJsonFile(hikeStore({ status: 'done' }), {
          dir,
        });

        const one = await first.hikes.upsert({ id: 'one' });
        const two = await second.hikes.upsert({ id: 'two' });

        expect(one.status).toBe('planned');
        expect(two.status).toBe('done');
        const rows = [
          { id: 'one', status: 'planned' },
          { id: 'two', status: 'done' },
        ];
        await expect(first.hikes.list()).resolves.toEqual(rows);
        await expect(second.hikes.list()).resolves.toEqual(rows);
        expect(await Bun.file(join(dir, 'hikes.json')).json()).toEqual(rows);
      });

      test('each reads and filters dates by its own schema', async () => {
        const withDates = await connectJsonFile(dated, { dir });
        const withText = await connectJsonFile(texted, { dir });

        await withDates.hikes.upsert({ id: 'date', on: new Date(on) });
        await withText.hikes.upsert({ id: 'text', on });

        for (const id of ['date', 'text']) {
          await expect(withDates.hikes.get(id)).resolves.toEqual({
            id,
            on: new Date(on),
          });
          await expect(withText.hikes.get(id)).resolves.toEqual({ id, on });
        }
        await expect(
          withDates.hikes.list({ on: new Date(on) })
        ).resolves.toHaveLength(2);
        await expect(withText.hikes.list({ on })).resolves.toHaveLength(2);
      });

      test('an update keeps the saved offset of a date it leaves out', async () => {
        const row = z.object({ id: z.string(), title: z.string() });
        const open = (date: z.ZodType) =>
          connectJsonFile(
            defineStore({
              hikes: { identity: 'id', schema: row.extend({ on: date }) },
            }),
            { dir }
          );
        const withText = await open(z.string());
        const withDates = await open(z.date().optional());
        const offset = '2026-07-04T11:00:00+02:00';

        await withText.hikes.upsert({ id: 'one', on: offset, title: 'Old' });
        const written = await withDates.hikes.upsert({
          id: 'one',
          title: 'New',
        });

        expect(written).toEqual({ id: 'one', on: new Date(on), title: 'New' });
        const saved = { id: 'one', on: offset, title: 'New' };
        await expect(withText.hikes.list({ on: offset })).resolves.toEqual([
          saved,
        ]);
        expect(await Bun.file(join(dir, 'hikes.json')).json()).toEqual([saved]);
      });

      test('a date identity and its text name the same row', async () => {
        const open = <TId extends z.ZodType>(id: TId) =>
          connectJsonFile(
            defineStore({
              hikes: {
                identity: 'on',
                schema: z.object({ on: id, title: z.string() }),
              },
            }),
            { dir }
          );
        const withDates = await open(z.date());
        const withText = await open(z.string());
        const offset = '2026-07-05T11:00:00+02:00';
        const moment = new Date(offset);

        await withDates.hikes.upsert({ on: new Date(on), title: 'Old' });
        await withText.hikes.upsert({ on, title: 'New' });
        await withText.hikes.upsert({ on: offset, title: 'Offset' });
        await withDates.hikes.upsert({ on: moment, title: 'Moved' });

        await expect(withDates.hikes.get(moment)).resolves.toEqual({
          on: moment,
          title: 'Moved',
        });
        await expect(withText.hikes.list()).resolves.toEqual([
          { on, title: 'New' },
          { on: offset, title: 'Moved' },
        ]);
        await expect(withDates.hikes.remove(moment)).resolves.toEqual({
          deleted: true,
        });
        await expect(withText.hikes.list()).resolves.toHaveLength(1);
      });

      test('an equivalent definition sees rows written before and after', async () => {
        const before = await connectJsonFile(hikeStore({ status: 'planned' }), {
          dir,
        });
        await before.hikes.upsert({ id: 'old' });

        const reloaded = await connectJsonFile(
          hikeStore({ status: 'planned' }),
          { dir }
        );
        await reloaded.hikes.upsert({ id: 'old', status: 'done' });
        await reloaded.hikes.upsert({ id: 'new' });
        await reloaded.hikes.remove('missing');

        await expect(before.hikes.list()).resolves.toEqual([
          { id: 'old', status: 'done' },
          { id: 'new', status: 'planned' },
        ]);
        await before.hikes.remove('new');
        await expect(reloaded.hikes.get('new')).resolves.toBeNull();
      });
    });
  });

  describe('identity generation', () => {
    test('generates id when not provided', async () => {
      const conn = await connectJsonFile(autoIdStore, {
        dir,
        generateIdentity: () => 'generated-id',
      });
      const result = await conn.items.upsert({ name: 'Auto' });
      expect(result.id).toBe('generated-id');
    });
  });

  describe('generated timestamps', () => {
    test('assigns createdAt on new entity', async () => {
      const conn = await connectJsonFile(timestampedStore, { dir });
      const result = await conn.notes.upsert({ body: 'Hello', id: 'n1' });
      expect(result.createdAt).toBeDefined();
      expect(typeof result.createdAt).toBe('string');
    });

    test('assigns updatedAt on update', async () => {
      const conn = await connectJsonFile(fullTimestampStore, { dir });
      const created = await conn.entries.upsert({ body: 'Hello', id: 'e1' });
      expect(created.updatedAt).toBeDefined();

      // Small delay so timestamps differ
      await Bun.sleep(5);

      const updated = await conn.entries.upsert({
        body: 'Revised',
        id: 'e1',
      });
      expect(updated.updatedAt).toBeDefined();
      expect(updated.updatedAt).not.toBe(created.updatedAt);
    });
  });

  describe('mock resource seeding', () => {
    test('seeds mock resources from authored fixtures', async () => {
      const store = jsonFile(fixtureStore, { dir });
      expect(store.mock).toBeDefined();
      const mock = await createMockConnection(store.mock);
      expect(mock).toBeDefined();
      expect(await mock.items.get('fixture-1')).toEqual(
        expect.objectContaining({
          id: 'fixture-1',
          name: 'Fixture row',
        })
      );
      expect(await mock.items.list()).toHaveLength(1);

      await store.dispose?.(mock);
    });

    test('uses mockSeed when provided for a table', async () => {
      const store = jsonFile(fixtureStore, {
        dir,
        mockSeed: {
          items: [{ id: 'seed-1', name: 'Seed override' }],
        },
      });
      expect(store.mock).toBeDefined();
      const mock = await createMockConnection(store.mock);
      expect(mock).toBeDefined();
      expect(await mock.items.get('seed-1')).toEqual(
        expect.objectContaining({
          id: 'seed-1',
          name: 'Seed override',
        })
      );
      expect(await mock.items.get('fixture-1')).toBeNull();
      expect(await mock.items.list()).toHaveLength(1);

      await store.dispose?.(mock);
    });

    test('removes its directory when seeding fails', async () => {
      const previous = process.env['TMPDIR'];
      process.env['TMPDIR'] = dir;
      try {
        // JSON cannot hold a bigint, so writing this row throws.
        const store = jsonFile(fixtureStore, {
          dir,
          mockSeed: { items: [{ id: 'seed-1', name: 1n as never }] },
        });

        await expect(createMockConnection(store.mock)).rejects.toThrow();
        expect(await readdir(dir)).toEqual([]);
      } finally {
        if (previous === undefined) {
          delete process.env['TMPDIR'];
        } else {
          process.env['TMPDIR'] = previous;
        }
      }
    });

    test('seeds versioned rows that carry a version', async () => {
      const db = jsonFile(versionedStore, {
        dir,
        id: 'seed.versioned',
        mockSeed: { docs: [{ id: 'seeded', title: 'Seed', version: 3 }] },
      });
      const connection = await createMockConnection(db.mock);

      expect(await connection.docs.get('seeded')).toEqual({
        id: 'seeded',
        title: 'Seed',
        version: 1,
      });
      await db.dispose?.(connection);
    });

    test('preserves adapter metadata on the resource definition', () => {
      const store = jsonFile(fixtureStore, {
        dir,
        meta: { domain: 'fixtures' },
      });

      expect(store.meta).toEqual({ domain: 'fixtures' });
    });

    test('propagates caller-provided description to the resource', () => {
      const store = jsonFile(fixtureStore, {
        description: 'Custom jsonfile store description',
        dir,
      });

      expect(store.description).toBe('Custom jsonfile store description');
    });

    test('uses a default description when caller omits one', () => {
      const store = jsonFile(fixtureStore, { dir });

      expect(store.description).toBe(
        'JSON-file-backed store bound from an @ontrails/store definition.'
      );
    });
  });
});

describe('signal registration', () => {
  let topoDir: string;

  beforeEach(async () => {
    topoDir = testTempDir('jsonfile-topo-');
  });

  const scopedSetup = (tmpDir: string) => {
    const definition = defineStore({
      items: { identity: 'id', schema: itemSchema },
    });
    const storeResource = jsonFile(definition, {
      dir: tmpDir,
      id: 'primary-store',
    });
    const onCreated = trail('items.on-created', {
      description: 'Consumer that reacts to items.created on the scoped store.',
      implementation: () => Result.ok({ seen: true }),
      input: z.object({}).passthrough(),
      on: [definition.tables.items.signals.created],
    });
    return { onCreated, storeResource };
  };

  test('injects the resource scope into registered store signal ids', () => {
    const storeResource = jsonFile(itemStore, {
      dir: topoDir,
      id: 'primary-store',
    });

    expect(itemStore.signals.map((candidate) => candidate.id)).toEqual([
      'items.created',
      'items.updated',
      'items.removed',
    ]);
    expect(storeResource.signals?.map((candidate) => candidate.id)).toEqual([
      'primary-store:items.created',
      'primary-store:items.updated',
      'primary-store:items.removed',
    ]);
  });

  test('topo construction does not throw for on: with scoped store signal', () => {
    const { onCreated, storeResource } = scopedSetup(topoDir);
    expect(() =>
      topo('jsonfile-scoped-store-app', {
        onCreated,
        storeResource,
      } as Record<string, unknown>)
    ).not.toThrow();
  });

  test('registers scoped signal id and late-binds trail on: reference', () => {
    const { onCreated, storeResource } = scopedSetup(topoDir);
    const graph = topo('jsonfile-scoped-store-app-2', {
      onCreated,
      storeResource,
    } as Record<string, unknown>);
    expect(graph.signals.has('primary-store:items.created')).toBe(true);
    expect(graph.get('items.on-created')?.on).toContain(
      'primary-store:items.created'
    );
  });

  test('late-binds signal ids when table names contain the scope separator', () => {
    const definition = defineStore({
      'audit:items': { identity: 'id', schema: itemSchema },
    });
    const storeResource = jsonFile(definition, {
      dir: topoDir,
      id: 'primary-store',
    });
    const onCreated = trail('audit.items.on-created', {
      implementation: () => Result.ok({ seen: true }),
      input: z.object({}).passthrough(),
      on: [definition.tables['audit:items'].signals.created],
    });

    const graph = topo('jsonfile-delimiter-safe-signals', {
      onCreated,
      storeResource,
    } as Record<string, unknown>);

    expect(graph.get('audit.items.on-created')?.on).toContain(
      'primary-store:audit:items.created'
    );
  });

  test('rejects unresolved pre-bind handles when the same store is bound twice', () => {
    const definition = defineStore({
      items: { identity: 'id', schema: itemSchema },
    });
    const billing = jsonFile(definition, {
      dir: join(topoDir, 'billing'),
      id: 'billing',
    });
    const identity = jsonFile(definition, {
      dir: join(topoDir, 'identity'),
      id: 'identity',
    });
    const onCreated = trail('items.on-created', {
      description:
        'Consumer that must choose a scoped store signal when bindings are ambiguous.',
      implementation: () => Result.ok({ seen: true }),
      input: z.object({}).passthrough(),
      on: [definition.tables.items.signals.created],
    });

    expect(() =>
      topo('jsonfile-ambiguous-store-app', {
        billing,
        identity,
        onCreated,
      } as Record<string, unknown>)
    ).toThrow(
      'Trail "items.on-created" references late-bound signal "items.created" but it resolves to multiple bound resource signals'
    );
  });
});
