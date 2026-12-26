import { expect, test } from 'bun:test';
import { ValidationError } from '@ontrails/core';

import { createKvMock } from '../index.js';
import type { KvListPage } from '../index.js';
import { createKvContractCases } from '../testing.js';

const findCase = (
  name: string,
  options: Parameters<typeof createKvContractCases>[0]
) => {
  const entry = createKvContractCases(options).find(
    (candidate) => candidate.name === name
  );
  if (entry === undefined) {
    throw new Error('Missing conformance case');
  }
  return entry;
};

test('conformance follows an empty incomplete page instead of stopping early', async () => {
  let call = 0;
  const client = createKvMock();
  client.list = async (): Promise<KvListPage> => {
    call += 1;
    if (call === 1) {
      return { complete: false, cursor: 'next', keys: [] };
    }
    if (call === 2) {
      return { complete: false, cursor: 'last', keys: ['flag/a'] };
    }
    return { complete: true, keys: ['flag/b'] };
  };
  await findCase('KV prefix pagination follows explicit completion', {
    createSubject: () => ({ advanceTime: () => {}, client }),
  }).check();
  expect(call).toBe(3);
});

test('conformance disposes its subject when the contract fails', async () => {
  let disposed = false;
  const client = createKvMock();
  client.get = async () => {
    throw new ValidationError('Fixture binding failed');
  };
  await expect(
    findCase('KV missing, overwrite, and idempotent delete', {
      createSubject: () => ({
        advanceTime: () => {},
        client,
        dispose: () => {
          disposed = true;
        },
      }),
    }).check()
  ).rejects.toBeInstanceOf(ValidationError);
  expect(disposed).toBe(true);
});

test('conformance fails a subject that ignores cursor scope', async () => {
  // A nonconforming client: it stores keys but honors a cursor from any
  // prefix or binding, which the shared cursor-scope case must catch.
  const createSubject = () => {
    const client = createKvMock();
    const scoped = client.list.bind(client);
    client.list = async (options) => {
      if (options?.cursor === undefined) {
        return await scoped(options);
      }
      const all = await scoped({ prefix: options.prefix });
      return { complete: true, keys: all.keys.slice(1) };
    };
    return { advanceTime: () => {}, client };
  };
  await expect(
    findCase('KV cursors stay scoped to their prefix query and their binding', {
      createSubject,
    }).check()
  ).rejects.toThrow();
});

const scopeCase =
  'KV cursors stay scoped to their prefix query and their binding';
const reopenCase =
  'KV cursors continue on a new client of a binding that can reopen';

/**
 * A client whose list serves pages from a script, so a test decides their order
 * and size. Cursors name the prefix, the binding and the next page.
 */
const scriptedSubject = (
  pages: readonly (readonly string[])[],
  checksBinding: boolean
) => {
  const binding = crypto.randomUUID();
  const open = () => {
    const client = createKvMock();
    client.list = async (options): Promise<KvListPage> => {
      const [prefix, owner, at] = options?.cursor?.split('|') ?? [
        options?.prefix,
        binding,
        '0',
      ];
      if (prefix !== options?.prefix || (checksBinding && owner !== binding)) {
        throw new ValidationError('Cursor belongs to another list');
      }
      const index = Number(at);
      const keys = [...(pages[index] ?? [])];
      return index + 1 >= pages.length
        ? { complete: true, keys }
        : {
            complete: false,
            cursor: [prefix, binding, index + 1].join('|'),
            keys,
          };
    };
    return client;
  };
  return { advanceTime: () => {}, client: open(), reopen: open };
};

test.each([
  ['reversed keys', [['flag/b'], ['flag/a']]],
  ['an empty first page', [[], ['flag/a'], ['flag/b']]],
  ['short and empty later pages', [['flag/b'], [], ['flag/a'], []]],
])('cursor conformance accepts %s', async (_name, pages) => {
  let disposed = 0;
  const createSubject = () => ({
    ...scriptedSubject(pages, true),
    dispose: () => {
      disposed += 1;
    },
  });
  await findCase(scopeCase, { createSubject }).check();
  expect(disposed).toBe(2);
  await findCase(reopenCase, { createSubject }).check();
  expect(disposed).toBe(3);
});

test('cursor conformance fails a subject that loses a key', async () => {
  const createSubject = () => scriptedSubject([['flag/a'], []], true);
  await expect(
    findCase(scopeCase, { createSubject }).check()
  ).rejects.toThrow();
});

test('cursor conformance fails a subject that checks only the prefix', async () => {
  let subjects = 0;
  await expect(
    findCase(scopeCase, {
      createSubject: () => {
        subjects += 1;
        return scriptedSubject([['flag/a'], ['flag/b']], false);
      },
    }).check()
  ).rejects.toThrow();
  // The second subject exists only once the prefix check has passed.
  expect(subjects).toBe(2);
});

test('reopen conformance fails a client that owns its cursors', async () => {
  const createSubject = () => ({
    ...scriptedSubject([['flag/a'], ['flag/b']], true),
    reopen: () => createKvMock(),
  });
  await expect(
    findCase(reopenCase, { createSubject }).check()
  ).rejects.toBeInstanceOf(ValidationError);
});
