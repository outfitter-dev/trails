import { InternalError, ValidationError } from '@ontrails/core';
import { versionFieldName } from '@ontrails/store';
import type {
  AnyStoreTable,
  EntityOf,
  ReadOnlyStoreTableAccessor,
  StoreIdentifierOf,
  StoreTableAccessor,
} from '@ontrails/store';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { z } from 'zod';

import {
  applyGeneratedInsertFields,
  applyGeneratedUpdateFields,
  expectedVersionFromInput,
  isVersionManagedField,
  normalizeWriteInput,
  parseEntity,
  requireUpdateFields,
  suppliedFields,
  versionConflictError,
  versionFromEntity,
} from '../entities.js';
import type { GenerateIdentity } from '../entities.js';
import { deriveFieldSpec, quoteIdentifier } from '../fields.js';
import { isUniqueViolation, mapPostgresError } from './errors.js';
import { isCountedKey } from './schema.js';
import type { PostgresDatabase } from './types.js';

type Row = Record<string, unknown>;

/** How often a write starts over after another connection's write came first. */
const MAX_WRITE_ATTEMPTS = 8;

/** What an accessor needs to reach its table. */
export interface TableSource<TTable extends AnyStoreTable> {
  readonly definition: TTable;
  /** The database, connected and set up on the first call. */
  readonly open: () => Promise<PostgresDatabase>;
  readonly table: PgTable;
}

const columnOf = (table: PgTable, field: string): AnyPgColumn =>
  (table as unknown as Record<string, AnyPgColumn>)[field] as AnyPgColumn;

/** Fields that hold NULL when the caller left them out, not a `null` value. */
const omittedFields = (table: AnyStoreTable): readonly string[] =>
  Object.entries(table.schema.shape)
    .filter(([field, schema]) => {
      const spec = deriveFieldSpec(field, schema as z.ZodType);
      return spec.optional && !spec.nullable;
    })
    .map(([field]) => field);

const readerOf = <TTable extends AnyStoreTable>(
  table: TTable
): ((row: Row) => EntityOf<TTable>) => {
  const omitted = new Set(omittedFields(table));
  return (row) =>
    parseEntity(
      table,
      Object.fromEntries(
        Object.entries(row).filter(
          ([field, value]) => value !== null || !omitted.has(field)
        )
      )
    );
};

const filterConditions = (
  table: PgTable,
  filters: Readonly<Row> | undefined
): readonly SQL[] =>
  Object.entries(filters ?? {})
    .filter(([, value]) => value !== undefined)
    .map(([field, value]) =>
      value === null
        ? isNull(columnOf(table, field))
        : eq(columnOf(table, field), value)
    );

/** Run one call, and report its failure as a Trails error. */
const reportErrors = async <T>(
  tableName: string,
  run: () => Promise<T>
): Promise<T> => {
  try {
    return await run();
  } catch (error) {
    throw mapPostgresError(tableName, error);
  }
};

/** The typed read methods of one table. */
export const createReadOnlyAccessor = <TTable extends AnyStoreTable>({
  definition,
  open,
  table,
}: TableSource<TTable>): ReadOnlyStoreTableAccessor<TTable> => {
  const key = columnOf(table, definition.primaryKey);
  const read = readerOf(definition);

  return Object.freeze({
    get: (id) =>
      reportErrors(definition.name, async () => {
        const db = await open();
        const [row] = await db.select().from(table).where(eq(key, id));
        return row === undefined ? null : read(row);
      }),
    list: (filters, options) =>
      reportErrors(definition.name, async () => {
        const db = await open();
        // Postgres promises no order without one, so pages would overlap.
        const query = db
          .select()
          .from(table)
          .where(and(...filterConditions(table, filters as Row | undefined)))
          .orderBy(asc(key))
          .$dynamic();
        if (options?.limit !== undefined) {
          query.limit(options.limit);
        }
        if (options?.offset !== undefined) {
          query.offset(options.offset);
        }
        const rows = await query;
        return rows.map(read);
      }),
  } satisfies ReadOnlyStoreTableAccessor<TTable>);
};

/**
 * Move a counted key past the highest one in use. A row written with a key of
 * its own does not move the counter, and never moves it back.
 */
export const advanceCountedKey = async (
  db: PostgresDatabase,
  definition: AnyStoreTable,
  table: PgTable
): Promise<void> => {
  const sequence = sql`pg_get_serial_sequence(${quoteIdentifier(definition.name)}, ${definition.primaryKey})::regclass`;
  await db.execute(
    sql`SELECT setval(${sequence}, GREATEST((SELECT max(${columnOf(table, definition.primaryKey)}) FROM ${table}), pg_sequence_last_value(${sequence})))`
  );
};

/** The typed read and write methods of one table. */
export const createWritableAccessor = <TTable extends AnyStoreTable>(
  source: TableSource<TTable>,
  generateIdentity: GenerateIdentity
): StoreTableAccessor<TTable> => {
  type Identifier = StoreIdentifierOf<TTable>;
  const { definition, open, table } = source;
  const key = columnOf(table, definition.primaryKey);
  const read = readerOf(definition);
  const reads = createReadOnlyAccessor(source);
  const versionColumn = definition.versioned
    ? columnOf(table, versionFieldName)
    : undefined;

  const insertValues = (input: Row): Row =>
    applyGeneratedInsertFields(definition, input, generateIdentity);

  const insertRow = async (
    input: Row,
    attempt = 1
  ): Promise<EntityOf<TTable>> => {
    const db = await open();
    try {
      const [row] = await db
        .insert(table)
        .values(insertValues(input))
        .returning();
      return read(row as Row);
    } catch (error) {
      const canCountAgain =
        attempt < MAX_WRITE_ATTEMPTS &&
        input[definition.primaryKey] === undefined &&
        isCountedKey(definition) &&
        isUniqueViolation(error);
      if (!canCountAgain) {
        throw error;
      }
      await advanceCountedKey(db, definition, table);
      return await insertRow(input, attempt + 1);
    }
  };

  /** Insert a row, or return null when its key is taken. */
  const insertIfMissing = async (
    input: Row
  ): Promise<EntityOf<TTable> | null> => {
    const db = await open();
    const [row] = await db
      .insert(table)
      .values(insertValues(input))
      .onConflictDoNothing({ target: key })
      .returning();
    return row === undefined ? null : read(row as Row);
  };

  const conflict = async (
    id: Identifier,
    expectedVersion: number
  ): Promise<Error> => {
    const existing = await reads.get(id);
    return versionConflictError(
      definition.name,
      id as string | number,
      expectedVersion,
      existing === null ? null : versionFromEntity(definition, existing)
    );
  };

  /** Update a row in one statement, or return null when there is none. */
  const updateRow = async (
    id: Identifier,
    input: Row,
    expectedVersion?: number
  ): Promise<EntityOf<TTable> | null> => {
    const db = await open();
    const [row] = await db
      .update(table)
      .set({
        ...applyGeneratedUpdateFields(definition, input),
        ...(versionColumn === undefined
          ? {}
          : { [versionFieldName]: sql`${versionColumn} + 1` }),
      })
      .where(
        and(
          eq(key, id),
          versionColumn === undefined || expectedVersion === undefined
            ? undefined
            : eq(versionColumn, expectedVersion)
        )
      )
      .returning();
    if (row !== undefined) {
      return read(row as Row);
    }
    if (expectedVersion !== undefined) {
      throw await conflict(id, expectedVersion);
    }
    return null;
  };

  /** Only the caller's own fields. Parsing also fills schema defaults. */
  const patchFromUpsert = (parsed: Row, supplied: Row): Row =>
    Object.fromEntries(
      Object.entries(suppliedFields(parsed, supplied)).filter(
        ([field]) =>
          field !== definition.identity &&
          !isVersionManagedField(definition, field)
      )
    );

  const upsertRow = async (
    parsed: Row,
    supplied: Row
  ): Promise<EntityOf<TTable>> => {
    const id = parsed[definition.identity] as Identifier | undefined;
    const expectedVersion = definition.versioned
      ? expectedVersionFromInput(parsed)
      : undefined;
    if (id === undefined) {
      if (expectedVersion !== undefined) {
        throw new ValidationError(
          `Store table "${definition.name}" cannot accept an expected version without an identity during upsert.`
        );
      }
      return await insertRow(parsed);
    }

    const patch = patchFromUpsert(parsed, supplied);
    // A versioned row counts every write, also one that sets no field.
    const writes = Object.keys(patch).length > 0 || definition.versioned;
    for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt += 1) {
      const written =
        (writes
          ? await updateRow(id, patch, expectedVersion)
          : await reads.get(id)) ?? (await insertIfMissing(parsed));
      if (written !== null) {
        return written;
      }
    }
    throw new InternalError(
      `Drizzle store could not commit an upsert to table "${definition.name}" after repeated concurrent writes`
    );
  };

  return Object.freeze({
    ...reads,
    insert: (input) =>
      reportErrors(definition.name, () =>
        insertRow(definition.insertSchema.parse(input) as Row)
      ),
    remove: (id) =>
      reportErrors(definition.name, async () => {
        const db = await open();
        const deleted = await db
          .delete(table)
          .where(eq(key, id))
          .returning({ id: key });
        return { deleted: deleted.length > 0 };
      }),
    update: (id, input) =>
      reportErrors(definition.name, async () => {
        const parsed = definition.updateSchema.parse(input) as Row;
        return await updateRow(
          id,
          requireUpdateFields(
            definition.name,
            suppliedFields(parsed, input as Row)
          )
        );
      }),
    upsert: (input) =>
      reportErrors(definition.name, () =>
        upsertRow(
          normalizeWriteInput(definition.fixtureSchema.parse(input) as Row),
          input as Row
        )
      ),
  } satisfies StoreTableAccessor<TTable>);
};
