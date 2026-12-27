import { ValidationError } from '@ontrails/core';
import {
  customType,
  index,
  integer,
  real,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';
import type { AnyStoreDefinition, AnyStoreTable } from '@ontrails/store';
import type {
  AnySQLiteColumn,
  AnySQLiteTable,
  SQLiteColumnBuilderBase,
} from 'drizzle-orm/sqlite-core';
import type { z } from 'zod';

import {
  assertTabularStoreKind,
  createIndexStatements,
  definedTables,
  deriveFieldSpec,
  quoteIdentifier,
  resolveReferencedTable,
  toSqlDefault,
} from './fields.js';
import type { StoreFieldSpec } from './fields.js';
import type { DrizzleStoreSchema } from './types.js';

const dateText = customType<{ data: Date; driverData: string }>({
  dataType() {
    return 'text';
  },
  fromDriver(value) {
    return new Date(value);
  },
  toDriver(value) {
    return value.toISOString();
  },
});

interface SqliteColumnBuilder {
  default(value: unknown): SqliteColumnBuilder;
  notNull(): SqliteColumnBuilder;
  primaryKey(config?: {
    readonly autoIncrement?: boolean;
  }): SqliteColumnBuilder;
  references(
    ref: () => AnySQLiteColumn,
    actions?: {
      readonly onDelete?:
        | 'cascade'
        | 'restrict'
        | 'set null'
        | 'set default'
        | 'no action';
      readonly onUpdate?:
        | 'cascade'
        | 'restrict'
        | 'set null'
        | 'set default'
        | 'no action';
    }
  ): SqliteColumnBuilder;
}

const toSqlType = (kind: StoreFieldSpec['kind']): string => {
  switch (kind) {
    case 'boolean':
    case 'integer': {
      return 'INTEGER';
    }
    case 'real': {
      return 'REAL';
    }
    case 'date':
    case 'json':
    case 'text': {
      return 'TEXT';
    }
    default: {
      return 'TEXT';
    }
  }
};

const createBaseColumnBuilder = (
  field: string,
  spec: StoreFieldSpec
): SqliteColumnBuilder => {
  switch (spec.kind) {
    case 'boolean': {
      return integer(field, {
        mode: 'boolean',
      }) as unknown as SqliteColumnBuilder;
    }
    case 'date': {
      return dateText(field) as unknown as SqliteColumnBuilder;
    }
    case 'integer': {
      return integer(field) as unknown as SqliteColumnBuilder;
    }
    case 'json': {
      return text(field, { mode: 'json' }) as unknown as SqliteColumnBuilder;
    }
    case 'real': {
      return real(field) as unknown as SqliteColumnBuilder;
    }
    case 'text': {
      return spec.enumValues === undefined
        ? (text(field) as unknown as SqliteColumnBuilder)
        : (text(field, {
            enum: spec.enumValues,
          }) as unknown as SqliteColumnBuilder);
    }
    default: {
      throw new ValidationError(
        `Store field "${field}" resolved to an unsupported Drizzle column builder`
      );
    }
  }
};

const applyPrimaryKey = (
  builder: SqliteColumnBuilder,
  spec: StoreFieldSpec,
  isPrimaryKey: boolean,
  isGenerated: boolean
): SqliteColumnBuilder => {
  if (!isPrimaryKey) {
    return builder;
  }

  const shouldAutoIncrement =
    isGenerated && spec.kind === 'integer' && spec.defaultValue === undefined;

  return shouldAutoIncrement
    ? builder.primaryKey({ autoIncrement: true })
    : builder.primaryKey();
};

const applyCommonBuilderState = (
  builder: SqliteColumnBuilder,
  spec: StoreFieldSpec,
  notNull: boolean
): SqliteColumnBuilder => {
  let next = builder;

  if (notNull) {
    next = next.notNull();
  }

  if (toSqlDefault(spec.defaultValue) !== undefined) {
    next = next.default(spec.defaultValue);
  }

  return next;
};

const resolveReferencedColumn = (
  tables: Record<string, AnySQLiteTable>,
  targetTableName: string,
  targetPrimaryKey: string
): AnySQLiteColumn => {
  const targetTable = tables[targetTableName];
  if (targetTable === undefined) {
    throw new ValidationError(
      `Store table reference to "${targetTableName}" could not be resolved during Drizzle schema derivation`
    );
  }

  return targetTable[
    targetPrimaryKey as keyof typeof targetTable
  ] as AnySQLiteColumn;
};

const applyReference = (
  builder: SqliteColumnBuilder,
  field: string,
  table: AnyStoreTable,
  definition: AnyStoreDefinition,
  tables: Record<string, AnySQLiteTable>
): SqliteColumnBuilder => {
  const targetTableName = table.references[field];
  if (targetTableName === undefined) {
    return builder;
  }

  const target = resolveReferencedTable(definition, table, targetTableName);
  return builder.references(
    () => resolveReferencedColumn(tables, targetTableName, target.primaryKey),
    { onDelete: 'restrict', onUpdate: 'cascade' }
  );
};

const deriveColumnBuilder = (
  field: string,
  table: AnyStoreTable,
  definition: AnyStoreDefinition,
  tables: Record<string, AnySQLiteTable>
): SqliteColumnBuilder => {
  const schema = table.schema.shape[field] as z.ZodType;
  const spec = deriveFieldSpec(field, schema);
  const isPrimaryKey = field === table.primaryKey;
  const isGenerated = table.generated.includes(field);
  const baseBuilder = createBaseColumnBuilder(field, spec);
  const keyedBuilder = applyPrimaryKey(
    baseBuilder,
    spec,
    isPrimaryKey,
    isGenerated
  );
  const finalizedBuilder = applyCommonBuilderState(
    keyedBuilder,
    spec,
    !isPrimaryKey && !spec.optional && !spec.nullable
  );

  return applyReference(finalizedBuilder, field, table, definition, tables);
};

const appendPrimaryKeySql = (
  parts: string[],
  field: string,
  table: AnyStoreTable,
  spec: StoreFieldSpec
): void => {
  const isPrimaryKey = field === table.primaryKey;
  if (!isPrimaryKey) {
    if (!spec.optional && !spec.nullable) {
      parts.push('NOT NULL');
    }
    return;
  }

  parts.push('NOT NULL');
  parts.push('PRIMARY KEY');
  const isAutoIncrement =
    table.generated.includes(field) &&
    spec.kind === 'integer' &&
    spec.defaultValue === undefined;

  if (isAutoIncrement) {
    parts.push('AUTOINCREMENT');
  }
};

const appendDefaultSql = (parts: string[], spec: StoreFieldSpec): void => {
  const sqlDefault = toSqlDefault(spec.defaultValue);
  if (sqlDefault !== undefined) {
    parts.push(`DEFAULT ${sqlDefault}`);
  }
};

const appendReferenceSql = (
  parts: string[],
  field: string,
  table: AnyStoreTable,
  definition: AnyStoreDefinition
): void => {
  const targetTableName = table.references[field];
  if (targetTableName === undefined) {
    return;
  }

  const target = resolveReferencedTable(definition, table, targetTableName);
  parts.push(
    `REFERENCES ${quoteIdentifier(targetTableName)} (${quoteIdentifier(target.primaryKey)}) ON DELETE RESTRICT ON UPDATE CASCADE`
  );
};

const createColumnSqlParts = (
  field: string,
  schema: z.ZodType,
  table: AnyStoreTable,
  definition: AnyStoreDefinition
): string[] => {
  const spec = deriveFieldSpec(field, schema);
  const parts = [quoteIdentifier(field), toSqlType(spec.kind)];
  appendPrimaryKeySql(parts, field, table, spec);
  appendDefaultSql(parts, spec);
  appendReferenceSql(parts, field, table, definition);
  return parts;
};

const createColumnSql = (
  field: string,
  schema: z.ZodType,
  table: AnyStoreTable,
  definition: AnyStoreDefinition
): string =>
  `  ${createColumnSqlParts(field, schema, table, definition).join(' ')}`;

const createTableSql = (
  table: AnyStoreTable,
  definition: AnyStoreDefinition
): string => {
  const columns = Object.entries(table.schema.shape).map(([field, schema]) =>
    createColumnSql(field, schema as z.ZodType, table, definition)
  );

  return [
    `CREATE TABLE IF NOT EXISTS ${quoteIdentifier(table.name)} (`,
    columns.join(',\n'),
    ')',
  ].join('\n');
};

export const deriveDrizzleTables = <TStore extends AnyStoreDefinition>(
  definition: TStore
): DrizzleStoreSchema<TStore> => {
  assertTabularStoreKind(definition);
  const tables: Record<string, AnySQLiteTable> = {};

  for (const table of definedTables(definition)) {
    tables[table.name] = sqliteTable(
      table.name,
      Object.fromEntries(
        Object.keys(table.schema.shape).map((field) => [
          field,
          deriveColumnBuilder(field, table, definition, tables),
        ])
      ) as unknown as Record<string, SQLiteColumnBuilderBase>,
      (self) =>
        table.indexes.map((field) =>
          index(`${table.name}_${field}_idx`).on(
            self[field as keyof typeof self] as AnySQLiteColumn
          )
        )
    );
  }

  return Object.freeze(tables) as DrizzleStoreSchema<TStore>;
};

export const deriveSqliteSchemaStatements = (
  definition: AnyStoreDefinition
): readonly string[] => {
  assertTabularStoreKind(definition);
  return Object.freeze([
    ...definedTables(definition).map((table) =>
      createTableSql(table, definition)
    ),
    ...createIndexStatements(definition),
  ]);
};
