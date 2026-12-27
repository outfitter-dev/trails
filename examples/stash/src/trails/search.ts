/**
 * Signal-driven search.
 *
 * `search.index` is the reactive consumer: it lists `snippet.created` and
 * `snippet.updated` in its `on:` array, so every create, fork, update, and
 * delete re-derives that snippet's rows in the `searchEntries` table. Secret
 * snippets are never indexed — search cannot leak what reads cannot see.
 * `search.reindex` is the admin-permit full rebuild over the same tokenizer.
 */

import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

import { db } from '../resources/db.js';
import type { StashConnection } from '../resources/db.js';
import { files as fileStorage, readFiles } from '../resources/files.js';
import type { FileStorage } from '../resources/files.js';
import { deriveSearchTerms, tokenizeQuery } from '../search/terms.js';
import { snippetCreated, snippetUpdated } from '../signals/snippet-signals.js';
import type { SearchEntry, SnippetRow } from '../store.js';
import {
  isVisibleTo,
  latestRevisionFor,
  snippetSummarySchema,
  starCountFor,
  toSnippetSummary,
  viewerId,
} from './shared.js';

/** Remove entries, except the first one for each term that should stay. */
const removeStale = async (
  conn: StashConnection,
  entries: readonly SearchEntry[],
  terms: readonly string[]
): Promise<void> => {
  const kept = new Set(terms);
  for (const { id, term } of entries) {
    if (!kept.delete(term)) {
      await conn.searchEntries.remove(id);
    }
  }
};

/**
 * Bring the entries of one snippet up to date. Only what differs is written,
 * so when this stops halfway, running it again does just the rest.
 */
const indexSnippet = async (
  conn: StashConnection,
  storage: FileStorage,
  snippet: SnippetRow | null,
  entries: readonly SearchEntry[]
): Promise<Result<{ indexed: boolean; terms: number }, Error>> => {
  if (snippet === null || snippet.visibility !== 'public') {
    await removeStale(conn, entries, []);
    return Result.ok({ indexed: false, terms: 0 });
  }
  const latest = await latestRevisionFor(conn, snippet.id);
  const files = await readFiles(storage, latest?.files ?? []);
  if (files.isErr()) {
    return files;
  }
  const terms = deriveSearchTerms(snippet.description, files.value);
  const present = new Set(entries.map(({ term }) => term));
  for (const term of terms) {
    if (!present.has(term)) {
      await conn.searchEntries.insert({ snippetId: snippet.id, term });
    }
  }
  await removeStale(conn, entries, terms);
  return Result.ok({ indexed: true, terms: terms.length });
};

// ---------------------------------------------------------------------------
// search.index
// ---------------------------------------------------------------------------

export const index = trail('search.index', {
  description:
    'Re-derive the search index rows for one snippet; deletes and secret snippets deindex',
  examples: [
    {
      description: 'Reindex a seeded public snippet',
      input: { snippetId: 'snip_hello' },
      name: 'Index a snippet',
    },
  ],
  implementation: async (input, ctx) => {
    const conn = db.from(ctx);
    const outcome = await indexSnippet(
      conn,
      fileStorage.from(ctx),
      await conn.snippets.get(input.snippetId),
      await conn.searchEntries.list({ snippetId: input.snippetId })
    );
    return outcome.isErr()
      ? outcome
      : Result.ok({ snippetId: input.snippetId, ...outcome.value });
  },
  input: z.object({
    snippetId: z.string().describe('Snippet id to (re)index'),
  }),
  intent: 'write',
  on: [snippetCreated, snippetUpdated],
  output: z.object({
    indexed: z.boolean(),
    snippetId: z.string(),
    terms: z.number().int(),
  }),
  permit: { scopes: [] },
  resources: [db, fileStorage],
  visibility: 'internal',
});

// ---------------------------------------------------------------------------
// search.query
// ---------------------------------------------------------------------------

export const query = trail('search.query', {
  description: 'Search public snippets by keyword over the derived index',
  examples: [
    {
      description: 'Find a snippet by a word in its description',
      expected: {
        query: 'greet',
        results: [
          {
            createdAt: '2026-01-01T00:00:00.000Z',
            description: 'Greet the trail crew from TypeScript',
            forkOf: null,
            id: 'snip_hello',
            ownerId: 'usr_alice',
            starCount: 1,
            updatedAt: '2026-01-01T00:00:00.000Z',
            version: 1,
            visibility: 'public',
          },
        ],
        total: 1,
      },
      input: { limit: 10, query: 'greet' },
      name: 'Search finds a match',
    },
    {
      description: 'Queries with no matches return an empty result set',
      expected: { query: 'zebra', results: [], total: 0 },
      input: { limit: 10, query: 'zebra' },
      name: 'Search finds nothing',
    },
  ],
  implementation: async (input, ctx) => {
    const conn = db.from(ctx);
    const tokens = tokenizeQuery(input.query);
    if (tokens.length === 0) {
      return Result.ok({ query: input.query, results: [], total: 0 });
    }
    let matched: Set<string> | null = null;
    for (const token of tokens) {
      const rows = await conn.searchEntries.list({ term: token });
      const ids = new Set(rows.map((row) => row.snippetId));
      if (matched === null) {
        matched = ids;
        continue;
      }
      const previous: readonly string[] = [...matched];
      matched = new Set(previous.filter((id) => ids.has(id)));
    }
    if (matched === null || matched.size === 0) {
      return Result.ok({ query: input.query, results: [], total: 0 });
    }
    // One read for all snippets, and stars only for the ones shown. On Workers
    // every read counts against the limit for a request.
    const ids: ReadonlySet<string> = matched;
    const viewer = viewerId(ctx);
    const snippets = await conn.snippets.list();
    const visible = snippets
      .filter((row) => ids.has(row.id) && isVisibleTo(row, viewer))
      .toSorted((a, b) => (a.id < b.id ? -1 : 1));
    const results = await Promise.all(
      visible
        .slice(0, input.limit)
        .map(async (row) =>
          toSnippetSummary(row, await starCountFor(conn, row.id))
        )
    );
    return Result.ok({ query: input.query, results, total: visible.length });
  },
  input: z.object({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(50)
      .default(10)
      .describe('Maximum results'),
    query: z.string().min(1).describe('Search terms (AND across words)'),
  }),
  intent: 'read',
  output: z.object({
    query: z.string(),
    results: z.array(snippetSummarySchema),
    total: z.number().int(),
  }),
  resources: [db],
});

// ---------------------------------------------------------------------------
// search.reindex
// ---------------------------------------------------------------------------

export const reindex = trail('search.reindex', {
  description:
    'Rebuild the entire search index from scratch; requires the search:admin scope',
  examples: [
    {
      description: 'Full rebuild over every public snippet',
      input: {},
      name: 'Reindex everything',
    },
  ],
  implementation: async (_input, ctx) => {
    const conn = db.from(ctx);
    const storage = fileStorage.from(ctx);
    const [entries, snippets] = await Promise.all([
      conn.searchEntries.list(),
      conn.snippets.list(),
    ]);
    const bySnippet = Map.groupBy(entries, ({ snippetId }) => snippetId);
    const known = new Set(snippets.map(({ id }) => id));
    const orphans = entries.filter(({ snippetId }) => !known.has(snippetId));
    await removeStale(conn, orphans, []);
    let indexed = 0;
    let terms = 0;
    for (const snippet of snippets) {
      const outcome = await indexSnippet(
        conn,
        storage,
        snippet,
        bySnippet.get(snippet.id) ?? []
      );
      if (outcome.isErr()) {
        return outcome;
      }
      if (outcome.value.indexed) {
        indexed += 1;
        terms += outcome.value.terms;
      }
    }
    return Result.ok({ snippets: indexed, terms });
  },
  input: z.object({}),
  intent: 'write',
  output: z.object({
    snippets: z.number().int(),
    terms: z.number().int(),
  }),
  permit: { scopes: ['search:admin'] },
  resources: [db, fileStorage],
});
