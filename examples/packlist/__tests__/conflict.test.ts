import { describe, expect, test } from 'bun:test';

import { ConflictError, run } from '@ontrails/core';

import { graph } from '../src/app.js';
import { operatorPermit } from '../src/permit.js';
import { db } from '../src/resources/db.js';

/** A store where another write lands between a trail's read and its write. */
const createContested = async () => {
  if (db.mock === undefined) {
    throw new Error('packlist db resource must declare a mock factory');
  }
  const connection = await db.mock();
  const contest = <TRow extends { id: string }>(table: {
    get(id: string): Promise<TRow | null>;
    upsert(row: TRow): Promise<TRow>;
  }) => ({
    ...table,
    upsert: async (row: TRow) => {
      const current = await table.get(row.id);
      if (current !== null) {
        await table.upsert(current);
      }
      return await table.upsert(row);
    },
  });
  return {
    ...connection,
    gear: contest(connection.gear),
    pack: contest(connection.pack),
    trip: contest(connection.trip),
  };
};

describe('a change that loses to another write', () => {
  test.each([
    [
      'pack.add-gear',
      { gearId: 'gear-bearcan', packId: 'pack-weekend', quantity: 1 },
    ],
    ['pack.remove-gear', { gearId: 'gear-stove', packId: 'pack-weekend' }],
    ['gear.update', { id: 'gear-stove', weightGrams: 250 }],
    ['trip.complete', { id: 'trip-lostcoast' }],
  ])('%s returns the conflict', async (id, input) => {
    const result = await run(graph, id, input, {
      ctx: { permit: operatorPermit },
      resources: { [db.id]: await createContested() },
    });

    expect(result.isErr() && result.error).toBeInstanceOf(ConflictError);
  });
});
