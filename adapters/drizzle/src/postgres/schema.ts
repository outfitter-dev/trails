import { ValidationError } from '@ontrails/core';
import type { AnyStoreDefinition, AnyStoreTable } from '@ontrails/store';
import {
  bigint,
  boolean,
  customType,
  doublePrecision,
  index,
  jsonb,
  pgTable,
  text,
} from 'drizzle-orm/pg-core';
import type {
  AnyPgColumn,
  AnyPgTable,
  PgColumnBuilderBase,
} from 'drizzle-orm/pg-core';
import type { z } from 'zod';

import {
  assertTabularStoreKind,
  createIndexStatements,
  definedTables,
  deriveFieldSpec,
  indexName,
  quoteIdentifier,
  referenceSql,
  resolveReferencedTable,
  toSqlDefault,
} from '../fields.js';
import type { StoreFieldSpec } from '../fields.js';
import { topologicalTableOrder } from '../seeds.js';
import type { PostgresStoreSchema } from './types.js';

/** Postgres cuts a longer name short, so two names could become one. */
const MAX_IDENTIFIER_BYTES = 63;

const TIMESTAMP_RE =
  /^(?<date>\d{4}-\d\d-\d\d) (?<time>[\d:.]+)(?<sign>[+-])(?<hours>\d\d)(?::(?<minutes>\d\d))?(?::(?<seconds>\d\d))?$/;

/**
 * Read a `timestamptz` as Postgres prints it, in the session's time zone.
 * `Date.parse` takes year 0044 for 2044, and offsets with seconds not at all.
 */
export const parseTimestamp = (value: string): Date => {
  const parts = TIMESTAMP_RE.exec(value)?.groups;
  if (parts === undefined) {
    return new Date(Number.NaN);
  }
  const offsetSeconds =
    Number(parts['hours']) * 3600 +
    Number(parts['minutes'] ?? 0) * 60 +
    Number(parts['seconds'] ?? 0);
  return new Date(
    Date.parse(`${parts['date']}T${parts['time']}Z`) -
      (parts['sign'] === '-' ? -1000 : 1000) * offsetSeconds
  );
};

const timestamp = customType<{ data: Date; driverData: string }>({
  dataType: () => 'timestamp (3) with time zone',
  fromDriver: parseTimestamp,
  toDriver: (value) => value.toISOString(),
});

interface PostgresColumnBuilder {
  default(value: unknown): PostgresColumnBuilder;
  generatedByDefaultAsIdentity(): PostgresColumnBuilder;
  notNull(): PostgresColumnBuilder;
  primaryKey(): PostgresColumnBuilder;
  references(
    ref: () => AnyPgColumn,
    actions: { readonly onDelete: 'restrict'; readonly onUpdate: 'cascade' }
  ): PostgresColumnBuilder;
}

/**
 * `integer` holds 32 bits, too few for a time in milliseconds, so whole
 * numbers are `bigint`. `jsonb` can be compared, which a filter needs.
 */
const SQL_TYPES: Record<StoreFieldSpec['kind'], string> = {
  boolean: 'boolean',
  date: 'timestamp (3) with time zone',
  integer: 'bigint',
  json: 'jsonb',
  real: 'double precision',
  text: 'text',
};

const createBaseColumnBuilder = (
  field: string,
  spec: StoreFieldSpec
): unknown => {
  switch (spec.kind) {
    case 'boolean': {
      return boolean(field);
    }
    case 'date': {
      return timestamp(field);
    }
    case 'integer': {
      return bigint(field, { mode: 'number' });
    }
    case 'json': {
      return jsonb(field);
    }
    case 'real': {
      return doublePrecision(field);
    }
    case 'text': {
      return spec.enumValues === undefined
        ? text(field)
        : text(field, { enum: [...spec.enumValues] as [string, ...string[]] });
    }
    default: {
      throw new ValidationError(
        `Store field "${field}" resolved to an unsupported Drizzle column builder`
      );
    }
  }
};

const fieldSpec = (table: AnyStoreTable, field: string): StoreFieldSpec =>
  deriveFieldSpec(field, table.schema.shape[field] as z.ZodType);

/** Postgres counts up a generated whole-number key that has no default. */
export const isCountedKey = (table: AnyStoreTable): boolean => {
  const spec = fieldSpec(table, table.primaryKey);
  return (
    table.generated.includes(table.primaryKey) &&
    spec.kind === 'integer' &&
    spec.defaultValue === undefined
  );
};

const columnDefaultSql = ({
  defaultValue,
}: StoreFieldSpec): string | undefined =>
  typeof defaultValue === 'boolean'
    ? String(defaultValue)
    : toSqlDefault(defaultValue);

const isRequired = (
  table: AnyStoreTable,
  field: string,
  spec: StoreFieldSpec
): boolean => field === table.primaryKey || (!spec.optional && !spec.nullable);

const referencedColumn = (
  tables: Readonly<Record<string, AnyPgTable>>,
  target: AnyStoreTable
): AnyPgColumn => {
  const column = (
    tables[target.name] as unknown as Record<string, AnyPgColumn> | undefined
  )?.[target.primaryKey];
  if (column === undefined) {
    throw new ValidationError(
      `Store table reference to "${target.name}" could not be resolved during Drizzle schema derivation`
    );
  }
  return column;
};

const deriveColumnBuilder = (
  field: string,
  table: AnyStoreTable,
  definition: AnyStoreDefinition,
  tables: Readonly<Record<string, AnyPgTable>>
): PostgresColumnBuilder => {
  const spec = fieldSpec(table, field);
  let builder = createBaseColumnBuilder(field, spec) as PostgresColumnBuilder;
  if (field === table.primaryKey) {
    builder = builder.primaryKey();
    if (isCountedKey(table)) {
      builder = builder.generatedByDefaultAsIdentity();
    }
  } else if (isRequired(table, field, spec)) {
    builder = builder.notNull();
  }
  if (columnDefaultSql(spec) !== undefined) {
    builder = builder.default(spec.defaultValue);
  }
  const targetName = table.references[field];
  if (targetName !== undefined) {
    const target = resolveReferencedTable(definition, table, targetName);
    builder = builder.references(() => referencedColumn(tables, target), {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    });
  }
  return builder;
};

const assertIdentifiersFit = (table: AnyStoreTable): void => {
  const names = [
    table.name,
    ...Object.keys(table.schema.shape),
    ...table.indexes.map((field) => indexName(table, field)),
  ];
  for (const name of names) {
    if (new TextEncoder().encode(name).length > MAX_IDENTIFIER_BYTES) {
      throw new ValidationError(
        `Store table "${table.name}" needs the Postgres name "${name}", which is longer than ${MAX_IDENTIFIER_BYTES} bytes`
      );
    }
  }
};

/** Derive the Drizzle tables of a store definition. */
export const derivePostgresTables = <TStore extends AnyStoreDefinition>(
  definition: TStore
): PostgresStoreSchema<TStore> => {
  assertTabularStoreKind(definition);
  const tables: Record<string, AnyPgTable> = {};

  for (const table of definedTables(definition)) {
    assertIdentifiersFit(table);
    tables[table.name] = pgTable(
      table.name,
      Object.fromEntries(
        Object.keys(table.schema.shape).map((field) => [
          field,
          deriveColumnBuilder(field, table, definition, tables),
        ])
      ) as unknown as Record<string, PgColumnBuilderBase>,
      (self) =>
        table.indexes.map((field) =>
          index(indexName(table, field)).on(
            self[field as keyof typeof self] as AnyPgColumn
          )
        )
    );
  }

  return Object.freeze(tables) as PostgresStoreSchema<TStore>;
};

const createColumnSql = (
  field: string,
  table: AnyStoreTable,
  definition: AnyStoreDefinition
): string => {
  const spec = fieldSpec(table, field);
  const defaultSql = columnDefaultSql(spec);
  return [
    `  ${quoteIdentifier(field)} ${SQL_TYPES[spec.kind]}`,
    ...(field === table.primaryKey && isCountedKey(table)
      ? ['GENERATED BY DEFAULT AS IDENTITY']
      : []),
    ...(field === table.primaryKey ? ['PRIMARY KEY'] : []),
    ...(field !== table.primaryKey && isRequired(table, field, spec)
      ? ['NOT NULL']
      : []),
    ...(defaultSql === undefined ? [] : [`DEFAULT ${defaultSql}`]),
    ...referenceSql(field, table, definition),
  ].join(' ');
};

/** The statements that create what is missing, in an order Postgres accepts. */
export const derivePostgresSchemaStatements = (
  definition: AnyStoreDefinition
): readonly string[] => {
  assertTabularStoreKind(definition);
  const statements: string[] = [];
  for (const name of topologicalTableOrder(definition)) {
    const table = definition.tables[name];
    if (table === undefined) {
      continue;
    }
    assertIdentifiersFit(table);
    const columns = Object.keys(table.schema.shape).map((field) =>
      createColumnSql(field, table, definition)
    );
    statements.push(
      `CREATE TABLE IF NOT EXISTS ${quoteIdentifier(table.name)} (\n${columns.join(',\n')}\n)`
    );
  }
  return [...statements, ...createIndexStatements(definition)];
};

/**
 * Render the SQL that creates a store's tables and indexes, as a first
 * migration to review and apply.
 *
 * It only creates what is missing. It does not compare or change a table that
 * exists.
 *
 * @example
 * ```ts
 * await Bun.write('migrations/0001_store.sql', renderPostgresSchemaSql(definition));
 * ```
 */
export const renderPostgresSchemaSql = (
  definition: AnyStoreDefinition
): string =>
  derivePostgresSchemaStatements(definition)
    .map((statement) => `${statement};\n`)
    .join('\n');
