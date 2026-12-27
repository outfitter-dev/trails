import { describe, expect, test } from 'bun:test';

import { createResourceContractCases, expectOk } from '@ontrails/testing';
import type {
  ResourceContractExample,
  ResourceContractOptions,
} from '@ontrails/testing';

import {
  createNotificationStore,
  notificationStoreResource,
} from '../src/resources/notification-store.js';
import type { NotificationStore } from '../src/resources/notification-store.js';

const created = {
  action: 'created',
  entityId: 'e1',
  entityName: 'Alpha',
  timestamp: '2026-01-01T00:00:00.000Z',
} as const;
const updated = { ...created, action: 'updated' } as const;

const examples: readonly ResourceContractExample<NotificationStore>[] = [
  { expected: [], method: 'list', name: 'starts empty' },
  {
    before: [
      { args: [created], method: 'push' },
      { args: [updated], method: 'push' },
    ],
    expected: [created, updated],
    method: 'list',
    name: 'lists notifications in the order they arrived',
  },
  {
    before: [{ args: [created], method: 'push' }, { method: 'clear' }],
    expected: [],
    method: 'list',
    name: 'is empty after a clear',
  },
];

const casesFor = (options?: ResourceContractOptions<NotificationStore>) =>
  createResourceContractCases(notificationStoreResource, examples, options);

describe('the mock', () => {
  for (const { check, name } of casesFor()) {
    test(name, check);
  }
});

// The real store is in memory, so it can run every time. A store behind a
// network would sit in a `describe.skipIf` that asks for it by name.
describe('the real store', () => {
  const cases = casesFor({
    createSubject: async () => ({
      instance: expectOk(
        await notificationStoreResource.create({
          config: undefined,
          cwd: import.meta.dir,
          env: {},
          workspaceRoot: undefined,
        })
      ),
    }),
  });
  for (const { check, name } of cases) {
    test(name, check);
  }
});

test('a mock that lists the newest first fails the order case', async () => {
  const cases = casesFor({
    createSubject: () => {
      const store = createNotificationStore();
      return {
        instance: { ...store, list: () => store.list().toReversed() },
      };
    },
  });
  const outcomes = await Promise.allSettled(cases.map(({ check }) => check()));

  expect(outcomes.map(({ status }) => status)).toEqual([
    'fulfilled',
    'rejected',
    'fulfilled',
  ]);
});
