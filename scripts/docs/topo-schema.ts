import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openReadTrailsDb, topo } from '@ontrails/core';
import { createTopoSnapshot } from '@ontrails/topography';
import { z } from 'zod';

/** Names the owner and the command above each generated SQL block. */
export const TOPO_SCHEMA_NOTE =
  '<!-- GENERATED from the store `createTopoSnapshot()` builds: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->';

const tableRowSchema = z.object({ name: z.string(), sql: z.string() });

/** Undo the indentation the statement had where the package declares it. */
const dedent = (sql: string): string => {
  const indent = /\n( *)\)$/u.exec(sql)?.[1] ?? '';
  return sql.replaceAll(`\n${indent}`, '\n');
};

/**
 * Create a topo store in a temporary directory and read back the SQL SQLite
 * recorded for each table, so the docs show the schema the package builds.
 */
export const readTopoTables = (): ReadonlyMap<string, string> => {
  const directory = mkdtempSync(join(tmpdir(), 'trails-topo-schema-'));
  // An explicit path keeps the store out of the user's Trails state home.
  const path = join(directory, 'trails.db');
  try {
    createTopoSnapshot(topo('schema-reference', {}), { path }).unwrap();
    const db = openReadTrailsDb({ path });
    try {
      const rows = tableRowSchema
        .array()
        .parse(
          db
            .query(
              "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name LIKE 'topo\\_%' ESCAPE '\\' ORDER BY name"
            )
            .all()
        );
      return new Map(rows.map(({ name, sql }) => [name, dedent(sql)]));
    } finally {
      db.close();
    }
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
};
