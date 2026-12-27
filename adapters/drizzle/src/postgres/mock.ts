import {
  AlreadyExistsError,
  InternalError,
  isTrailsError,
  ValidationError,
} from '@ontrails/core';
import { versionFieldName } from '@ontrails/store';
import type {
  AnyStoreDefinition,
  AnyStoreTable,
  EntityOf,
  StoreMockSeed,
  StoreTableAccessor,
} from '@ontrails/store';
import { isDeepStrictEqual } from 'node:util';

import {
  applyGeneratedInsertFields,
  applyGeneratedUpdateFields,
  cloneValue,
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
import { definedTables } from '../fields.js';
import { collectFixtures, topologicalTableOrder } from '../seeds.js';
import { mapPostgresError } from './errors.js';
import { isCountedKey } from './schema.js';

type Row = Record<string, unknown>;
type TableRows = Map<string | number, Row>;

/** The rows of every table, held in memory for one mock. */
type MemoryRows = ReadonlyMap<string, TableRows>;

/** Store keys are text or numbers. The types say so one table at a time. */
const keyOf = (id: unknown): string | number => id as string | number;

const compareKeys = (left: string | number, right: string | number): number => {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
};

const matches = (row: Row, filters: Row | undefined): boolean =>
  Object.entries(filters ?? {}).every(
    ([field, value]) =>
      value === undefined || isDeepStrictEqual(row[field] ?? null, value)
  );

const rowsOf = (all: MemoryRows, tableName: string): TableRows =>
  all.get(tableName) ?? new Map();

const foreignKeyError = (tableName: string): ValidationError =>
  new ValidationError(
    `Drizzle store write to table "${tableName}" violated a foreign key constraint`
  );

const assertReferencesExist = (
  all: MemoryRows,
  table: AnyStoreTable,
  row: Row
): void => {
  for (const [field, target] of Object.entries(table.references)) {
    const id = row[field] as string | number | null | undefined;
    const pointsAtItself =
      target === table.name && id === row[table.primaryKey];
    if (
      target !== undefined &&
      id !== undefined &&
      id !== null &&
      !pointsAtItself &&
      !rowsOf(all, target).has(id)
    ) {
      throw foreignKeyError(table.name);
    }
  }
};

const assertUnreferenced = (
  all: MemoryRows,
  definition: AnyStoreDefinition,
  table: AnyStoreTable,
  id: string | number
): void => {
  for (const other of definedTables(definition)) {
    for (const [field, target] of Object.entries(other.references)) {
      const isReferenced =
        target === table.name &&
        [...rowsOf(all, other.name)].some(
          ([key, row]) =>
            row[field] === id && !(other.name === table.name && key === id)
        );
      if (isReferenced) {
        throw foreignKeyError(table.name);
      }
    }
  }
};

const nextCountedKey = (rows: TableRows): number =>
  Math.max(0, ...[...rows.keys()].map(Number)) + 1;

const saveRow = <TTable extends AnyStoreTable>(
  all: MemoryRows,
  table: TTable,
  row: Row
): EntityOf<TTable> => {
  const entity = parseEntity(table, cloneValue(row));
  assertReferencesExist(all, table, row);
  rowsOf(all, table.name).set(keyOf(row[table.primaryKey]), cloneValue(row));
  return entity;
};

const insertMemoryRow = <TTable extends AnyStoreTable>(
  all: MemoryRows,
  table: TTable,
  input: Row,
  generateIdentity: GenerateIdentity
): EntityOf<TTable> => {
  const rows = rowsOf(all, table.name);
  const row = applyGeneratedInsertFields(table, input, generateIdentity);
  if (row[table.primaryKey] === undefined && isCountedKey(table)) {
    row[table.primaryKey] = nextCountedKey(rows);
  }
  if (rows.has(keyOf(row[table.primaryKey]))) {
    throw new AlreadyExistsError(
      `Drizzle store write to table "${table.name}" violated a uniqueness constraint`
    );
  }
  return saveRow(all, table, row);
};

const createMemoryAccessor = <TTable extends AnyStoreTable>(
  all: MemoryRows,
  definition: AnyStoreDefinition,
  table: TTable,
  generateIdentity: GenerateIdentity
): StoreTableAccessor<TTable> => {
  const rows = rowsOf(all, table.name);

  const insertRow = (input: Row): EntityOf<TTable> =>
    insertMemoryRow(all, table, input, generateIdentity);

  const updateRow = (
    id: string | number,
    input: Row
  ): EntityOf<TTable> | null => {
    const existing = rows.get(id);
    if (existing === undefined) {
      return null;
    }
    return saveRow(all, table, {
      ...existing,
      ...applyGeneratedUpdateFields(table, input),
      ...(table.versioned
        ? { [versionFieldName]: Number(existing[versionFieldName]) + 1 }
        : {}),
    });
  };

  const assertVersion = (
    id: string | number,
    expectedVersion: number | undefined
  ): void => {
    if (expectedVersion === undefined) {
      return;
    }
    const existing = rows.get(id);
    const actual =
      existing === undefined
        ? null
        : versionFromEntity(table, parseEntity(table, cloneValue(existing)));
    if (actual !== expectedVersion) {
      throw versionConflictError(table.name, id, expectedVersion, actual);
    }
  };

  const upsertRow = (parsed: Row, supplied: Row): EntityOf<TTable> => {
    const expectedVersion = table.versioned
      ? expectedVersionFromInput(parsed)
      : undefined;
    if (parsed[table.identity] === undefined) {
      if (expectedVersion !== undefined) {
        throw new ValidationError(
          `Store table "${table.name}" cannot accept an expected version without an identity during upsert.`
        );
      }
      return insertRow(parsed);
    }
    const id = keyOf(parsed[table.identity]);
    assertVersion(id, expectedVersion);
    const existing = rows.get(id);
    if (existing === undefined) {
      return insertRow(parsed);
    }
    const patch = Object.fromEntries(
      Object.entries(suppliedFields(parsed, supplied)).filter(
        ([field]) =>
          field !== table.identity && !isVersionManagedField(table, field)
      )
    );
    return Object.keys(patch).length === 0 && !table.versioned
      ? parseEntity(table, cloneValue(existing))
      : (updateRow(id, patch) ?? insertRow(parsed));
  };

  /** Settle later, as a database does, and fail with the same errors. */
  const call = async <T>(run: () => T): Promise<T> => {
    await Promise.resolve();
    try {
      return run();
    } catch (error) {
      throw isTrailsError(error) ? error : mapPostgresError(table.name, error);
    }
  };

  return Object.freeze({
    get: (id) =>
      call(() => {
        const row = rows.get(keyOf(id));
        return row === undefined ? null : parseEntity(table, cloneValue(row));
      }),
    insert: (input) =>
      call(() => insertRow(table.insertSchema.parse(input) as Row)),
    list: (filters, options) =>
      call(() => {
        const found = [...rows]
          .filter(([, row]) => matches(row, filters as Row | undefined))
          .toSorted(([left], [right]) => compareKeys(left, right))
          .map(([, row]) => parseEntity(table, cloneValue(row)));
        const offset = options?.offset ?? 0;
        return found.slice(
          offset,
          options?.limit === undefined ? undefined : offset + options.limit
        );
      }),
    remove: (id) =>
      call(() => {
        const key = keyOf(id);
        if (rows.has(key)) {
          assertUnreferenced(all, definition, table, key);
        }
        return { deleted: rows.delete(key) };
      }),
    update: (id, input) =>
      call(() =>
        updateRow(
          keyOf(id),
          requireUpdateFields(
            table.name,
            suppliedFields(table.updateSchema.parse(input) as Row, input as Row)
          )
        )
      ),
    upsert: (input) =>
      call(() =>
        upsertRow(
          normalizeWriteInput(table.fixtureSchema.parse(input) as Row),
          input as Row
        )
      ),
  } satisfies StoreTableAccessor<TTable>);
};

/** The mock has no database for a hand-written query to run on. */
export const refuseMockQuery = (): Promise<never> =>
  Promise.reject(
    new InternalError(
      'The Postgres store mock keeps rows in memory, so query() needs a real database. Test this trail with a store connected to Postgres.'
    )
  );

/** Table accessors over memory, seeded from `mockSeed` or table fixtures. */
export const createMemoryAccessors = <TStore extends AnyStoreDefinition>(
  definition: TStore,
  seed: StoreMockSeed<TStore> | undefined,
  generateIdentity: GenerateIdentity
): ReadonlyMap<string, StoreTableAccessor<AnyStoreTable>> => {
  const all: MemoryRows = new Map(
    definition.tableNames.map((name) => [name, new Map()])
  );
  const accessors = new Map(
    definedTables(definition).map((table) => [
      table.name,
      createMemoryAccessor(all, definition, table, generateIdentity),
    ])
  );
  const fixtures = collectFixtures(definition, seed);
  for (const tableName of topologicalTableOrder(definition)) {
    const table = definition.tables[tableName];
    if (table === undefined) {
      continue;
    }
    for (const row of fixtures.get(tableName) ?? []) {
      insertMemoryRow(all, table, row as Row, generateIdentity);
    }
  }
  return accessors;
};
