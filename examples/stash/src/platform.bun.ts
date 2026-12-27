/**
 * What stash runs on under Bun: a SQLite store that also holds the contents of
 * every file. Workers load `platform.workerd.ts` in its place.
 *
 * `db.from(ctx)` hands trails a typed connection whose write methods fire the
 * store's scoped table signals through the trail context. The mock path seeds
 * the deterministic fixtures so `testAll(graph)` and trail examples run with
 * zero configuration; the runtime path seeds the same fixtures so the README
 * quickstart finds data on a fresh boot.
 *
 * Set `STASH_DB_PATH` to persist between CLI invocations; the default is an
 * in-memory database per process.
 */

import { Database } from 'bun:sqlite';
import { existsSync, statSync } from 'node:fs';

import { connectDrizzle } from '@ontrails/drizzle';

import { seedTables } from './fixtures.js';
import { stashStoreDefinition } from './store.js';

const cloneSeed = () => ({
  revisions: seedTables.revisions.map((row) => ({
    ...row,
    files: row.files.map((file) => ({ ...file })),
  })),
  searchEntries: seedTables.searchEntries.map((row) => ({ ...row })),
  snippets: seedTables.snippets.map((row) => ({ ...row })),
  stars: seedTables.stars.map((row) => ({ ...row })),
  tokens: seedTables.tokens.map((row) => ({ ...row, scopes: [...row.scopes] })),
  users: seedTables.users.map((row) => ({ ...row })),
});

const SEED_SENTINEL_QUERIES: readonly Readonly<{
  query: string;
  table: string;
}>[] = [
  { query: 'SELECT 1 FROM users LIMIT 1', table: 'users' },
  { query: 'SELECT 1 FROM tokens LIMIT 1', table: 'tokens' },
  { query: 'SELECT 1 FROM snippets LIMIT 1', table: 'snippets' },
];

const isSeededStashDb = (url: string): boolean => {
  if (url === ':memory:' || !existsSync(url)) {
    return false;
  }
  try {
    if (statSync(url).size === 0) {
      return false;
    }
    const probe = new Database(url, { readonly: true });
    try {
      for (const sentinel of SEED_SENTINEL_QUERIES) {
        const tableExists = probe
          .query(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?"
          )
          .get(sentinel.table);
        if (
          tableExists !== null &&
          probe.query(sentinel.query).get() !== null
        ) {
          return true;
        }
      }
      return false;
    } finally {
      probe.close();
    }
  } catch {
    return true;
  }
};

const buildDbResource = (url: string, seeded: boolean) =>
  connectDrizzle(stashStoreDefinition, {
    description:
      'SQLite snippet store: snippets, revisions, stars, users, tokens, and the derived search index.',
    id: 'stash.db',
    mockSeed: cloneSeed(),
    ...(seeded ? { seed: cloneSeed() } : {}),
    url,
  });

const baseDb = buildDbResource(
  process.env['STASH_DB_PATH'] ?? ':memory:',
  true
);

// Reopening an existing persistent STASH_DB_PATH must skip fixture insertion
// so persisted rows, minted tokens, and revocations remain intact.
export const db: typeof baseDb = Object.freeze({
  ...baseDb,
  create: (ctx: Parameters<(typeof baseDb)['create']>[0]) => {
    const url =
      ctx.env?.['STASH_DB_PATH'] ?? process.env['STASH_DB_PATH'] ?? ':memory:';
    return buildDbResource(url, !isSeededStashDb(url)).create(ctx);
  },
});

/** An open SQLite store. It also has `query`, which D1 does not. */
export type SqliteConnection = ReturnType<(typeof db)['from']>;

/** File contents stay in the revision row. */
export const keepsFilesInRows = true;

/**
 * Construct a freshly seeded in-memory connection for tests.
 *
 * Each call returns independent state, so per-test resource factories never
 * leak writes across tests.
 */
export const createMockDb = () => {
  const bound = connectDrizzle(stashStoreDefinition, {
    id: 'stash.db',
    mockSeed: cloneSeed(),
    url: ':memory:',
  });
  if (bound.mock === undefined) {
    throw new Error('stash db resource requires a mock factory');
  }
  const created = bound.mock();
  if (created instanceof Promise) {
    throw new TypeError('stash db mock must resolve synchronously');
  }
  return created;
};
