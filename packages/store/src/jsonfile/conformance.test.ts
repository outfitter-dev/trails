import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStoreAccessorContractCases } from '@ontrails/store/testing';
import { z } from 'zod';

import { store as defineStore } from '../store.js';

import { connectJsonFile } from './index.js';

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

const contractCases = createStoreAccessorContractCases({
  createInput: () => ({ email: 'contract@example.com' }),
  async createSubject() {
    const dir = await mkdtemp(join(tmpdir(), 'jsonfile-conformance-'));
    const connection = await connectJsonFile(userStore, { dir });

    return {
      accessor: connection.users,
      dispose: async () => {
        await rm(dir, { force: true, recursive: true });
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
  table: userStore.tables.users,
  updateInput(existing) {
    return {
      email: 'contract+updated@example.com',
      id: existing.id,
    };
  },
});

for (const contractCase of contractCases) {
  test(contractCase.name, async () => {
    await contractCase.run();
  });
}

const versionedContractCases = createStoreAccessorContractCases({
  createInput: () => ({ pinned: true, title: 'first' }),
  async createSubject() {
    const dir = await mkdtemp(join(tmpdir(), 'jsonfile-conformance-'));
    const connection = await connectJsonFile(documentStore, { dir });

    return {
      accessor: connection.documents,
      dispose: async () => {
        await rm(dir, { force: true, recursive: true });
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
  table: documentStore.tables.documents,
  updateInput: (existing) => ({ ...existing, title: 'second' }),
});

for (const contractCase of versionedContractCases) {
  test(`versioned: ${contractCase.name}`, async () => {
    await contractCase.run();
  });
}
