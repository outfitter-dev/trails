import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  AlreadyExistsError,
  ConflictError,
  createTrailContext,
  Result,
  topo,
  trail,
  ValidationError,
} from '@ontrails/core';
import { store as defineStore } from '@ontrails/store';
import {
  createSavedValueContractCases,
  createStoreAccessorContractCases,
  savedValueStore,
} from '@ontrails/store/testing';
import { testAll } from '@ontrails/testing';
import { Miniflare } from 'miniflare';
import { z } from 'zod';

import { getEnvBinding } from '../../env.js';
import { cloudflareD1, connectD1 } from '../index.js';
import type {
  CloudflareD1Database,
  CloudflareD1PreparedStatement,
} from '../index.js';

const userSchema = z.object({
  email: z.string().email(),
  id: z.string(),
});

const userStore = defineStore({
  users: {
    generated: ['id'] as const,
    identity: 'id',
    schema: userSchema,
  },
});

const datedStore = defineStore({
  entries: {
    identity: 'id',
    schema: z.object({
      id: z.string(),
      observedAt: z.coerce.date(),
    }),
  },
});

const versionedDocumentSchema = z.object({
  body: z.string(),
  id: z.string(),
});

const versionedDocumentStore = defineStore({
  documents: {
    identity: 'id',
    schema: versionedDocumentSchema,
    versioned: true,
  },
});

const defaultedDocumentStore = defineStore({
  documents: {
    generated: ['id'] as const,
    identity: 'id',
    schema: z.object({
      id: z.string(),
      pinned: z.boolean().default(false),
      title: z.string(),
    }),
    versioned: true,
  },
});

const createD1Fixture = async (): Promise<{
  readonly database: CloudflareD1Database;
  readonly dispose: () => Promise<void>;
}> => {
  const mf = new Miniflare({
    workers: [
      {
        config: {
          compatibilityDate: '2026-12-04',
          env: {
            DB: { id: 'DB', type: 'd1' },
          },
          manifest: {
            mainModule: 'worker.mjs',
            modules: {
              'worker.mjs': {
                contents:
                  'export default { fetch() { return new Response("ok"); } }',
                type: 'esm',
              },
            },
          },
          name: 'd1-fixture',
        },
      },
    ],
  });
  await mf.ready;
  return {
    database: (await mf.getD1Database('DB')) as CloudflareD1Database,
    dispose: () => mf.dispose(),
  };
};

let sharedD1Fixture: Awaited<ReturnType<typeof createD1Fixture>> | undefined;
let d1FixtureSerial = 0;

beforeAll(async () => {
  sharedD1Fixture = await createD1Fixture();
}, 120_000);

afterAll(async () => {
  await sharedD1Fixture?.dispose();
});

const nextD1Fixture = async () => {
  if (sharedD1Fixture === undefined) {
    throw new Error('D1 fixture was used before test setup completed.');
  }
  d1FixtureSerial += 1;
  return {
    database: sharedD1Fixture.database,
    dispose: async () => {},
    tablePrefix: `test_${d1FixtureSerial}`,
  };
};

const withD1Fixture = async <TResult>(
  run: (fixture: Awaited<ReturnType<typeof nextD1Fixture>>) => Promise<TResult>
): Promise<TResult> => {
  const fixture = await nextD1Fixture();

  try {
    return await run(fixture);
  } finally {
    await fixture.dispose();
  }
};

const interceptD1 = (
  database: CloudflareD1Database,
  hooks: {
    readonly beforeFirst?: (
      sql: string,
      values: readonly unknown[]
    ) => Promise<void>;
    readonly beforeRun?: (
      sql: string,
      values: readonly unknown[]
    ) => Promise<void>;
  }
): CloudflareD1Database => ({
  exec: (query) => database.exec(query),
  prepare(sql) {
    let values: readonly unknown[] = [];
    const statement: CloudflareD1PreparedStatement = {
      all: async <TRow>() =>
        await database
          .prepare(sql)
          .bind(...values)
          .all<TRow>(),
      bind: (...nextValues) => {
        values = nextValues;
        return statement;
      },
      first: async <TRow>() => {
        await hooks.beforeFirst?.(sql, values);
        return await database
          .prepare(sql)
          .bind(...values)
          .first<TRow>();
      },
      run: async () => {
        await hooks.beforeRun?.(sql, values);
        return await database
          .prepare(sql)
          .bind(...values)
          .run();
      },
    };
    return statement;
  },
});

const contractCases = createStoreAccessorContractCases({
  createInput: () => ({ email: 'contract@example.com' }),
  async createSubject() {
    const { database, dispose, tablePrefix } = await nextD1Fixture();
    const connection = connectD1(userStore, database, {
      autoCreate: true,
      generateIdentity: () => 'user-contract-id',
      tablePrefix,
    });

    return {
      accessor: connection.users,
      dispose,
    };
  },
  expectCreated(entity, input) {
    expect(entity).toEqual(
      expect.objectContaining({
        email: input.email,
        id: expect.any(String),
      })
    );
  },
  expectUpdated(entity, previous, input) {
    expect(entity).toEqual({
      email: input.email,
      id: previous.id,
    });
  },
  missingId: 'missing-user-id',
  table: userStore.tables.users,
  updateInput(existing) {
    return {
      email: 'contract+updated@example.com',
      id: existing.id,
    };
  },
});

for (const contractCase of contractCases) {
  test(`D1 store contract: ${contractCase.name}`, async () => {
    await contractCase.run();
  });
}

const versionedContractCases = createStoreAccessorContractCases({
  createInput: () => ({ pinned: true, title: 'first' }),
  async createSubject() {
    const { database, dispose, tablePrefix } = await nextD1Fixture();
    const connection = connectD1(defaultedDocumentStore, database, {
      autoCreate: true,
      tablePrefix,
    });

    return { accessor: connection.documents, dispose };
  },
  expectCreated(entity, input) {
    expect(entity).toEqual({ ...input, id: expect.any(String), version: 1 });
  },
  expectUpdated(entity, previous, input) {
    expect(entity).toEqual({
      ...previous,
      ...input,
      version: previous.version + 1,
    });
  },
  missingId: 'missing-document-id',
  partialInput: (existing) => ({ id: existing.id, title: 'second' }),
  table: defaultedDocumentStore.tables.documents,
  updateInput: (existing) => ({ ...existing, title: 'second' }),
});

for (const contractCase of versionedContractCases) {
  test(`D1 versioned store contract: ${contractCase.name}`, async () => {
    await contractCase.run();
  });
}

const savedValueContractCases = [
  ...createSavedValueContractCases(async () => {
    const { database, tablePrefix } = await nextD1Fixture();
    return connectD1(savedValueStore, database, {
      autoCreate: true,
      tablePrefix,
    }).tags;
  }).map((contractCase) => ({ ...contractCase, target: 'D1' })),
  ...createSavedValueContractCases(async () => {
    const mock = await cloudflareD1(savedValueStore, {
      binding: 'DB',
      id: 'saved.store',
    }).mock?.();
    if (mock === undefined) {
      throw new Error('The D1 store has no mock.');
    }
    return mock.tags;
  }).map((contractCase) => ({ ...contractCase, target: 'D1 mock' })),
];

for (const { name, run, target } of savedValueContractCases) {
  test(`${target} saved values: ${name}`, async () => {
    await run();
  });
}

describe('saved values', () => {
  const seenAt = new Date('2026-01-02T03:04:05.000Z');
  const tagged = z.string().transform((label) => `#${label}`);

  test('an update leaves the stored text of the other fields unchanged', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const definition = defineStore({
        tags: {
          identity: 'id',
          schema: z.object({
            id: tagged,
            label: tagged,
            note: z.string().optional(),
            seenAt: z.date(),
            slug: z
              .string()
              .optional()
              .transform((slug) => slug ?? 'none'),
          }),
        },
      });
      const { tags } = connectD1(definition, database, {
        autoCreate: true,
        tablePrefix,
      });
      const stored = async () => {
        const { results } = await database
          .prepare(`SELECT id, entity FROM "${tablePrefix}.tags"`)
          .all<{ entity: string; id: string }>();
        return results.map(({ entity, id }) => ({
          entity: JSON.parse(entity),
          id,
        }));
      };
      const row = { id: '#a', label: '#hiking', seenAt, slug: 'trail' };

      expect(
        await tags.insert({ id: 'a', label: 'hiking', seenAt, slug: 'trail' })
      ).toEqual(row);
      await tags.update('#a', { note: 'steep' });
      expect(await stored()).toEqual([
        {
          entity: { ...row, note: 'steep', seenAt: seenAt.toJSON() },
          id: '"#a"',
        },
      ]);
      expect(await tags.get('#a')).toEqual({ ...row, note: 'steep' });

      await tags.upsert({ id: '#a', label: 'climbing', seenAt, slug: 'wall' });
      expect(await tags.list()).toEqual([
        { ...row, label: '#climbing', note: 'steep', slug: 'wall' },
      ]);
    });
  });

  test('an old row gets the defaults of new fields and keeps its text', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const before = connectD1(
        defineStore({
          tags: {
            identity: 'id',
            schema: z.object({ id: z.string(), seenAt: z.date() }),
          },
        }),
        database,
        { autoCreate: true, tablePrefix }
      );
      await before.tags.insert({ id: 'a', seenAt });
      const after = connectD1(
        defineStore({
          tags: {
            identity: 'id',
            schema: z.object({
              id: z.string(),
              label: tagged.prefault('new'),
              seenAt: z.date(),
              state: z.string().default('open'),
            }),
          },
        }),
        database,
        { tablePrefix }
      );
      const row = { id: 'a', label: '#new', seenAt, state: 'open' };
      expect(await after.tags.get('a')).toEqual(row);
      expect(await after.tags.update('a', { state: 'closed' })).toEqual({
        ...row,
        state: 'closed',
      });
      expect(await after.tags.get('a')).toEqual({ ...row, state: 'closed' });
    });
  });

  test('fixtures and mock seeds are transformed once', async () => {
    const definition = defineStore({
      tags: {
        fixtures: [{ id: 'a', label: 'hiking' }],
        identity: 'id',
        schema: z.object({ id: z.string(), label: tagged }),
      },
    });
    const options = { binding: 'DB', id: 'seeded.store' };
    const fixtures = await cloudflareD1(definition, options).mock?.();
    expect(await fixtures?.tags.list()).toEqual([
      { id: 'a', label: '#hiking' },
    ]);
    const seeded = await cloudflareD1(definition, {
      ...options,
      mockSeed: { tags: [{ id: 'b', label: 'climbing' }] },
    }).mock?.();
    expect(await seeded?.tags.list()).toEqual([
      { id: 'b', label: '#climbing' },
    ]);
  });
});

describe('connectD1', () => {
  test('enforces optimistic concurrency on versioned tables', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const connection = connectD1(versionedDocumentStore, database, {
        autoCreate: true,
        tablePrefix,
      });

      const created = await connection.documents.upsert({
        body: 'first',
        id: 'doc_1',
      });
      expect(created).toEqual({ body: 'first', id: 'doc_1', version: 1 });

      const updated = await connection.documents.upsert({
        ...created,
        body: 'second',
      });
      expect(updated).toEqual({ body: 'second', id: 'doc_1', version: 2 });

      await expect(
        connection.documents.upsert({ ...created, body: 'stale' })
      ).rejects.toThrow(ConflictError);

      expect(await connection.documents.remove(created.id)).toEqual({
        deleted: true,
      });
      await expect(
        connection.documents.upsert({ ...updated, body: 'resurrected' })
      ).rejects.toThrow(ConflictError);
    });
  });

  test('reports a removal only when D1 deletes a row', async () => {
    let deleteWasRun = false;
    const database: CloudflareD1Database = {
      async exec() {},
      prepare(sql) {
        const statement: CloudflareD1PreparedStatement = {
          all: async <TRow>() => ({ results: [] as TRow[] }),
          bind: () => statement,
          first: async () => {
            deleteWasRun = sql.startsWith('DELETE');
            return null;
          },
          run: async () => ({ meta: { changes: 0 } }),
        };
        return statement;
      },
    };
    const connection = connectD1(userStore, database, { autoCreate: true });

    expect(await connection.users.remove('missing')).toEqual({
      deleted: false,
    });
    expect(deleteWasRun).toBe(true);
  });

  test('throws when an expected-version D1 update reports no changed rows', async () => {
    let selectCount = 0;
    let sawExpectedVersionUpdate = false;
    const database: CloudflareD1Database = {
      async exec() {},
      prepare(sql) {
        const statement: CloudflareD1PreparedStatement = {
          all: async <TRow>() => ({ results: [] as TRow[] }),
          bind: () => statement,
          first: async <TRow>() => {
            if (!sql.startsWith('SELECT')) {
              return null;
            }
            selectCount += 1;
            const row =
              selectCount === 1
                ? { body: 'current', id: 'doc_1', version: 1 }
                : { body: 'other writer', id: 'doc_1', version: 2 };
            return { entity: JSON.stringify(row) } as TRow;
          },
          run: async () => {
            if (sql.startsWith('UPDATE')) {
              sawExpectedVersionUpdate = sql.includes(
                'WHERE id = ? AND entity = ? AND version = ?'
              );
              return { meta: { changes: 0 } };
            }
            return { meta: { changes: 1 } };
          },
        };
        return statement;
      },
    };
    const connection = connectD1(versionedDocumentStore, database, {
      autoCreate: true,
    });

    await expect(
      connection.documents.upsert({
        body: 'mine',
        id: 'doc_1',
        version: 1,
      })
    ).rejects.toThrow(ConflictError);
    expect(sawExpectedVersionUpdate).toBe(true);
    expect(selectCount).toBe(2);
  });

  test('reads back date fields as dates', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const connection = connectD1(
        defineStore({
          events: {
            identity: 'id',
            schema: z.object({
              at: z.date(),
              id: z.string(),
              log: z.array(z.object({ seenAt: z.date() })),
            }),
          },
        }),
        database,
        { autoCreate: true, tablePrefix }
      );
      const at = new Date('2026-01-02T03:04:05.000Z');
      const event = { at, id: 'event_1', log: [{ seenAt: at }] };
      await connection.events.upsert(event);

      expect(await connection.events.get('event_1')).toEqual(event);
      expect(await connection.events.list({ at: new Date(at) })).toEqual([
        event,
      ]);
      expect(await connection.events.remove('event_1')).toEqual({
        deleted: true,
      });
    });
  });

  test('returns dates for generated timestamps declared as dates', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const connection = connectD1(
        defineStore({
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
        }),
        database,
        {
          autoCreate: true,
          seed: { entries: [{ body: 'seed', id: 'seeded' }] },
          tablePrefix,
        }
      );
      const created = await connection.entries.upsert({ body: 'a', id: 'e1' });
      expect(created.createdAt).toBeInstanceOf(Date);
      expect(await connection.entries.get('e1')).toEqual(created);

      const updated = await connection.entries.upsert({ body: 'b', id: 'e1' });
      expect(updated.createdAt).toEqual(created.createdAt);
      expect(updated.updatedAt).toBeInstanceOf(Date);

      const seeded = await connection.entries.get('seeded');
      expect(seeded?.createdAt).toBeInstanceOf(Date);
    });
  });

  describe('writes to rows stored under an earlier schema', () => {
    const revisions = {
      'a new defaulted field': z.object({
        archived: z.boolean().default(false),
        body: z.string(),
        id: z.string(),
      }),
      'a removed field': z.object({ id: z.string() }),
      // Built by `extend`, which keeps this order whatever sorts literal keys.
      'reordered fields': z
        .object({ id: z.string() })
        .extend({ body: z.string() }),
    };

    for (const versioned of [false, true]) {
      test.each(Object.entries(revisions))(
        `updates after %s (versioned: ${versioned})`,
        async (_name, schema) => {
          await withD1Fixture(async ({ database, tablePrefix }) => {
            const options = { autoCreate: true, tablePrefix };
            const before = connectD1(
              defineStore({
                documents: {
                  identity: 'id',
                  schema: versionedDocumentSchema,
                  versioned,
                },
              }),
              database,
              options
            );
            await before.documents.upsert({ body: 'first', id: 'doc_1' });

            const after = connectD1(
              defineStore({
                documents: { identity: 'id', schema, versioned },
              }),
              database,
              options
            );
            const stored = await after.documents.get('doc_1');
            const expectedVersion = versioned ? { version: 1 } : {};
            expect(stored).toMatchObject({ id: 'doc_1', ...expectedVersion });

            const updated = await after.documents.upsert({
              id: 'doc_1',
              ...expectedVersion,
            });
            expect(updated).toMatchObject({
              id: 'doc_1',
              ...(versioned ? { version: 2 } : {}),
            });
            expect(await after.documents.get('doc_1')).toEqual(updated);
          });
        }
      );
    }
  });

  test('applies runtime seed rows during lazy initialization', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const connection = connectD1(userStore, database, {
        autoCreate: true,
        seed: { users: [{ email: 'seed@example.com', id: 'seeded' }] },
        tablePrefix,
      });

      expect(await connection.users.get('seeded')).toEqual({
        email: 'seed@example.com',
        id: 'seeded',
      });
    });
  });

  test('treats versioned runtime seed rows as initial state', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const connection = connectD1(versionedDocumentStore, database, {
        autoCreate: true,
        seed: {
          documents: [{ body: 'seed body', id: 'seeded', version: 3 }],
        },
        tablePrefix,
      });

      expect(await connection.documents.get('seeded')).toEqual({
        body: 'seed body',
        id: 'seeded',
        version: 3,
      });
    });
  });

  test('runtime seed rematerialization preserves user edits', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const options = {
        autoCreate: true,
        seed: { users: [{ email: 'seed@example.com', id: 'seeded' }] },
        tablePrefix,
      } as const;
      const first = connectD1(userStore, database, options);
      expect(await first.users.get('seeded')).toEqual({
        email: 'seed@example.com',
        id: 'seeded',
      });
      await first.users.upsert({
        email: 'user-edit@example.com',
        id: 'seeded',
      });

      const rematerialized = connectD1(userStore, database, options);

      expect(await rematerialized.users.get('seeded')).toEqual({
        email: 'user-edit@example.com',
        id: 'seeded',
      });
    });
  });

  test('runtime seed rows require stable identities', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const connection = connectD1(userStore, database, {
        autoCreate: true,
        seed: { users: [{ email: 'seed@example.com' }] },
        tablePrefix,
      });

      await expect(connection.users.list()).rejects.toThrow(ValidationError);
    });
  });
});

describe('cloudflareD1 resource', () => {
  test('declares binding metadata, store shape, signals, and mock factory', () => {
    const db = cloudflareD1(userStore, {
      binding: 'DB',
      id: 'users.store',
    });

    expect(db.access).toBe('readwrite');
    expect(db.id).toBe('users.store');
    expect(db.meta?.['cloudflare.binding']).toBe('DB');
    expect(db.meta?.['cloudflare.service']).toBe('d1');
    expect(db.signals.map((signal) => signal.id)).toEqual([
      'users.store:users.created',
      'users.store:users.updated',
      'users.store:users.removed',
    ]);
    expect(db.store.tables.users.signals.created.id).toBe(
      'users.store:users.created'
    );
    expect(typeof db.mock).toBe('function');
    expect(getEnvBinding(db)?.binding).toBe('DB');
  });

  test('create refuses to run outside a Workers env with guidance', async () => {
    const db = cloudflareD1(userStore, {
      binding: 'DB',
      id: 'users.store',
    });
    const created = await db.create({
      config: undefined,
      cwd: '/',
      env: {},
      workspaceRoot: undefined,
    });

    expect(created.isErr()).toBe(true);
    if (created.isErr()) {
      expect(created.error.message).toContain('DB');
      expect(created.error.message).toContain('createWorkersHandler');
    }
  });

  test('rejects a non-D1 env binding', () => {
    const db = cloudflareD1(userStore, {
      binding: 'DB',
      id: 'users.store',
    });
    const result = getEnvBinding(db)?.fromEnv('not-a-d1');

    expect(result?.isErr()).toBe(true);
    if (result?.isErr()) {
      expect(result.error.message).toContain('d1_databases');
    }
  });

  test('env materialization honors an explicit table prefix', async () => {
    const statements: string[] = [];
    const database: CloudflareD1Database = {
      async exec(query) {
        statements.push(query);
      },
      prepare(sql) {
        statements.push(sql);
        const statement: CloudflareD1PreparedStatement = {
          all: async <TRow>() => ({ results: [] as TRow[] }),
          bind: () => statement,
          first: async () => null,
          run: async () => ({ meta: { changes: 0 } }),
        };
        return statement;
      },
    };
    const db = cloudflareD1(userStore, {
      autoCreate: true,
      binding: 'DB',
      id: 'users.store',
      tablePrefix: 'legacy',
    });
    const resolved = getEnvBinding(db)?.fromEnv(database);

    expect(resolved?.isOk()).toBe(true);
    if (resolved?.isOk()) {
      await resolved.value.users.get('missing');
    }
    expect(statements.some((sql) => sql.includes('"legacy.users"'))).toBe(true);
    expect(statements.some((sql) => sql.includes('"users.store.users"'))).toBe(
      false
    );
  });

  test('mock factory seeds table fixtures and mockSeed overrides', async () => {
    const fixtureStore = defineStore({
      users: {
        fixtures: [{ email: 'fixture@example.com', id: 'fixture' }],
        identity: 'id',
        schema: userSchema,
      },
    });
    const db = cloudflareD1(fixtureStore, {
      binding: 'DB',
      id: 'fixture.store',
      mockSeed: {
        users: [{ email: 'override@example.com', id: 'override' }],
      },
    });

    const connection = await db.mock?.();

    expect(connection).toBeDefined();
    expect(await connection?.users.get('fixture')).toBeNull();
    expect(await connection?.users.get('override')).toEqual({
      email: 'override@example.com',
      id: 'override',
    });
  });

  test('mock seed preserves explicit generated versions', async () => {
    const db = cloudflareD1(versionedDocumentStore, {
      binding: 'DB',
      id: 'documents.store',
      mockSeed: {
        documents: [{ body: 'seed body', id: 'seeded', version: 3 }],
      },
    });

    const connection = await db.mock?.();

    expect(await connection?.documents.get('seeded')).toEqual({
      body: 'seed body',
      id: 'seeded',
      version: 3,
    });
  });

  test('mock seed requires the same stable identities as runtime D1', async () => {
    const db = cloudflareD1(userStore, {
      binding: 'DB',
      id: 'users.store',
      mockSeed: { users: [{ email: 'seed@example.com' }] },
    });

    await expect(db.mock?.()).rejects.toThrow(ValidationError);
  });

  test('from(ctx) emits store-derived signals after writes', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const db = cloudflareD1(userStore, {
        binding: 'DB',
        generateIdentity: () => 'signal-user',
        id: 'signal.store',
      });
      const connection = connectD1(db.store, database, {
        autoCreate: true,
        generateIdentity: () => 'signal-user',
        tablePrefix,
      });
      const events: { readonly payload: unknown; readonly signalId: string }[] =
        [];
      const ctx = createTrailContext({
        abortSignal: new AbortController().signal,
        extensions: { [db.id]: connection },
        fire: async (signal, payload) => {
          events.push({ payload, signalId: signal.id });
        },
        requestId: 'd1-signals',
      });

      const bound = db.from(ctx);
      const created = await bound.users.upsert({ email: 'signal@example.com' });
      const updated = await bound.users.upsert({
        ...created,
        email: 'signal+updated@example.com',
      });
      await bound.users.remove(created.id);

      expect(events.map((event) => event.signalId)).toEqual([
        'signal.store:users.created',
        'signal.store:users.updated',
        'signal.store:users.removed',
      ]);
      expect(events[0]?.payload).toEqual(created);
      expect(events[1]?.payload).toEqual(updated);
      expect(events[2]?.payload).toEqual(updated);
    });
  });

  test('concurrent explicit-id upserts emit one created and one updated signal', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const db = cloudflareD1(userStore, {
        binding: 'DB',
        id: 'race.store',
      });
      const connection = connectD1(db.store, database, {
        autoCreate: true,
        tablePrefix,
      });
      const signalIds: string[] = [];
      const ctx = createTrailContext({
        abortSignal: new AbortController().signal,
        extensions: { [db.id]: connection },
        fire: async (signal) => {
          signalIds.push(signal.id);
        },
        requestId: 'd1-signal-race',
      });
      const bound = db.from(ctx);

      await Promise.all([
        bound.users.upsert({ email: 'first@example.com', id: 'same' }),
        bound.users.upsert({ email: 'second@example.com', id: 'same' }),
      ]);

      expect(signalIds).toEqual([
        'race.store:users.created',
        'race.store:users.updated',
      ]);
    });
  });

  test('upsert emits created when a concurrent remove wins before commit', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const base = connectD1(userStore, database, {
        autoCreate: true,
        tablePrefix,
      });
      await base.users.upsert({ email: 'before@example.com', id: 'same' });
      let removed = false;
      const racingDatabase = interceptD1(database, {
        async beforeRun(sql) {
          if (!removed && sql.startsWith('UPDATE')) {
            removed = true;
            await base.users.remove('same');
          }
        },
      });
      const db = cloudflareD1(userStore, {
        binding: 'DB',
        id: 'recreate.store',
        tablePrefix,
      });
      const connection = connectD1(userStore, racingDatabase, {
        autoCreate: true,
        tablePrefix,
      });
      const events: string[] = [];
      const ctx = createTrailContext({
        abortSignal: new AbortController().signal,
        extensions: { [db.id]: connection },
        fire: async (signal) => {
          events.push(signal.id);
        },
        requestId: 'd1-recreate-race',
      });

      await db.from(ctx).users.upsert({
        email: 'after@example.com',
        id: 'same',
      });

      expect(events).toEqual(['recreate.store:users.created']);
    });
  });

  test('remove signal carries the row deleted after a concurrent update', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const base = connectD1(userStore, database, {
        autoCreate: true,
        tablePrefix,
      });
      await base.users.upsert({ email: 'before@example.com', id: 'same' });
      let updated = false;
      const racingDatabase = interceptD1(database, {
        async beforeFirst(sql) {
          if (!updated && sql.startsWith('DELETE')) {
            updated = true;
            await base.users.upsert({ email: 'after@example.com', id: 'same' });
          }
        },
      });
      const db = cloudflareD1(userStore, {
        binding: 'DB',
        id: 'remove.store',
        tablePrefix,
      });
      const connection = connectD1(userStore, racingDatabase, {
        autoCreate: true,
        tablePrefix,
      });
      const events: unknown[] = [];
      const ctx = createTrailContext({
        abortSignal: new AbortController().signal,
        extensions: { [db.id]: connection },
        fire: async (_signal, payload) => {
          events.push(payload);
        },
        requestId: 'd1-remove-race',
      });

      await db.from(ctx).users.remove('same');

      expect(events).toEqual([{ email: 'after@example.com', id: 'same' }]);
    });
  });

  test('date-only updates emit the derived updated signal', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const db = cloudflareD1(datedStore, {
        binding: 'DB',
        id: 'dated.store',
      });
      const connection = connectD1(db.store, database, {
        autoCreate: true,
        tablePrefix,
      });
      const signalIds: string[] = [];
      const ctx = createTrailContext({
        abortSignal: new AbortController().signal,
        extensions: { [db.id]: connection },
        fire: async (signal) => {
          signalIds.push(signal.id);
        },
        requestId: 'd1-date-change',
      });
      const bound = db.from(ctx);

      await bound.entries.upsert({
        id: 'dated',
        observedAt: new Date('2026-07-10T00:00:00.000Z'),
      });
      await bound.entries.upsert({
        id: 'dated',
        observedAt: new Date('2026-07-11T00:00:00.000Z'),
      });

      expect(signalIds).toEqual([
        'dated.store:entries.created',
        'dated.store:entries.updated',
      ]);
    });
  });

  test('filters D1 rows by Date value instead of object identity', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const db = cloudflareD1(datedStore, {
        binding: 'DB',
        id: 'dated.filter.store',
      });
      const connection = connectD1(db.store, database, {
        autoCreate: true,
        tablePrefix,
      });
      const ctx = createTrailContext({
        abortSignal: new AbortController().signal,
        extensions: { [db.id]: connection },
        requestId: 'd1-date-filter',
      });
      const bound = db.from(ctx);

      await bound.entries.upsert({
        id: 'dated',
        observedAt: new Date('2026-07-11T00:00:00.000Z'),
      });

      await expect(
        bound.entries.list({
          observedAt: new Date('2026-07-11T00:00:00.000Z'),
        })
      ).resolves.toEqual([
        {
          id: 'dated',
          observedAt: new Date('2026-07-11T00:00:00.000Z'),
        },
      ]);
    });
  });
});

const usersDb = cloudflareD1(userStore, {
  binding: 'DB',
  generateIdentity: () => 'example-user-id',
  id: 'example.users',
});

const saveUser = trail('user.save', {
  examples: [
    {
      expected: { email: 'test@example.com', id: 'example-user-id' },
      input: { email: 'test@example.com' },
      name: 'saves a user',
    },
  ],
  implementation: async (input, ctx) =>
    Result.ok(await usersDb.from(ctx).users.upsert(input)),
  input: z.object({ email: z.string().email() }),
  intent: 'write',
  output: userSchema,
  resources: [usersDb],
});

const showUser = trail('user.show', {
  examples: [
    {
      expected: { user: null },
      input: { id: 'missing-user' },
      name: 'reads a missing user',
    },
  ],
  implementation: async (input, ctx) =>
    Result.ok({ user: await usersDb.from(ctx).users.get(input.id) }),
  input: z.object({ id: z.string() }),
  intent: 'read',
  output: z.object({ user: userSchema.nullable() }),
  resources: [usersDb],
});

testAll(topo('cf-d1', { saveUser, showUser, usersDb }));

test('an update cannot move a row, even with a loose schema', async () => {
  const definition = defineStore({
    notes: {
      generated: ['createdAt'],
      identity: 'id',
      schema: z.looseObject({
        createdAt: z.string(),
        id: z.string(),
        title: z.string(),
      }),
    },
  });
  const { database, tablePrefix } = await nextD1Fixture();
  const mock = await cloudflareD1(definition, {
    binding: 'DB',
    id: 'loose.store',
  }).mock?.();
  if (mock === undefined) {
    throw new Error('expected a mock connection');
  }
  const connections = [
    connectD1(definition, database, { autoCreate: true, tablePrefix }),
    mock,
  ];
  for (const { notes } of connections) {
    const created = await notes.insert({ id: 'a', title: 'first' });
    const change = { createdAt: 'never', id: 'b', title: 'second' };

    const updated = await notes.update('a', change);

    expect(updated).toEqual({ ...created, title: 'second' });
    expect(await notes.list()).toEqual([{ ...created, title: 'second' }]);
  }
});

const writeSubjects = [
  {
    connect: async () => {
      const { database, tablePrefix } = await nextD1Fixture();
      return connectD1(defaultedDocumentStore, database, {
        autoCreate: true,
        tablePrefix,
      });
    },
    name: 'D1',
  },
  {
    connect: async () => {
      const mock = await cloudflareD1(defaultedDocumentStore, {
        binding: 'DB',
        id: 'writes.store',
      }).mock?.();
      if (mock === undefined) {
        throw new Error('expected a mock connection');
      }
      return mock;
    },
    name: 'the in-memory mock',
  },
];

describe.each(writeSubjects)('insert and update on $name', ({ connect }) => {
  test('insert fills identity, version and defaults', async () => {
    const { documents } = await connect();

    const created = await documents.insert({ title: 'first' });

    expect(created).toEqual({
      id: expect.any(String),
      pinned: false,
      title: 'first',
      version: 1,
    });
    expect(await documents.get(created.id)).toEqual(created);
  });

  test('update changes only the given fields and counts the version', async () => {
    const { documents } = await connect();
    const created = await documents.insert({ pinned: true, title: 'first' });

    const updated = await documents.update(created.id, { title: 'second' });

    expect(updated).toEqual({ ...created, title: 'second', version: 2 });
    expect(await documents.get(created.id)).toEqual(updated);
  });

  test('update answers null for a missing row and refuses an empty change', async () => {
    const { documents } = await connect();
    const created = await documents.insert({ title: 'first' });

    expect(await documents.update('missing', { title: 'x' })).toBeNull();
    await expect(documents.update(created.id, {})).rejects.toBeInstanceOf(
      ValidationError
    );
    await expect(
      documents.update(created.id, { title: undefined })
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await documents.get(created.id)).toEqual(created);
  });

  test('two updates of different fields both survive', async () => {
    const { documents } = await connect();
    const created = await documents.insert({ title: 'first' });

    await Promise.all([
      documents.update(created.id, { pinned: true }),
      documents.update(created.id, { title: 'second' }),
    ]);

    expect(await documents.get(created.id)).toEqual({
      ...created,
      pinned: true,
      title: 'second',
      version: 3,
    });
  });
});

describe('insert and update', () => {
  test('insert refuses an existing identity and keeps the row', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const onD1 = connectD1(versionedDocumentStore, database, {
        autoCreate: true,
        tablePrefix,
      });
      const onMock = await cloudflareD1(versionedDocumentStore, {
        binding: 'DB',
        id: 'insert.store',
      }).mock?.();
      for (const connection of [onD1, onMock]) {
        const first = await connection?.documents.insert({
          body: 'kept',
          id: 'same',
        });

        await expect(
          connection?.documents.insert({ body: 'refused', id: 'same' })
        ).rejects.toBeInstanceOf(AlreadyExistsError);
        expect(await connection?.documents.get('same')).toEqual(first ?? null);
      }
    });
  });

  test('update keeps a write that lands between its read and its write', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const base = connectD1(defaultedDocumentStore, database, {
        autoCreate: true,
        tablePrefix,
      });
      const { id } = await base.documents.insert({ title: 'first' });
      let raced = false;
      const racing = connectD1(
        defaultedDocumentStore,
        interceptD1(database, {
          async beforeRun(sql) {
            if (!raced && sql.startsWith('UPDATE')) {
              raced = true;
              await base.documents.update(id, { pinned: true });
            }
          },
        }),
        { autoCreate: true, tablePrefix }
      );

      expect(
        await racing.documents.update(id, { title: 'second' })
      ).toMatchObject({ pinned: true, title: 'second', version: 3 });
    });
  });

  test('update answers null when a concurrent remove wins', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const base = connectD1(userStore, database, {
        autoCreate: true,
        tablePrefix,
      });
      const { id } = await base.users.insert({ email: 'a@example.com' });
      const racing = connectD1(
        userStore,
        interceptD1(database, {
          async beforeRun(sql) {
            if (sql.startsWith('UPDATE')) {
              await base.users.remove(id);
            }
          },
        }),
        { autoCreate: true, tablePrefix }
      );

      expect(
        await racing.users.update(id, { email: 'b@example.com' })
      ).toBeNull();
      expect(await base.users.get(id)).toBeNull();
    });
  });

  test('from(ctx) emits created for insert and updated for a real change', async () => {
    await withD1Fixture(async ({ database, tablePrefix }) => {
      const db = cloudflareD1(userStore, { binding: 'DB', id: 'patch.store' });
      const connection = connectD1(db.store, database, {
        autoCreate: true,
        tablePrefix,
      });
      const events: { readonly payload: unknown; readonly signalId: string }[] =
        [];
      const ctx = createTrailContext({
        abortSignal: new AbortController().signal,
        extensions: { [db.id]: connection },
        fire: async (signal, payload) => {
          events.push({ payload, signalId: signal.id });
        },
        requestId: 'd1-patch-signals',
      });
      const { users } = db.from(ctx);

      const created = await users.insert({ email: 'a@example.com' });
      const updated = await users.update(created.id, {
        email: 'b@example.com',
      });
      await users.update(created.id, { email: 'b@example.com' });
      await users.update('missing', { email: 'c@example.com' });

      expect(events).toEqual([
        { payload: created, signalId: 'patch.store:users.created' },
        { payload: updated, signalId: 'patch.store:users.updated' },
      ]);
    });
  });
});
