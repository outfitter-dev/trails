import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import {
  AlreadyExistsError,
  ConflictError,
  Result,
  TimeoutError,
  ValidationError,
  createTrailContext,
} from '@ontrails/core';
import type { TrailContext } from '@ontrails/core';
import { store as defineStore } from '@ontrails/store';
import {
  createSavedValueContractCases,
  createStoreAccessorContractCases,
  savedValueStore,
} from '@ontrails/store/testing';
import { sql } from 'drizzle-orm';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

import { connectDrizzle, connectReadOnlyDrizzle } from '../index.js';

const userSchema = z.object({
  email: z.string().email(),
  id: z.string(),
});

const gistSchema = z.object({
  createdAt: z.string(),
  description: z.string().nullable().default(null),
  id: z.string(),
  isPublic: z.boolean().default(true),
  ownerId: z.string(),
  tags: z.array(z.string()).default([]),
  updatedAt: z.string(),
});

const accountSchema = z.object({
  id: z.string(),
  name: z.string(),
});

const userTable = {
  generated: ['id'],
  primaryKey: 'id',
  schema: userSchema,
} as const;

const gistTable = {
  generated: ['id', 'createdAt', 'updatedAt'],
  indexes: ['ownerId'],
  primaryKey: 'id',
  references: { ownerId: 'users' },
  schema: gistSchema,
} as const;

const createResourceInput = (rootDir: string) => ({
  config: undefined,
  cwd: rootDir,
  env: {},
  workspaceRoot: rootDir,
});

const writableDemoDefinition = defineStore({
  gists: gistTable,
  users: userTable,
});

const versionedUserDefinition = defineStore({
  users: {
    ...userTable,
    versioned: true,
  },
});

const expectOk = async <T>(value: PromiseLike<T> | T): Promise<T> =>
  await value;

const unwrapCreated = async <T>(
  value:
    | PromiseLike<{
        unwrap(): T;
      }>
    | {
        unwrap(): T;
      }
): Promise<T> => {
  const result = await value;
  return result.unwrap();
};

const createWritableDemoStore = (rootDir: string) =>
  connectDrizzle(
    defineStore({
      gists: gistTable,
      users: userTable,
    }),
    {
      description: 'Writable demo store',
      id: 'demo.store',
      meta: { domain: 'demo' },
      url: join(rootDir, 'demo.sqlite'),
    }
  );

const createVersionedUserStore = (rootDir: string) =>
  connectDrizzle(
    defineStore({
      users: {
        ...userTable,
        versioned: true,
      },
    }),
    {
      description: 'Versioned demo store',
      id: 'demo.store.versioned',
      url: join(rootDir, 'versioned.sqlite'),
    }
  );

const setupWritableDemoStore = async (rootDir: string) => {
  const db = createWritableDemoStore(rootDir);
  return {
    created: await unwrapCreated(db.create(createResourceInput(rootDir))),
    db,
  };
};

const setupVersionedUserStore = async (rootDir: string) => {
  const db = createVersionedUserStore(rootDir);
  return {
    created: await unwrapCreated(db.create(createResourceInput(rootDir))),
    db,
  };
};

const createTmpRootManager = (prefix: string) => {
  let tmpRoot: string | undefined;

  return {
    cleanup() {
      if (tmpRoot !== undefined) {
        rmSync(tmpRoot, { force: true, recursive: true });
        tmpRoot = undefined;
      }
    },
    makeRoot(): string {
      tmpRoot = mkdtempSync(join(tmpdir(), prefix));
      return tmpRoot;
    },
  };
};

const createFireRecorder = () => {
  const events: { payload: unknown; signalId: string }[] = [];
  const record = (
    signal: string | { readonly id: string },
    payload: unknown
  ) => {
    events.push({
      payload,
      signalId: typeof signal === 'string' ? signal : signal.id,
    });

    return Result.ok();
  };

  return {
    events,
    fire: record as unknown as NonNullable<TrailContext['fire']>,
  };
};

type WritableDemoStoreRuntime = Awaited<
  ReturnType<typeof setupWritableDemoStore>
>['created'];

const expectWritableResourceDefinition = (
  db: ReturnType<typeof createWritableDemoStore>
): void => {
  expect(db.kind).toBe('resource');
  expect(db.id).toBe('demo.store');
  expect(db.access).toBe('readwrite');
  expect(db.mock).toBeDefined();
  expect(db.meta).toEqual({ domain: 'demo' });
  expect(db.signals.map((candidate) => candidate.id)).toEqual([
    'demo.store:gists.created',
    'demo.store:gists.updated',
    'demo.store:gists.removed',
    'demo.store:users.created',
    'demo.store:users.updated',
    'demo.store:users.removed',
  ]);
  expect(db.tables.gists).toBeDefined();
  expect(db.tables.users).toBeDefined();
};

const expectInsertedGist = (
  gist: z.output<typeof gistSchema>,
  ownerId: string
): void => {
  expect(gist).toEqual(
    expect.objectContaining({
      createdAt: expect.any(String),
      description: null,
      id: expect.any(String),
      isPublic: true,
      ownerId,
      tags: [],
      updatedAt: expect.any(String),
    })
  );
};

const seedWritableRecords = async (
  created: WritableDemoStoreRuntime
): Promise<{
  readonly gist: z.output<typeof gistSchema>;
  readonly user: z.output<typeof userSchema>;
}> => {
  const user = await expectOk(
    created.users.upsert({ email: 'alice@example.com' })
  );
  expect(user.id).toEqual(expect.any(String));

  const gist = await expectOk(created.gists.upsert({ ownerId: user.id }));
  expectInsertedGist(gist, user.id);
  return { gist, user };
};

const expectStoredGist = async (
  created: WritableDemoStoreRuntime,
  gist: z.output<typeof gistSchema>,
  ownerId: string
): Promise<void> => {
  expect(await created.gists.get(gist.id)).toEqual(gist);
  expect(await created.gists.list({ ownerId })).toEqual([gist]);
};

const expectUpdatedGist = async (
  created: WritableDemoStoreRuntime,
  gist: z.output<typeof gistSchema>
): Promise<void> => {
  const updated = await expectOk(
    created.gists.upsert({
      description: 'Updated',
      id: gist.id,
      ownerId: gist.ownerId,
    })
  );

  expect(updated).toEqual(
    expect.objectContaining({
      description: 'Updated',
      id: gist.id,
    })
  );
  expect(updated?.updatedAt).toEqual(expect.any(String));
  expect(Date.parse(updated.updatedAt)).toBeGreaterThanOrEqual(
    Date.parse(gist.updatedAt)
  );
};

const expectQueryEscapeHatch = async (
  created: WritableDemoStoreRuntime
): Promise<void> => {
  const rows = await created.query(({ drizzle, tables }) =>
    drizzle.select().from(tables.gists).all()
  );
  expect(rows).toHaveLength(1);
};

const expectDeletedGist = async (
  created: WritableDemoStoreRuntime,
  gistId: string
): Promise<void> => {
  const deleted = await created.gists.remove(gistId);
  expect(deleted).toEqual({ deleted: true });
  expect(await created.gists.get(gistId)).toBeNull();
};

const expectMissingGistDelete = async (
  created: WritableDemoStoreRuntime
): Promise<void> => {
  const deleted = await created.gists.remove('non-existent-id');
  expect(deleted).toEqual({ deleted: false });
};

const expectWritableLifecycle = async (
  created: WritableDemoStoreRuntime
): Promise<void> => {
  const { gist, user } = await seedWritableRecords(created);
  await expectStoredGist(created, gist, user.id);
  await expectUpdatedGist(created, gist);
  await expectQueryEscapeHatch(created);
  await expectDeletedGist(created, gist.id);
  await expectMissingGistDelete(created);
};

const expectResourceResolution = (
  db: ReturnType<typeof createWritableDemoStore>,
  created: WritableDemoStoreRuntime
): void => {
  const ctx = createTrailContext({
    abortSignal: new AbortController().signal,
    extensions: {
      [db.id]: created,
    },
    requestId: 'store-drizzle',
  });
  expect(db.from(ctx).users).toBeDefined();
};

const createSignalBoundStore = async (rootDir: string) => {
  const { created, db } = await setupWritableDemoStore(rootDir);
  const recorder = createFireRecorder();
  const ctx = createTrailContext({
    abortSignal: new AbortController().signal,
    extensions: {
      [db.id]: created,
    },
    fire: recorder.fire,
    requestId: 'store-drizzle-signals',
  });

  return {
    bound: db.from(ctx),
    created,
    db,
    recorder,
  };
};

const exerciseSignalWrites = async (bound: WritableDemoStoreRuntime) => {
  const user = await bound.users.upsert({ email: 'signals@example.com' });
  const createdGist = await bound.gists.upsert({ ownerId: user.id });
  const updatedGist = await bound.gists.upsert({
    description: 'Updated',
    id: createdGist.id,
    ownerId: user.id,
  });

  expect(await bound.gists.remove(createdGist.id)).toEqual({ deleted: true });
  return { createdGist, updatedGist };
};

const expectRecordedSignals = (
  recorder: ReturnType<typeof createFireRecorder>,
  createdGist: z.output<typeof gistSchema>,
  updatedGist: z.output<typeof gistSchema>
): void => {
  expect(recorder.events.map((event) => event.signalId)).toEqual([
    'demo.store:users.created',
    'demo.store:gists.created',
    'demo.store:gists.updated',
    'demo.store:gists.removed',
  ]);
  expect(recorder.events[1]?.payload).toEqual(createdGist);
  expect(recorder.events[2]?.payload).toEqual(updatedGist);
  expect(recorder.events[3]?.payload).toEqual(updatedGist);
};

const createFixtureBackedStore = () =>
  connectDrizzle(
    defineStore({
      gists: {
        ...gistTable,
        fixtures: [
          {
            id: 'gist-seed',
            ownerId: 'user-seed',
          },
        ],
      },
      users: {
        ...userTable,
        fixtures: [
          {
            email: 'seed@example.com',
            id: 'user-seed',
          },
        ],
      },
    }),
    {
      id: 'demo.store.mock',
      url: ':memory:',
    }
  );

const createWritableSeedStore = (url: string) =>
  connectDrizzle(
    defineStore({
      users: userTable,
    }),
    {
      id: 'demo.store.seed',
      url,
    }
  );

const seedReadonlyFixture = async (
  url: string,
  rootDir: string
): Promise<z.output<typeof userSchema>> => {
  const writable = createWritableSeedStore(url);
  const seeded = await unwrapCreated(
    writable.create(createResourceInput(rootDir))
  );
  const inserted = await seeded.users.insert({ email: 'seed@example.com' });
  await writable.dispose?.(seeded);
  return inserted;
};

const createReadonlyUserStore = (url: string) =>
  connectReadOnlyDrizzle(
    defineStore({
      users: userTable,
    }),
    {
      id: 'demo.store.readonly',
      meta: { domain: 'readonly-demo' },
      url,
    }
  );

const setupReadonlyUserStore = async (url: string, rootDir: string) => {
  const db = createReadonlyUserStore(url);
  return {
    created: await unwrapCreated(db.create(createResourceInput(rootDir))),
    db,
  };
};

type ReadonlyUserStoreRuntime = Awaited<
  ReturnType<typeof setupReadonlyUserStore>
>['created'];
type VersionedUserStoreRuntime = Awaited<
  ReturnType<typeof setupVersionedUserStore>
>['created'];

const expectReadonlyReads = async (
  created: ReadonlyUserStoreRuntime,
  inserted: z.output<typeof userSchema>
): Promise<void> => {
  expect(await created.users.get(inserted.id)).toEqual(inserted);
  expect(await created.users.list()).toEqual([inserted]);
};

const expectReadonlyWriteFailure = async (
  created: ReadonlyUserStoreRuntime
): Promise<void> => {
  await expect(
    created.query(({ drizzle, tables }) =>
      drizzle
        .insert(tables.users)
        .values({ email: 'blocked@example.com', id: 'blocked' })
        .run()
    )
  ).rejects.toThrow();
};

const expectVersionedCreate = async (
  created: VersionedUserStoreRuntime
): Promise<{
  readonly first: Awaited<ReturnType<typeof created.users.upsert>>;
  readonly second: Awaited<ReturnType<typeof created.users.upsert>>;
}> => {
  const first = await expectOk(
    created.users.upsert({ email: 'versioned@example.com' })
  );
  expect(first).toEqual(
    expect.objectContaining({
      email: 'versioned@example.com',
      id: expect.any(String),
      version: 1,
    })
  );
  expect(await created.users.get(first.id)).toEqual(first);

  const second = await expectOk(
    created.users.upsert({
      email: 'versioned+updated@example.com',
      id: first.id,
      version: first.version,
    })
  );
  expect(second).toEqual({
    email: 'versioned+updated@example.com',
    id: first.id,
    version: 2,
  });
  expect(await created.users.get(first.id)).toEqual(second);

  return { first, second };
};

const createErrorStore = (rootDir: string) =>
  connectDrizzle(
    defineStore({
      accounts: {
        primaryKey: 'id',
        schema: accountSchema,
      },
      gists: {
        ...gistTable,
        references: { ownerId: 'accounts' },
      },
    }),
    {
      id: 'demo.store.errors',
      url: join(rootDir, 'errors.sqlite'),
    }
  );

describe('writable user accessor contract', () => {
  let tmpRoot: string | undefined;

  afterEach(() => {
    if (tmpRoot !== undefined) {
      rmSync(tmpRoot, { force: true, recursive: true });
      tmpRoot = undefined;
    }
  });

  const makeRoot = (): string => {
    tmpRoot = mkdtempSync(join(tmpdir(), 'store-drizzle-'));
    return tmpRoot;
  };

  const contractCases = createStoreAccessorContractCases({
    createInput: () => ({ email: 'contract@example.com' }),
    async createSubject() {
      const rootDir = makeRoot();
      const { created, db } = await setupWritableDemoStore(rootDir);

      return {
        accessor: created.users,
        dispose: async () => {
          await db.dispose?.(created);
        },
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
    table: writableDemoDefinition.tables.users,
    updateInput(existing) {
      return {
        email: 'contract+updated@example.com',
        id: existing.id,
      };
    },
  });

  test.each(
    contractCases.map((contractCase) => [contractCase.name, contractCase.run])
  )('%s', async (_name, run) => {
    await run();
  });
});

describe('versioned user accessor contract', () => {
  let tmpRoot: string | undefined;

  afterEach(() => {
    if (tmpRoot !== undefined) {
      rmSync(tmpRoot, { force: true, recursive: true });
      tmpRoot = undefined;
    }
  });

  const makeRoot = (): string => {
    tmpRoot = mkdtempSync(join(tmpdir(), 'store-drizzle-versioned-'));
    return tmpRoot;
  };

  const contractCases = createStoreAccessorContractCases({
    createInput: () => ({ email: 'contract@example.com' }),
    async createSubject() {
      const rootDir = makeRoot();
      const { created, db } = await setupVersionedUserStore(rootDir);

      return {
        accessor: created.users,
        dispose: async () => {
          await db.dispose?.(created);
        },
      };
    },
    expectCreated(entity, input) {
      expect(entity).toEqual(
        expect.objectContaining({
          email: input.email,
          id: expect.any(String),
          version: 1,
        })
      );
    },
    expectUpdated(entity, previous, input) {
      expect(entity).toEqual({
        email: input.email,
        id: previous.id,
        version: previous.version + 1,
      });
    },
    missingId: 'missing-user-id',
    table: versionedUserDefinition.tables.users,
    updateInput(existing) {
      return {
        email: 'contract+updated@example.com',
        id: existing.id,
        version: existing.version,
      };
    },
  });

  test.each(
    contractCases.map((contractCase) => [contractCase.name, contractCase.run])
  )('%s', async (_name, run) => {
    await run();
  });
});

describe('versioned document accessor contract with defaulted fields', () => {
  const documentDefinition = defineStore({
    documents: {
      generated: ['id'],
      primaryKey: 'id',
      schema: z.object({
        id: z.string(),
        pinned: z.boolean().default(false),
        tags: z.array(z.string()).default([]),
        title: z.string(),
      }),
      versioned: true,
    } as const,
  });
  const root = createTmpRootManager('store-drizzle-defaults-');

  afterEach(() => {
    root.cleanup();
  });

  const connect = async () => {
    const rootDir = root.makeRoot();
    const db = connectDrizzle(documentDefinition, {
      id: 'demo.store.documents',
      url: join(rootDir, 'documents.sqlite'),
    });
    const created = await unwrapCreated(
      db.create(createResourceInput(rootDir))
    );
    return { created, db };
  };

  const contractCases = createStoreAccessorContractCases({
    createInput: () => ({ pinned: true, tags: ['a'], title: 'first' }),
    async createSubject() {
      const { created, db } = await connect();
      return {
        accessor: created.documents,
        dispose: async () => {
          await db.dispose?.(created);
        },
      };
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
    table: documentDefinition.tables.documents,
    updateInput: (existing) => ({ ...existing, title: 'second' }),
  });

  test.each(
    contractCases.map((contractCase) => [contractCase.name, contractCase.run])
  )('%s', async (_name, run) => {
    await run();
  });

  test('update keeps defaulted fields the patch leaves out', async () => {
    const { created, db } = await connect();
    try {
      const stored = await created.documents.insert({
        pinned: true,
        tags: ['a'],
        title: 'first',
      });
      expect(
        await created.documents.update(stored.id, { title: 'second' })
      ).toEqual({ ...stored, title: 'second', version: 2 });
    } finally {
      await db.dispose?.(created);
    }
  });

  test('upsert without fields still counts as a write of the row', async () => {
    const definition = defineStore({
      flags: {
        identity: 'id',
        schema: z.object({ id: z.string(), on: z.boolean().default(false) }),
        versioned: true,
      },
    });
    const rootDir = root.makeRoot();
    const db = connectDrizzle(definition, {
      id: 'demo.store.flags',
      url: join(rootDir, 'flags.sqlite'),
    });
    const created = await unwrapCreated(
      db.create(createResourceInput(rootDir))
    );
    try {
      await created.flags.upsert({ id: 'beta', on: true });
      expect(await created.flags.upsert({ id: 'beta' })).toEqual({
        id: 'beta',
        on: true,
        version: 2,
      });
      await expect(
        created.flags.upsert({ id: 'beta', version: 1 })
      ).rejects.toThrow(ConflictError);
    } finally {
      await db.dispose?.(created);
    }
  });

  test('upsert applies defaults when it creates the row', async () => {
    const { created, db } = await connect();
    try {
      expect(
        await created.documents.upsert({ id: 'doc_1', title: 'first' })
      ).toEqual({
        id: 'doc_1',
        pinned: false,
        tags: [],
        title: 'first',
        version: 1,
      });
    } finally {
      await db.dispose?.(created);
    }
  });
});

describe('@ontrails/drizzle resource access', () => {
  const tmp = createTmpRootManager('store-drizzle-');

  afterEach(() => {
    tmp.cleanup();
  });

  test('binds a writable resource with CRUD accessors and one escape hatch', async () => {
    const rootDir = tmp.makeRoot();
    const { created, db } = await setupWritableDemoStore(rootDir);
    expectWritableResourceDefinition(db);
    await expectWritableLifecycle(created);
    expectResourceResolution(db, created);
    await db.dispose?.(created);
  });

  test('creates a writable mock resource seeded from fixtures', async () => {
    const db = createFixtureBackedStore();

    const mock = await db.mock?.();
    expect(mock).toBeDefined();
    expect(await mock?.users.get('user-seed')).toEqual(
      expect.objectContaining({
        email: 'seed@example.com',
        id: 'user-seed',
      })
    );
    expect(await mock?.gists.get('gist-seed')).toEqual(
      expect.objectContaining({
        createdAt: expect.any(String),
        description: null,
        id: 'gist-seed',
        isPublic: true,
        ownerId: 'user-seed',
        updatedAt: expect.any(String),
      })
    );
  });

  test('seeds the writable runtime database when seed is provided', async () => {
    const rootDir = tmp.makeRoot();
    const db = connectDrizzle(
      defineStore({
        users: userTable,
      }),
      {
        id: 'demo.store.runtime-seed',
        seed: {
          users: [{ email: 'runtime@example.com', id: 'user-runtime' }],
        },
        url: ':memory:',
      }
    );

    const created = await unwrapCreated(
      db.create(createResourceInput(rootDir))
    );
    expect(await created.users.get('user-runtime')).toEqual(
      expect.objectContaining({
        email: 'runtime@example.com',
        id: 'user-runtime',
      })
    );
    await db.dispose?.(created);
  });

  test('does not seed the writable runtime database when seed is omitted', async () => {
    const rootDir = tmp.makeRoot();
    const db = connectDrizzle(
      defineStore({
        gists: {
          ...gistTable,
          fixtures: [{ id: 'gist-default', ownerId: 'user-default' }],
        },
        users: {
          ...userTable,
          fixtures: [{ email: 'default@example.com', id: 'user-default' }],
        },
      }),
      {
        id: 'demo.store.no-runtime-seed',
        url: ':memory:',
      }
    );

    const created = await unwrapCreated(
      db.create(createResourceInput(rootDir))
    );
    expect(await created.users.list()).toEqual([]);
    expect(await created.gists.list()).toEqual([]);
    await db.dispose?.(created);
  });

  test('manages versioned writes and rejects stale optimistic-concurrency updates', async () => {
    const rootDir = tmp.makeRoot();
    const { created, db } = await setupVersionedUserStore(rootDir);
    const { first, second } = await expectVersionedCreate(created);

    await expect(
      created.users.upsert({
        email: 'stale@example.com',
        id: first.id,
        version: first.version,
      })
    ).rejects.toBeInstanceOf(ConflictError);

    expect(await created.users.list()).toEqual([second]);
    await db.dispose?.(created);
  });

  test('keeps non-versioned writes free of framework-managed version fields', async () => {
    const rootDir = tmp.makeRoot();
    const { created, db } = await setupWritableDemoStore(rootDir);
    const user = await expectOk(
      created.users.upsert({ email: 'plain@example.com' })
    );

    expect(user).toEqual({
      email: 'plain@example.com',
      id: expect.any(String),
    });
    expect(user).not.toHaveProperty('version');
    await db.dispose?.(created);
  });

  test('round-trips a user-declared "version" field on non-versioned tables', async () => {
    const rootDir = tmp.makeRoot();
    const db = connectDrizzle(
      defineStore({
        documents: {
          generated: ['id'],
          primaryKey: 'id',
          schema: z.object({
            body: z.string(),
            id: z.string(),
            version: z.string(),
          }),
        },
      }),
      {
        description: 'Non-versioned store with a user-owned "version" column',
        id: 'demo.store.user-version',
        url: join(rootDir, 'user-version.sqlite'),
      }
    );
    const created = await unwrapCreated(
      db.create(createResourceInput(rootDir))
    );

    const inserted = await created.documents.insert({
      body: 'original',
      version: 'draft-1',
    });
    expect(inserted).toEqual(
      expect.objectContaining({
        body: 'original',
        id: expect.any(String),
        version: 'draft-1',
      })
    );

    const upserted = await created.documents.upsert({
      body: 'final',
      id: inserted.id,
      version: 'draft-2',
    });
    expect(upserted).toEqual({
      body: 'final',
      id: inserted.id,
      version: 'draft-2',
    });

    const reread = await created.documents.get(inserted.id);
    expect(reread).toEqual(upserted);
    await db.dispose?.(created);
  });

  test('atomically rejects stale upserts on versioned tables', async () => {
    const rootDir = tmp.makeRoot();
    const { created, db } = await setupVersionedUserStore(rootDir);

    const first = await expectOk(
      created.users.upsert({ email: 'race@example.com' })
    );

    // Simulate a concurrent writer that advances the version between two
    // attempts sharing the same stale expected version.
    const winner = await expectOk(
      created.users.upsert({
        email: 'winner@example.com',
        id: first.id,
        version: first.version,
      })
    );
    expect(winner.version).toBe(first.version + 1);

    // The second attempt still holds the stale version and must be rejected
    // by the atomic WHERE clause rather than silently overwriting.
    await expect(
      created.users.upsert({
        email: 'loser@example.com',
        id: first.id,
        version: first.version,
      })
    ).rejects.toBeInstanceOf(ConflictError);

    expect(await created.users.get(first.id)).toEqual(winner);
    await db.dispose?.(created);
  });

  test('fires derived change signals from context-bound writable accessors', async () => {
    const rootDir = tmp.makeRoot();
    const { bound, created, db, recorder } =
      await createSignalBoundStore(rootDir);
    const { createdGist, updatedGist } = await exerciseSignalWrites(bound);

    expectRecordedSignals(recorder, createdGist, updatedGist);
    await db.dispose?.(created);
  });
});

describe('@ontrails/drizzle read-only resource access', () => {
  const tmp = createTmpRootManager('store-drizzle-readonly-');

  afterEach(() => {
    tmp.cleanup();
  });

  test('opens a read-only store and enforces writes at the database layer', async () => {
    const rootDir = tmp.makeRoot();
    const url = join(rootDir, 'readonly.sqlite');
    const inserted = await seedReadonlyFixture(url, rootDir);
    const { created, db: readOnly } = await setupReadonlyUserStore(
      url,
      rootDir
    );
    expect(readOnly.access).toBe('readonly');
    expect(readOnly.mock).toBeDefined();
    expect(readOnly.signals).toBeUndefined();
    await expectReadonlyReads(created, inserted);
    await expectReadonlyWriteFailure(created);
    await readOnly.dispose?.(created);
  });

  test('creates a mock resource seeded from mockSeed', async () => {
    const db = connectReadOnlyDrizzle(
      defineStore({
        users: userTable,
      }),
      {
        id: 'demo.store.readonly.mock',
        mockSeed: {
          users: [
            {
              email: 'mock@example.com',
              id: 'user-mock',
            },
          ],
        },
        url: ':memory:',
      }
    );
    expect(db.access).toBe('readonly');
    expect(db.signals).toBeUndefined();

    const mockFactory = db.mock;
    expect(mockFactory).toBeDefined();

    const mock = await mockFactory?.();
    expect(mock).toBeDefined();
    expect(await mock?.users.get('user-mock')).toEqual(
      expect.objectContaining({
        email: 'mock@example.com',
        id: 'user-mock',
      })
    );
    expect(await mock?.users.list()).toHaveLength(1);
    await db.dispose?.(mock as ReadonlyUserStoreRuntime);
  });

  test('creates a read-only mock that rejects writes through query', async () => {
    const db = createReadonlyUserStore(
      join(tmp.makeRoot(), 'readonly-mock.sqlite')
    );
    const mockFactory = db.mock;
    expect(mockFactory).toBeDefined();

    const mock = await mockFactory?.();
    expect(mock).toBeDefined();

    await expectReadonlyWriteFailure(mock as ReadonlyUserStoreRuntime);
    await db.dispose?.(mock as ReadonlyUserStoreRuntime);
  });

  test('preserves adapter metadata on the resource definition', () => {
    const db = createReadonlyUserStore(':memory:');
    expect(db.meta).toEqual({ domain: 'readonly-demo' });
  });
});

describe('@ontrails/drizzle edge cases', () => {
  const tmp = createTmpRootManager('store-drizzle-');

  afterEach(() => {
    tmp.cleanup();
  });

  test('maps primary-key and foreign-key failures into Trails errors', async () => {
    const rootDir = tmp.makeRoot();
    const db = createErrorStore(rootDir);
    const created = await unwrapCreated(
      db.create(createResourceInput(rootDir))
    );

    await created.accounts.insert({
      id: 'acct-1',
      name: 'Alpha',
    });

    await expect(
      created.accounts.insert({
        id: 'acct-1',
        name: 'Duplicate',
      })
    ).rejects.toBeInstanceOf(AlreadyExistsError);

    await expect(
      created.gists.insert({
        ownerId: 'missing-account',
      })
    ).rejects.toBeInstanceOf(ValidationError);

    await db.dispose?.(created);
  });

  test('maps z.number().int() to INTEGER (Zod internals regression guard)', () => {
    const intStore = connectDrizzle(
      defineStore({
        counters: {
          generated: ['id'],
          primaryKey: 'id',
          schema: z.object({
            id: z.number().int(),
            value: z.number(),
          }),
        },
      }),
      { url: join(tmp.makeRoot(), 'int.sqlite') }
    );

    const col = intStore.tables.counters;
    expect(col).toBeDefined();

    const idColumn = col.id as unknown as { columnType: string };
    expect(idColumn.columnType).toBe('SQLiteInteger');
  });

  test('rejects non-tabular store definitions with a clear error', () => {
    const documentStore = defineStore(
      {
        documents: {
          generated: ['id'],
          primaryKey: 'id',
          schema: z.object({
            body: z.string(),
            id: z.string(),
          }),
        },
      },
      { kind: 'document' }
    );
    const rootDir = tmp.makeRoot();

    const expectKindMismatch = (run: () => unknown) => {
      try {
        run();
        throw new Error(
          'expected adapter binding to reject a non-tabular store'
        );
      } catch (error) {
        expect(error).toBeInstanceOf(ValidationError);
        expect((error as Error).message).toContain('kind "tabular"');
        expect((error as Error).message).toContain('"document"');
      }
    };

    expectKindMismatch(() =>
      connectDrizzle(documentStore, {
        url: join(rootDir, 'document.sqlite'),
      })
    );
    expectKindMismatch(() =>
      connectReadOnlyDrizzle(documentStore, {
        url: join(rootDir, 'document-readonly.sqlite'),
      })
    );
  });

  test('reports a lock met by the first store call as a retryable timeout', async () => {
    const rootDir = tmp.makeRoot();
    const other = new Database(join(rootDir, 'demo.sqlite'), { create: true });
    other.run('CREATE TABLE held (id INTEGER)');
    const { created, db } = await setupWritableDemoStore(rootDir);

    try {
      other.run('BEGIN EXCLUSIVE');
      const failure = await created.users
        .list()
        .then(() => null)
        .catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(TimeoutError);
      expect(failure).toMatchObject({ retryable: true });

      other.run('ROLLBACK');
      expect(await created.users.list()).toEqual(expect.any(Array));
    } finally {
      other.close();
      await db.dispose?.(created);
    }
  }, 20_000);

  test('waits for a concurrent writer, then reports a retryable timeout', async () => {
    const rootDir = tmp.makeRoot();
    const { created, db } = await setupWritableDemoStore(rootDir);
    await created.users.list();
    const other = new Database(join(rootDir, 'demo.sqlite'));

    try {
      const waits = await created.query(({ drizzle }) =>
        drizzle.get<readonly number[]>(sql`PRAGMA busy_timeout`)
      );
      expect(waits).toEqual([5000]);

      // Shorten the wait so the test does not hold the write lock for seconds.
      await created.query(({ drizzle }) =>
        drizzle.get(sql`PRAGMA busy_timeout = 1`)
      );
      other.run('BEGIN IMMEDIATE');
      const failure = await created.users
        .upsert({ email: 'busy@example.com', id: 'busy' })
        .then(() => null)
        .catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(TimeoutError);
      expect(failure).toMatchObject({ retryable: true });

      other.run('ROLLBACK');
      expect(
        await created.users.upsert({ email: 'busy@example.com', id: 'busy' })
      ).toEqual({ email: 'busy@example.com', id: 'busy' });
    } finally {
      other.close();
      await db.dispose?.(created);
    }
  });

  test('update returns null for a non-existent ID', async () => {
    const db = createFixtureBackedStore();
    const mock = await db.mock?.();
    expect(mock).toBeDefined();

    const result = await mock?.gists.update('ghost-id', {
      description: 'nope',
    });
    expect(result).toBeNull();
  });

  test('update rejects empty fields even when updatedAt is generated', async () => {
    const db = createFixtureBackedStore();
    const mock = await db.mock?.();
    expect(mock).toBeDefined();

    await expect(mock?.gists.update('gist-seed', {})).rejects.toBeInstanceOf(
      ValidationError
    );
  });
});

describe('saved values', () => {
  const root = createTmpRootManager('store-drizzle-saved-values-');

  afterEach(() => {
    root.cleanup();
  });

  test('an update transforms the time it generates', async () => {
    const rootDir = root.makeRoot();
    const definition = defineStore({
      notes: {
        generated: ['updatedAt'],
        identity: 'id',
        schema: z.object({
          id: z.string(),
          title: z.string(),
          updatedAt: z
            .string()
            .overwrite((time) => `at:${time}`)
            .startsWith('at:'),
        }),
      },
    });
    const db = connectDrizzle(definition, {
      id: 'demo.store.generated',
      url: join(rootDir, 'generated.sqlite'),
    });
    const { notes } = await unwrapCreated(
      db.create(createResourceInput(rootDir))
    );
    await notes.insert({ id: 'a', title: 'one' });
    for (const updated of [
      await notes.update('a', { title: 'two' }),
      await notes.upsert({ id: 'a', title: 'three' }),
    ]) {
      expect(updated?.updatedAt).toMatch(/^at:\d/);
    }
    const read = await notes.get('a');
    expect(read?.updatedAt).toMatch(/^at:\d/);
  });

  const contractCases = createSavedValueContractCases(async () => {
    const rootDir = root.makeRoot();
    const db = connectDrizzle(savedValueStore, {
      id: 'demo.store.saved',
      url: join(rootDir, 'saved.sqlite'),
    });
    const created = await unwrapCreated(
      db.create(createResourceInput(rootDir))
    );
    return created.tags;
  });

  test.each(
    contractCases.map((contractCase) => [contractCase.name, contractCase.run])
  )('%s', async (_name, run) => {
    await run();
  });

  test('fixtures and mock seeds are transformed once', async () => {
    const definition = defineStore({
      tags: {
        fixtures: [{ id: 'a', label: 'hiking' }],
        identity: 'id',
        schema: z.object({
          id: z.string(),
          label: z.string().overwrite((label) => `#${label}`),
        }),
      },
    });
    const url = ':memory:';
    const fixtures = await connectDrizzle(definition, { url }).mock?.();
    expect(await fixtures?.tags.list()).toEqual([
      { id: 'a', label: '#hiking' },
    ]);
    const seeded = await connectDrizzle(definition, {
      mockSeed: { tags: [{ id: 'b', label: 'climbing' }] },
      url,
    }).mock?.();
    expect(await seeded?.tags.list()).toEqual([
      { id: 'b', label: '#climbing' },
    ]);
  });
});

describe('stored enums and seed order', () => {
  const connectMemory = async (
    schema: z.ZodObject<{
      id: z.ZodString;
      level: z.ZodType;
      parentId: z.ZodOptional<z.ZodString>;
    }>,
    level: unknown
  ) => {
    const db = connectDrizzle(
      defineStore({
        nodes: { identity: 'id', references: { parentId: 'nodes' }, schema },
      }),
      {
        seed: {
          nodes: [
            { id: 'child', level, parentId: 'parent' },
            { id: 'parent', level },
          ],
        },
        url: ':memory:',
      }
    );
    const created = await db.create(createResourceInput('.'));
    return created.unwrap();
  };
  const shapeWith = (level: z.ZodType) =>
    z.object({ id: z.string(), level, parentId: z.string().optional() });

  test('reads back an enum of numbers, seeded child first', async () => {
    const connection = await connectMemory(
      shapeWith(z.enum({ high: 2, low: 1 })),
      2
    );
    expect(await connection.nodes.list({ level: 2 })).toHaveLength(2);
    expect(await connection.nodes.get('child')).toEqual({
      id: 'child',
      level: 2,
      parentId: 'parent',
    });
  });

  test('refuses an enum that mixes text and numbers', async () => {
    await expect(
      connectMemory(shapeWith(z.enum({ high: 2, low: 'low' })), 2)
    ).rejects.toBeInstanceOf(ValidationError);
  });
});
