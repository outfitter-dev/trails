import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ConflictError,
  createObserveLogger,
  createTrailContext,
  Result,
  run,
  topo,
  trail,
} from '@ontrails/core';
import type { TrailContext } from '@ontrails/core';
import { testTempDir } from '@ontrails/test-support';
import { beforeEach, describe, expect, onTestFinished, test } from 'bun:test';
import { z } from 'zod';

import { connectJsonFile, jsonFile } from '../jsonfile/index.js';
import { store } from '../store.js';

const noteSchema = z.object({ id: z.string(), title: z.string() });
const definition = store({ notes: { identity: 'id', schema: noteSchema } });
let dir: string;

const recorder = () => {
  const events: { id: string; payload: unknown }[] = [];
  const fire: NonNullable<TrailContext['fire']> = (signal, payload) => {
    events.push({ id: signal.id, payload });
    return Promise.resolve();
  };
  return { events, fire };
};

const provision = async () => {
  const db = jsonFile(definition, { dir, id: 'notes.db' });
  const raw = await connectJsonFile(definition, { dir });
  const signals = recorder();
  const ctx = createTrailContext({
    extensions: { [db.id]: raw },
    fire: signals.fire,
  });
  return { bound: db.from(ctx), ctx, db, raw, ...signals };
};

beforeEach(async () => {
  dir = testTempDir('jsonfile-signals-');
});

describe('JSON-file context-bound signals', () => {
  test('activates the consumer of a pre-bind created handle after a successful write', async () => {
    const db = jsonFile(definition, { dir, id: 'repro.db' });
    const seen: unknown[] = [];
    const producer = trail('notes.write', {
      implementation: async (input, ctx) =>
        Result.ok(await db.from(ctx).notes.upsert(input)),
      input: noteSchema,
      intent: 'write',
      resources: [db],
    });
    const consumer = trail('notes.observe', {
      implementation(input) {
        seen.push(input);
        return Result.ok({ seen: true });
      },
      input: noteSchema,
      on: [definition.tables.notes.signals.created],
    });
    const app = topo('jsonfile-signals-repro', { consumer, db, producer });
    expect(app.get('notes.observe')?.on).toContain('repro.db:notes.created');
    const input = { id: 'one', title: 'First' };
    const result = await run(app, 'notes.write', input);
    expect(result.isOk()).toBe(true);
    await Bun.sleep(500);
    expect(seen).toEqual([input]);
  });

  test('emits persisted created, changed updated, and removed snapshots with scoped IDs', async () => {
    const { bound, events } = await provision();
    const original = { id: 'one', title: 'First' };
    const updated = { ...original, title: 'Second' };
    expect(await bound.notes.upsert(original)).toEqual(original);
    expect(await Bun.file(join(dir, 'notes.json')).json()).toEqual([original]);
    await bound.notes.upsert(original);
    await bound.notes.upsert(updated);
    expect(await bound.notes.remove('one')).toEqual({ deleted: true });
    expect(await bound.notes.remove('missing')).toEqual({ deleted: false });
    expect(events).toEqual([
      { id: 'notes.db:notes.created', payload: original },
      { id: 'notes.db:notes.updated', payload: updated },
      { id: 'notes.db:notes.removed', payload: updated },
    ]);
  });

  test('keeps raw connections, unbound contexts, and reads silent', async () => {
    const { bound, db, raw, events } = await provision();
    const ctx = createTrailContext({ extensions: { [db.id]: raw } });
    expect(db.from(ctx)).toBe(raw);
    await raw.notes.upsert({ id: 'raw', title: 'Raw' });
    await db.from(ctx).notes.upsert({ id: 'unbound', title: 'Unbound' });
    await bound.notes.get('raw');
    await bound.notes.list();
    await raw.notes.remove('raw');
    expect(events).toEqual([]);
  });

  test('recognizes an existing empty-string identity as an update', async () => {
    const { bound, events } = await provision();
    const first = { id: '', title: 'First' };
    const updated = { id: '', title: 'Second' };
    await bound.notes.upsert(first);
    await bound.notes.upsert(updated);
    expect(events).toEqual([
      { id: 'notes.db:notes.created', payload: first },
      { id: 'notes.db:notes.updated', payload: updated },
    ]);
  });

  test.each(['', 'normal', '0', ' ', '__proto__'])(
    'preserves lookup-driven sparse replacement and version behavior for %j',
    async (id) => {
      for (const versioned of [false, true]) {
        const path = join(dir, String(versioned));
        await mkdir(path);
        const schema = noteSchema.extend({ detail: z.string().optional() });
        const stored = store({
          notes: { identity: 'id', schema, versioned },
        });
        const db = jsonFile(stored, { dir: path, id: 'preservation' });
        const raw = await connectJsonFile(stored, { dir: path });
        const { events, fire } = recorder();
        const bound = db.from(
          createTrailContext({ extensions: { [db.id]: raw }, fire })
        );
        const first = await bound.notes.upsert({
          detail: 'Original',
          id,
          title: 'First',
        });
        const updated = {
          ...(id ? { detail: 'Original' } : {}),
          id,
          title: 'Second',
          ...(versioned ? { version: id ? 2 : 1 } : {}),
        };
        expect(await bound.notes.upsert({ id, title: 'Second' })).toEqual(
          updated
        );
        expect(await raw.notes.get(id)).toEqual(updated);
        expect(await Bun.file(join(path, 'notes.json')).json()).toEqual([
          updated,
        ]);
        expect(events).toEqual([
          { id: 'preservation:notes.created', payload: first },
          { id: 'preservation:notes.updated', payload: updated },
        ]);
        const repeated = await bound.notes.upsert({ id, title: 'Second' });
        expect(repeated).toEqual({
          ...updated,
          ...(versioned ? { version: id ? 3 : 1 } : {}),
        });
        expect(events).toHaveLength(versioned && id ? 3 : 2);
      }
    }
  );

  test.each(['', 'normal', '0', ' ', '__proto__'])(
    'preserves explicit version selection and conflict silence for %j',
    async (id) => {
      const stored = store({
        notes: { identity: 'id', schema: noteSchema, versioned: true },
      });
      const db = jsonFile(stored, { dir, id: 'conflicts' });
      const raw = await connectJsonFile(stored, { dir });
      const { events, fire } = recorder();
      const bound = db.from(
        createTrailContext({ extensions: { [db.id]: raw }, fire })
      );
      const first = await bound.notes.upsert({ id, title: 'First' });
      const matching = await bound.notes.upsert(first);
      expect(matching).toEqual({ ...first, version: id ? 2 : 1 });
      events.length = 0;
      const stale = { id, title: 'Stale input', version: 0 };
      if (id) {
        await expect(bound.notes.upsert(stale)).rejects.toBeInstanceOf(
          ConflictError
        );
        expect(events).toEqual([]);
        expect(await raw.notes.get(id)).toEqual(matching);
      } else {
        const replaced = { ...stale, version: 1 };
        expect(await bound.notes.upsert(stale)).toEqual(replaced);
        expect(await raw.notes.get(id)).toEqual(replaced);
        expect(events).toEqual([
          { id: 'conflicts:notes.updated', payload: replaced },
        ]);
      }
      expect(await Bun.file(join(dir, 'notes.json')).json()).toEqual(
        await raw.notes.list()
      );
    }
  );

  test('does not emit or change the index when an upsert or remove fails to persist', async () => {
    const { bound, events } = await provision();
    const original = { id: 'one', title: 'First' };
    await bound.notes.upsert(original);
    events.length = 0;
    const path = join(dir, 'notes.json');
    await rm(path);
    await mkdir(path);
    await expect(
      bound.notes.upsert({ ...original, title: 'Failed' })
    ).rejects.toThrow();
    await expect(
      bound.notes.upsert({ id: 'failed', title: 'Failed' })
    ).rejects.toThrow();
    await expect(bound.notes.remove('one')).rejects.toThrow();
    expect(await bound.notes.list()).toEqual([original]);
    expect(events).toEqual([]);
    await rm(path, { recursive: true });
    await bound.notes.remove('one');
    expect(events).toEqual([
      { id: 'notes.db:notes.removed', payload: original },
    ]);
  });

  test('uses generated identities and versioned rows and emits nothing on conflict', async () => {
    const versioned = store({
      notes: {
        generated: ['id'],
        identity: 'id',
        schema: noteSchema,
        versioned: true,
      },
    });
    const db = jsonFile(versioned, {
      dir,
      generateIdentity: () => 'generated',
      id: 'versions',
    });
    const raw = await db.mock?.();
    if (raw === undefined) {
      throw new Error('Expected jsonfile store mock factory to be defined');
    }
    onTestFinished(() => db.dispose?.(raw));
    const { events, fire } = recorder();
    const bound = db.from(
      createTrailContext({ extensions: { [db.id]: raw }, fire })
    );
    const created = await bound.notes.upsert({ title: 'First' });
    const updated = await bound.notes.upsert(created);
    await expect(bound.notes.upsert(created)).rejects.toBeInstanceOf(
      ConflictError
    );
    expect(created).toEqual({ id: 'generated', title: 'First', version: 1 });
    expect(updated).toEqual({ ...created, version: 2 });
    expect(events).toEqual([
      { id: 'versions:notes.created', payload: created },
      { id: 'versions:notes.updated', payload: updated },
    ]);
  });

  test('classifies concurrent same-ID writes inside the table lock without leaking contexts', async () => {
    const { db, raw } = await provision();
    const first = recorder();
    const second = recorder();
    const a = db.from(
      createTrailContext({ extensions: { [db.id]: raw }, fire: first.fire })
    );
    const b = db.from(
      createTrailContext({ extensions: { [db.id]: raw }, fire: second.fire })
    );
    const initial = { id: 'one', title: 'First' };
    const updated = { id: 'one', title: 'Second' };
    await Promise.all([a.notes.upsert(initial), b.notes.upsert(updated)]);
    expect(first.events).toEqual([
      { id: 'notes.db:notes.created', payload: initial },
    ]);
    expect(second.events).toEqual([
      { id: 'notes.db:notes.updated', payload: updated },
    ]);
    await Promise.all([a.notes.remove('one'), b.notes.remove('one')]);
    expect(first.events.at(-1)).toEqual({
      id: 'notes.db:notes.removed',
      payload: updated,
    });
    expect(second.events).toHaveLength(1);
  });

  test.each([false, true])(
    'classifies generated-ID collisions by the persisted identity (versioned: %s)',
    async (versioned) => {
      const generated = store({
        notes: {
          generated: ['id'],
          identity: 'id',
          schema: noteSchema.extend({ detail: z.string().optional() }),
          versioned,
        },
      });
      let calls = 0;
      const generateIdentity = () => {
        calls += 1;
        return 'repeated';
      };
      const db = jsonFile(generated, {
        dir,
        generateIdentity,
        id: 'collision',
      });
      const raw = await connectJsonFile(generated, { dir, generateIdentity });
      const { events, fire } = recorder();
      const bound = db.from(
        createTrailContext({ extensions: { [db.id]: raw }, fire })
      );
      const version = versioned ? { version: 1 } : {};
      const first = await bound.notes.upsert({ detail: 'Old', title: 'First' });
      const second = await bound.notes.upsert({ title: 'Second' });
      expect(first).toEqual({
        detail: 'Old',
        id: 'repeated',
        title: 'First',
        ...version,
      });
      expect(second).toEqual({ id: 'repeated', title: 'Second', ...version });
      expect(calls).toBe(2);
      expect(await raw.notes.list()).toEqual([second]);
      expect(await Bun.file(join(dir, 'notes.json')).json()).toEqual([second]);
      await bound.notes.upsert({ title: 'Second' });
      expect(calls).toBe(3);
      const explicit = await bound.notes.upsert({
        id: 'repeated',
        title: 'Explicit',
      });
      expect(explicit).toEqual({
        id: 'repeated',
        title: 'Explicit',
        ...(versioned ? { version: 2 } : {}),
      });
      const missing = await bound.notes.upsert({ id: 'new', title: 'New' });
      expect(missing).toEqual({ id: 'new', title: 'New', ...version });
      expect(calls).toBe(3);
      expect(events).toEqual([
        { id: 'collision:notes.created', payload: first },
        { id: 'collision:notes.updated', payload: second },
        { id: 'collision:notes.updated', payload: explicit },
        { id: 'collision:notes.created', payload: missing },
      ]);
    }
  );

  test('keeps failed generated-ID collisions and version conflicts silent', async () => {
    const generated = store({
      notes: {
        generated: ['id'],
        identity: 'id',
        schema: noteSchema,
        versioned: true,
      },
    });
    let calls = 0;
    const generateIdentity = () => {
      calls += 1;
      return 'repeated';
    };
    const db = jsonFile(generated, { dir, generateIdentity, id: 'collision' });
    const raw = await connectJsonFile(generated, { dir, generateIdentity });
    const { events, fire } = recorder();
    const bound = db.from(
      createTrailContext({ extensions: { [db.id]: raw }, fire })
    );
    const first = await bound.notes.upsert({ title: 'First' });
    events.length = 0;
    await expect(
      bound.notes.upsert({ ...first, version: 0 })
    ).rejects.toBeInstanceOf(ConflictError);
    expect(calls).toBe(1);
    const path = join(dir, 'notes.json');
    await rm(path);
    await mkdir(path);
    await expect(bound.notes.upsert({ title: 'Failed' })).rejects.toThrow();
    expect(calls).toBe(2);
    expect(await raw.notes.list()).toEqual([first]);
    expect(events).toEqual([]);
    await rm(path, { recursive: true });
    const retried = await bound.notes.upsert({ title: 'Retried' });
    expect(retried).toEqual({ id: 'repeated', title: 'Retried', version: 1 });
    expect(calls).toBe(3);
    expect(await Bun.file(path).json()).toEqual([retried]);
    expect(events).toEqual([
      { id: 'collision:notes.updated', payload: retried },
    ]);
  });

  test('fires updated when only the saved offset of a date changes', async () => {
    const define = (on: z.ZodType) =>
      store({
        notes: { identity: 'id', schema: z.object({ id: z.string(), on }) },
      });
    const dated = define(z.date());
    const texts = await connectJsonFile(define(z.string()), { dir });
    await texts.notes.upsert({ id: 'one', on: '2026-07-04T11:00:00+02:00' });

    const db = jsonFile(dated, { dir, id: 'dated' });
    const raw = await connectJsonFile(dated, { dir });
    const { events, fire } = recorder();
    const bound = db.from(
      createTrailContext({ extensions: { [db.id]: raw }, fire })
    );
    const row = { id: 'one', on: new Date('2026-07-04T09:00:00.000Z') };
    await bound.notes.upsert(row);
    await bound.notes.upsert(row);

    expect(events).toEqual([{ id: 'dated:notes.updated', payload: row }]);
  });

  test('snapshots a removal after an already queued update', async () => {
    const { bound, events } = await provision();
    await bound.notes.upsert({ id: 'one', title: 'First' });
    events.length = 0;
    const updated = { id: 'one', title: 'Second' };
    await Promise.all([bound.notes.upsert(updated), bound.notes.remove('one')]);
    expect(events).toEqual([
      { id: 'notes.db:notes.updated', payload: updated },
      { id: 'notes.db:notes.removed', payload: updated },
    ]);
  });

  test('binds separate resource scopes sharing one file without mutating cached accessors', async () => {
    const { db, raw, bound, events } = await provision();
    const other = jsonFile(definition, { dir, id: 'other.db' });
    const shared = await connectJsonFile(definition, { dir });
    expect(shared.notes).toBe(raw.notes);
    const respelled = await connectJsonFile(definition, { dir: `${dir}/` });
    expect(respelled.notes).toBe(raw.notes);
    const next = recorder();
    const ctx = createTrailContext({
      extensions: { [other.id]: shared },
      fire: next.fire,
    });
    await Promise.all([
      bound.notes.upsert({ id: 'one', title: db.id }),
      other.from(ctx).notes.upsert({ id: 'two', title: other.id }),
    ]);
    expect(events.map((event) => event.id)).toEqual(['notes.db:notes.created']);
    expect(next.events.map((event) => event.id)).toEqual([
      'other.db:notes.created',
    ]);
    await raw.notes.upsert({ id: 'three', title: 'Raw' });
    expect(events).toHaveLength(1);
    expect(next.events).toHaveLength(1);
  });

  test('rebinds a previously bound connection to the current context', async () => {
    const { db, bound, events } = await provision();
    const next = recorder();
    const ctx = createTrailContext({
      extensions: { [db.id]: bound },
      fire: next.fire,
    });
    await db.from(ctx).notes.upsert({ id: 'one', title: 'Next context' });
    expect(events).toEqual([]);
    expect(next.events).toHaveLength(1);
    const unbound = db.from(
      createTrailContext({ extensions: { [db.id]: bound } })
    );
    await unbound.notes.upsert({ id: 'two', title: 'No fire' });
    expect(events).toEqual([]);
    expect(next.events).toHaveLength(1);
  });

  test('awaits emission after persistence but releases the write lock before consumers run', async () => {
    const { db, raw } = await provision();
    const entered = Promise.withResolvers<undefined>();
    const release = Promise.withResolvers<undefined>();
    const fire: NonNullable<TrailContext['fire']> = async () => {
      expect(await Bun.file(join(dir, 'notes.json')).json()).toEqual([
        { id: 'one', title: 'First' },
      ]);
      await raw.notes.upsert({ id: 'nested', title: 'Consumer write' });
      entered.resolve();
      await release.promise;
    };
    const bound = db.from(
      createTrailContext({ extensions: { [db.id]: raw }, fire })
    );
    let settled = false;
    const pending = bound.notes
      .upsert({ id: 'one', title: 'First' })
      .then((value) => {
        settled = true;
        return value;
      });
    await entered.promise;
    expect(settled).toBe(false);
    release.resolve();
    expect(await pending).toEqual({ id: 'one', title: 'First' });
    expect(await raw.notes.get('nested')).toEqual({
      id: 'nested',
      title: 'Consumer write',
    });
  });

  test('logs a thrown emission error without masking the successful write', async () => {
    const { db, raw } = await provision();
    const error = new Error('Consumer failure');
    const warnings: unknown[] = [];
    const logger = createObserveLogger(
      {
        name: 'test',
        write: (record) => {
          warnings.push(record);
        },
      },
      'test',
      {}
    );
    const fire: NonNullable<TrailContext['fire']> = () => Promise.reject(error);
    const bound = db.from(
      createTrailContext({ extensions: { [db.id]: raw }, fire, logger })
    );
    const input = { id: 'one', title: 'Persisted' };
    expect(await bound.notes.upsert(input)).toEqual(input);
    expect(await raw.notes.get('one')).toEqual(input);
    expect(warnings).toEqual([
      expect.objectContaining({
        level: 'warn',
        message:
          'Signal "notes.db:notes.created" emission threw after a successful write',
        metadata: expect.objectContaining({ error }),
      }),
    ]);
  });

  test('preserves successful mutations when emission and its diagnostic sink both throw', async () => {
    const { db, raw } = await provision();
    const warnings: unknown[] = [];
    const logger = createObserveLogger(
      {
        name: 'throwing-test',
        write: (record) => {
          warnings.push(record);
          throw new Error('Diagnostic failure');
        },
      },
      'test',
      {}
    );
    const emissionError = new Error('Emission failure');
    const fire: NonNullable<TrailContext['fire']> = () =>
      Promise.reject(emissionError);
    const bound = db.from(
      createTrailContext({ extensions: { [db.id]: raw }, fire, logger })
    );
    const created = { id: 'one', title: 'Created' };
    const updated = { id: 'one', title: 'Updated' };
    expect(await bound.notes.upsert(created)).toEqual(created);
    expect(await raw.notes.get('one')).toEqual(created);
    expect(await Bun.file(join(dir, 'notes.json')).json()).toEqual([created]);
    expect(await bound.notes.upsert(updated)).toEqual(updated);
    expect(await raw.notes.get('one')).toEqual(updated);
    expect(await Bun.file(join(dir, 'notes.json')).json()).toEqual([updated]);
    expect(await bound.notes.remove('one')).toEqual({ deleted: true });
    expect(await raw.notes.get('one')).toBeNull();
    expect(await Bun.file(join(dir, 'notes.json')).json()).toEqual([]);
    expect(warnings).toHaveLength(3);
  });
});
