import { describe, expect, test } from 'bun:test';
import {
  CancelledError,
  ConflictError,
  NetworkError,
  Result,
  ValidationError,
} from '@ontrails/core';

import { deriveClientContract } from '../generate.js';
import { compareContract, createClient } from '../index.js';
import type { ClientTransport } from '../index.js';

const contract = deriveClientContract(
  await Bun.file(
    new URL('../../../../examples/junction/trails.lock', import.meta.url)
  ).json()
).unwrap();

const drift = {
  ...contract.manifest,
  entries: { ...contract.manifest.entries, 'event.replay': '0'.repeat(64) },
};

describe('compareContract', () => {
  test('compares app, version, aggregate and individual IDs separately', () => {
    const { manifest } = contract;
    expect(compareContract(manifest, { ...manifest }).status).toBe('match');
    for (const diff of [
      { app: 'other' },
      { version: 6 },
      { topoGraphHash: '0'.repeat(64) },
    ]) {
      expect(compareContract(manifest, { ...manifest, ...diff }).status).toBe(
        'mismatch'
      );
    }
    expect(
      compareContract(
        { ...manifest, entries: { a: '1', b: '2' } },
        { ...manifest, entries: { a: '2', c: '3' } }
      )
    ).toMatchObject({
      changed: ['a'],
      missing: ['b'],
      status: 'mismatch',
      unexpected: ['c'],
    });
  });
});

describe('typed remote calls', () => {
  test('drift, abort, invalid input, inactive or absent IDs never dispatch', async () => {
    let count = 0;
    const transport: ClientTransport = {
      call: () => {
        count += 1;
        return Promise.resolve(Result.ok({}));
      },
      surface: 'http',
    };
    const mismatched = createClient({
      contract,
      serverManifest: drift,
      transport,
    });
    const conflict = await mismatched.call('event.replay', { id: 'evt-1' });
    expect(conflict.isErr() && conflict.error).toBeInstanceOf(ConflictError);
    expect(conflict.isErr() && conflict.error.context).toMatchObject({
      contractMismatch: { changed: ['event.replay'] },
      reason: 'contract_mismatch',
    });
    const client = createClient({ contract, transport });
    const cancelled = await client.call(
      'event.replay',
      { id: 'evt-1' },
      { signal: AbortSignal.abort() }
    );
    expect(cancelled.isErr() && cancelled.error).toBeInstanceOf(CancelledError);
    for (const [id, input] of [
      ['delivery.send', {}],
      ['constructor', {}],
      ['event.replay', {}],
      ['event.replay', { id: 42 }],
      ['event.list', { extra: 'version' }],
      ['event.list', { limit: Number.NaN }],
    ] as const) {
      const result = await client.call(id, input);
      expect(result.isErr() && result.error).toBeInstanceOf(ValidationError);
    }
    const unsupportedVersion = { signal: undefined, version: 1 };
    const versioned = await client.call(
      'event.replay',
      { id: 'evt-1' },
      unsupportedVersion
    );
    expect(versioned.isErr() && versioned.error).toBeInstanceOf(
      ValidationError
    );
    const replay = contract.trails['event.replay'];
    if (!replay) {
      throw new Error('Missing event.replay fixture');
    }
    const unavailable = createClient({
      contract: {
        ...contract,
        trails: {
          one: {
            ...replay,
            http: undefined,
            id: 'one',
          },
        },
      },
      transport,
    });
    const offline = await unavailable.call('one', { id: 'x' });
    expect(offline.isErr()).toBe(true);
    expect(count).toBe(0);
  });

  test.each(['http', 'jsonRpc'] as const)(
    '%s preserves input and checks the response without retrying',
    async (surface) => {
      const seen: unknown[] = [];
      const client = createClient({
        contract,
        transport: {
          call({ input }) {
            seen.push(input);
            if (seen.length === 1) {
              return Promise.resolve(
                Result.ok({ hasMore: false, items: [], total: 0 })
              );
            }
            if (seen.length === 2) {
              return Promise.resolve(Result.ok({ items: [{}] }));
            }
            return Promise.reject(new Error('credential failure'));
          },
          surface,
        },
      });
      const complete = await client.call('delivery.list', { limit: 5 });
      expect(complete.isOk() && complete.value).toEqual({
        hasMore: false,
        items: [],
        total: 0,
      });
      expect(seen).toEqual([{ limit: 5 }]);
      const malformed = await client.call('delivery.list', {});
      expect(malformed.isErr() && malformed.error).toBeInstanceOf(
        ValidationError
      );
      const failed = await client.call('delivery.list', {});
      expect(failed.isErr() && failed.error).toBeInstanceOf(NetworkError);
      expect(seen).toHaveLength(3);
    }
  );
});
