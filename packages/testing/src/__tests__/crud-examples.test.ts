import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { topo } from '@ontrails/core';
import { connectDrizzle } from '@ontrails/drizzle';
import { store } from '@ontrails/store';
import { jsonFile } from '@ontrails/store/jsonfile';
import { crud } from '@ontrails/store/trails';
import { z } from 'zod';

import { testAll } from '../all.js';
import { createCliHarness } from '../harness-cli.js';

const schema = z.object({
  createdAt: z.string(),
  id: z.string(),
  note: z.string().nullable().default(null),
  title: z.string(),
});

const fixtures = [
  { id: 'first', title: 'One' },
  { id: 'second', note: 'Steep', title: 'Two' },
];

const callerIds = store({
  climbs: { fixtures, generated: ['createdAt'], identity: 'id', schema },
});
const generatedIds = store({
  climbs: { fixtures, generated: ['id', 'createdAt'], identity: 'id', schema },
});
const versioned = store({
  climbs: {
    fixtures,
    generated: ['id', 'createdAt'],
    identity: 'id',
    schema,
    versioned: true,
  },
});
const versionedCallerIds = store({
  climbs: {
    fixtures,
    generated: ['createdAt'],
    identity: 'id',
    schema,
    versioned: true,
  },
});

const sqlite = { id: 'climbs.store', url: ':memory:' };
const json = { dir: './unused', id: 'climbs.store' };
const permit = { permit: 'public' } as const;

const trailSets = {
  'JSON, caller IDs': crud(
    callerIds.tables.climbs,
    jsonFile(callerIds, json),
    permit
  ),
  'JSON, generated IDs': crud(
    generatedIds.tables.climbs,
    jsonFile(generatedIds, json),
    permit
  ),
  'JSON, versioned': crud(
    versioned.tables.climbs,
    jsonFile(versioned, json),
    permit
  ),
  'SQLite, caller IDs': crud(
    callerIds.tables.climbs,
    connectDrizzle(callerIds, sqlite),
    permit
  ),
  'SQLite, generated IDs': crud(
    generatedIds.tables.climbs,
    connectDrizzle(generatedIds, sqlite),
    permit
  ),
  'SQLite, versioned': crud(
    versioned.tables.climbs,
    connectDrizzle(versioned, sqlite),
    permit
  ),
  'SQLite, versioned caller IDs': crud(
    versionedCallerIds.tables.climbs,
    connectDrizzle(versionedCallerIds, sqlite),
    permit
  ),
};

const appOf = (trails: (typeof trailSets)[keyof typeof trailSets]) => {
  const [create, read, update, remove, list] = trails;
  const [resource] = create.resources;
  return topo('climbs', { create, list, read, remove, resource, update });
};

describe.each(Object.entries(trailSets))('crud() over %s', (_, trails) => {
  test('every trail has examples from the fixtures', () => {
    for (const trail of trails) {
      expect(trail.examples?.length).toBeGreaterThan(0);
    }
  });

  testAll(appOf(trails));
});

describe('crud() commands', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'crud-commands-'));
  });

  afterEach(() => {
    rmSync(dir, { force: true, recursive: true });
  });

  test('set a nullable field and say what delete did', async () => {
    const climbs = connectDrizzle(callerIds, {
      id: 'climbs.store',
      url: join(dir, 'climbs.sqlite'),
    });
    const cli = createCliHarness({
      graph: appOf(crud(callerIds.tables.climbs, climbs, permit)),
    });

    const created = await cli.run(
      'climbs create --id third --title Three --note Icy'
    );
    expect(created.json).toMatchObject({ id: 'third', note: 'Icy' });
    const found = await cli.run('climbs list --note Icy');
    expect(found.json).toHaveLength(1);

    const cleared = await cli.run(
      `climbs update third --input-json {"note":null}`
    );
    expect(cleared.json).toMatchObject({ id: 'third', note: null });

    await cli.run('climbs update third --note Icy');
    const clearedInline = await cli.run('climbs update third {"note":null}');
    expect(clearedInline.json).toMatchObject({ id: 'third', note: null });

    const removed = await cli.run('climbs delete third');
    expect(removed.json).toEqual({ deleted: true });
    const again = await cli.run('climbs delete third');
    expect(again.exitCode).toBe(0);
    expect(again.json).toEqual({ deleted: false });
  });
});
