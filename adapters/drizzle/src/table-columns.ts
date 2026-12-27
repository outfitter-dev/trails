import type { Database } from 'bun:sqlite';

import { ValidationError } from '@ontrails/core';
import type { AnyStoreTable } from '@ontrails/store';

import { quoteIdentifier } from './fields.js';

/** SQLite compares column names without regard to case. */
const columnKey = (name: string): string => name.toLowerCase();

/**
 * The fields of a table that its SQLite table has no column for, or undefined
 * when the SQLite table does not exist.
 */
export const missingColumns = (
  client: Database,
  table: AnyStoreTable
): readonly string[] | undefined => {
  // The statement, not the `pragma_table_xinfo()` function: a table may have
  // that name, and SQLite would then read the table.
  const statement = client.prepare<{ name: string }, []>(
    `PRAGMA table_xinfo(${quoteIdentifier(table.name)})`
  );
  const columns = statement.all();
  statement.finalize();
  if (columns.length === 0) {
    return undefined;
  }
  const present = new Set(columns.map(({ name }) => columnKey(name)));
  return Object.keys(table.schema.shape).filter(
    (field) => !present.has(columnKey(field))
  );
};

const assertColumns = (client: Database, table: AnyStoreTable): void => {
  const missing = missingColumns(client, table);
  if (missing === undefined) {
    throw new ValidationError(
      `Store table "${table.name}" does not exist in the database.`
    );
  }
  if (missing.length > 0) {
    throw new ValidationError(
      `Store table "${table.name}" exists without a column for: ${missing.join(', ')}. The Drizzle store never alters an existing table. Add the missing columns, then try again.`
    );
  }
};

/**
 * Build a check that a table has a column for every field.
 *
 * SQLite reads a quoted name that matches no column as text, so without the
 * check a query would return the column's own name as its value. The check
 * looks at the columns again only after the database's schema changed, also
 * when another connection changed it.
 */
export const createColumnCheck = (
  client: Database,
  table: AnyStoreTable
): (() => void) => {
  const schemaVersion = client.query<{ schema_version: number }, []>(
    'PRAGMA schema_version'
  );
  let checked: number | undefined;

  return () => {
    const current = schemaVersion.get()?.schema_version;
    if (current !== undefined && current === checked) {
      return;
    }
    assertColumns(client, table);
    checked = current;
  };
};
