import { describe, expect, test } from 'bun:test';
import { store as defineStore } from '@ontrails/store';
import type { AnyStoreDefinition } from '@ontrails/store';
import {
  createSavedValueContractCases,
  createStoreAccessorContractCases,
  savedValueStore,
} from '@ontrails/store/testing';
import { z } from 'zod';

import { connectPostgres } from '../index.js';
import type { PostgresStoreConnection } from '../index.js';
import {
  createContext,
  createTestSchema,
  hasServer,
  serverSuiteName,
} from './server.js';

const userStore = defineStore({
  users: {
    generated: ['id'] as const,
    identity: 'id',
    schema: z.object({ email: z.string().email(), id: z.string() }),
  },
});

const countedStore = defineStore({
  entries: {
    generated: ['id'] as const,
    identity: 'id',
    schema: z.object({ id: z.number().int(), title: z.string() }),
  },
});

const documentStore = defineStore({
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

interface Opened<TStore extends AnyStoreDefinition> {
  readonly connection: PostgresStoreConnection<TStore>;
  readonly dispose: () => Promise<void>;
}

type Open = <TStore extends AnyStoreDefinition>(
  definition: TStore
) => Promise<Opened<TStore>>;

const openServer: Open = async (definition) => {
  const schema = await createTestSchema();
  const db = connectPostgres(definition, {
    autoCreate: true,
    connection: schema.url,
  });
  const created = await db.create(createContext);
  const connection = created.unwrap();
  return {
    connection,
    dispose: async () => {
      await db.dispose?.(connection);
      await schema.drop();
    },
  };
};

const fail = (): never => {
  throw new Error('The mock must not connect.');
};

const openMock: Open = async (definition) => {
  const db = connectPostgres(definition, { connection: () => fail() });
  const connection = await db.mock?.();
  if (connection === undefined) {
    throw new Error('The Postgres store has no mock.');
  }
  return { connection, dispose: () => Promise.resolve() };
};

const contractSuites = (open: Open) => ({
  counted: createStoreAccessorContractCases({
    createInput: () => ({ title: 'first' }),
    async createSubject() {
      const { connection, dispose } = await open(countedStore);
      return { accessor: connection.entries, dispose };
    },
    expectCreated(entity, input) {
      expect<unknown>(entity).toEqual({ ...input, id: expect.any(Number) });
    },
    expectUpdated(entity, previous, input) {
      expect<unknown>(entity).toEqual({ ...previous, ...input });
    },
    missingId: 4_000_000_000,
    table: countedStore.tables.entries,
    updateInput: (existing) => ({ ...existing, title: 'second' }),
  }),
  'generated text ID': createStoreAccessorContractCases({
    createInput: () => ({ email: 'contract@example.com' }),
    async createSubject() {
      const { connection, dispose } = await open(userStore);
      return { accessor: connection.users, dispose };
    },
    expectCreated(entity, input) {
      expect<unknown>(entity).toEqual({ ...input, id: expect.any(String) });
    },
    expectUpdated(entity, previous, input) {
      expect<unknown>(entity).toEqual({ ...previous, ...input });
    },
    missingId: 'missing-user-id',
    table: userStore.tables.users,
    updateInput: (existing) => ({
      email: 'contract+updated@example.com',
      id: existing.id,
    }),
  }),
  versioned: createStoreAccessorContractCases({
    createInput: () => ({ pinned: true, title: 'first' }),
    async createSubject() {
      const { connection, dispose } = await open(documentStore);
      return { accessor: connection.documents, dispose };
    },
    expectCreated(entity, input) {
      expect<unknown>(entity).toEqual({
        ...input,
        id: expect.any(String),
        version: 1,
      });
    },
    expectUpdated(entity, previous, input) {
      expect<unknown>(entity).toEqual({
        ...previous,
        ...input,
        version: previous.version + 1,
      });
    },
    missingId: 'missing-document-id',
    partialInput: (existing) => ({ id: existing.id, title: 'second' }),
    table: documentStore.tables.documents,
    updateInput: (existing) => ({ ...existing, title: 'second' }),
  }),
});

const runContracts = (open: Open): void => {
  for (const [suite, cases] of Object.entries(contractSuites(open))) {
    for (const contractCase of cases) {
      test(`${suite}: ${contractCase.name}`, async () => {
        await contractCase.run();
      });
    }
  }

  const opened: (() => Promise<void>)[] = [];
  for (const contractCase of createSavedValueContractCases(async () => {
    const { connection, dispose } = await open(savedValueStore);
    opened.push(dispose);
    return connection.tags;
  })) {
    test(`saved values: ${contractCase.name}`, async () => {
      try {
        await contractCase.run();
      } finally {
        await Promise.all(opened.splice(0).map((dispose) => dispose()));
      }
    });
  }
};

describe.skipIf(!hasServer)(serverSuiteName('Postgres store contract'), () => {
  runContracts(openServer);
});

describe('Postgres store mock contract', () => {
  runContracts(openMock);
});
