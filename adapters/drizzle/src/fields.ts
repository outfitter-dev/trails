import { ValidationError } from '@ontrails/core';
import type { AnyStoreDefinition, AnyStoreTable } from '@ontrails/store';
import type { z } from 'zod';

interface InnerTypeDef {
  readonly innerType: z.ZodType;
}

interface DefaultTypeDef extends InnerTypeDef {
  readonly defaultValue?: unknown;
}

interface UnwrappedSchema {
  readonly defaultValue?: unknown;
  readonly nullable: boolean;
  readonly optional: boolean;
  readonly schema: z.ZodType;
}

export interface StoreFieldSpec {
  readonly defaultValue?: unknown;
  readonly enumValues?: readonly [string, ...string[]];
  readonly kind: 'boolean' | 'date' | 'integer' | 'json' | 'real' | 'text';
  readonly nullable: boolean;
  readonly optional: boolean;
}

const defaultUnwrapState: Omit<UnwrappedSchema, 'schema'> = {
  nullable: false,
  optional: false,
};

/**
 * The unwrap helpers below access Zod internal `._def` shapes (`def.type`,
 * `def.checks`, `def.innerType`, `def.defaultValue`). These are not part of
 * Zod's public API and may change across minor versions. The store package
 * pins Zod through the workspace catalog — test `z.number().int()` mapping
 * to `INTEGER` (see drizzle.test.ts) to catch regressions on Zod upgrades.
 */
const unwrapInnerType = (schema: z.ZodType): z.ZodType => {
  const { innerType } = schema.def as unknown as InnerTypeDef;
  return innerType;
};

const unwrapDefaultLayer = (
  schema: z.ZodType
): {
  readonly defaultValue?: unknown;
  readonly schema: z.ZodType;
} => {
  const { defaultValue } = schema.def as unknown as DefaultTypeDef;
  return {
    defaultValue,
    schema: unwrapInnerType(schema),
  };
};

const unwrapSchema = (
  schema: z.ZodType,
  state: Omit<UnwrappedSchema, 'schema'> = defaultUnwrapState
): UnwrappedSchema => {
  switch (schema.def.type) {
    case 'default': {
      const { defaultValue, schema: innerSchema } = unwrapDefaultLayer(schema);
      return unwrapSchema(innerSchema, { ...state, defaultValue });
    }
    case 'nullable': {
      return unwrapSchema(unwrapInnerType(schema), {
        ...state,
        nullable: true,
      });
    }
    case 'optional': {
      return unwrapSchema(unwrapInnerType(schema), {
        ...state,
        optional: true,
      });
    }
    default: {
      return {
        ...state,
        schema,
      };
    }
  }
};

const isIntegerNumber = (schema: z.ZodType): boolean =>
  schema.def.type === 'number' &&
  ((schema.def.checks as readonly unknown[] | undefined) ?? []).some(
    (check) => {
      const { def } = check as { readonly def?: Record<string, unknown> };
      return def?.['check'] === 'number_format';
    }
  );

const toEnumValues = (
  values: readonly (number | string)[]
): readonly [string, ...string[]] => {
  if (values.length === 0) {
    throw new ValidationError('Enum-backed store fields must declare values');
  }

  return values as unknown as readonly [string, ...string[]];
};

const fieldSpecBase = (
  unwrapped: UnwrappedSchema
): Omit<StoreFieldSpec, 'kind'> => ({
  ...(unwrapped.defaultValue === undefined
    ? {}
    : { defaultValue: unwrapped.defaultValue }),
  nullable: unwrapped.nullable,
  optional: unwrapped.optional,
});

/** The members of an enum, without the reverse keys of a numeric TypeScript enum. */
const enumMembersOf = (schema: z.ZodType): readonly (number | string)[] => {
  const { entries } = schema.def as unknown as {
    readonly entries: Readonly<Record<string, number | string>>;
  };
  const numbers = new Set(
    Object.values(entries).filter((value) => typeof value === 'number')
  );
  return Object.entries(entries)
    .filter(([key]) => !numbers.has(Number(key)))
    .map(([, value]) => value);
};

const inferEnumKind = (
  field: string,
  schema: z.ZodType
): StoreFieldSpec['kind'] => {
  const members = enumMembersOf(schema);
  if (members.every((member) => typeof member === 'string')) {
    return 'text';
  }
  if (members.every((member) => typeof member === 'number')) {
    return members.every(Number.isInteger) ? 'integer' : 'real';
  }
  throw new ValidationError(
    `Store field "${field}" mixes text and numbers in one enum, which no column type of the Drizzle adapter can hold`
  );
};

const inferFieldKind = (
  field: string,
  schema: z.ZodType
): StoreFieldSpec['kind'] => {
  switch (schema.def.type) {
    case 'array':
    case 'object': {
      return 'json';
    }
    case 'boolean': {
      return 'boolean';
    }
    case 'date': {
      return 'date';
    }
    case 'enum': {
      return inferEnumKind(field, schema);
    }
    case 'number': {
      return isIntegerNumber(schema) ? 'integer' : 'real';
    }
    case 'string': {
      return 'text';
    }
    default: {
      throw new ValidationError(
        `Store field "${field}" uses unsupported schema type "${schema.def.type}" for the Drizzle adapter`
      );
    }
  }
};

export const deriveFieldSpec = (
  field: string,
  schema: z.ZodType
): StoreFieldSpec => {
  const unwrapped = unwrapSchema(schema);
  const base = fieldSpecBase(unwrapped);
  const kind = inferFieldKind(field, unwrapped.schema);

  return {
    ...base,
    ...(kind === 'text' && unwrapped.schema.def.type === 'enum'
      ? { enumValues: toEnumValues(enumMembersOf(unwrapped.schema)) }
      : {}),
    kind,
  };
};

export const quoteIdentifier = (value: string): string =>
  `"${value.replaceAll('"', '""')}"`;

const quoteStringLiteral = (value: string): string =>
  `'${value.replaceAll("'", "''")}'`;

const serializeJsonDefault = (value: object | readonly unknown[]): string =>
  quoteStringLiteral(JSON.stringify(value));

const serializePrimitiveDefault = (
  value: string | number | boolean
): string | undefined => {
  switch (typeof value) {
    case 'boolean': {
      return value ? '1' : '0';
    }
    case 'number': {
      return Number.isFinite(value) ? `${value}` : undefined;
    }
    case 'string': {
      return quoteStringLiteral(value);
    }
    default: {
      return undefined;
    }
  }
};

export const toSqlDefault = (value: unknown): string | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (value instanceof Date) {
    return quoteStringLiteral(value.toISOString());
  }

  return typeof value === 'object'
    ? serializeJsonDefault(value as object)
    : serializePrimitiveDefault(value as string | number | boolean);
};

export const resolveReferencedTable = (
  definition: AnyStoreDefinition,
  sourceTable: AnyStoreTable,
  targetTableName: string
): AnyStoreTable => {
  const target = definition.tables[targetTableName];
  if (target !== undefined) {
    return target;
  }

  throw new ValidationError(
    `Store table "${sourceTable.name}" references unknown table "${targetTableName}"`
  );
};

/** The REFERENCES clause of a column that points at another table. */
export const referenceSql = (
  field: string,
  table: AnyStoreTable,
  definition: AnyStoreDefinition
): readonly string[] => {
  const targetTableName = table.references[field];
  if (targetTableName === undefined) {
    return [];
  }

  const target = resolveReferencedTable(definition, table, targetTableName);
  return [
    `REFERENCES ${quoteIdentifier(targetTableName)} (${quoteIdentifier(target.primaryKey)}) ON DELETE RESTRICT ON UPDATE CASCADE`,
  ];
};

export const indexName = (table: AnyStoreTable, field: string): string =>
  `${table.name}_${field}_idx`;

const createIndexSql = (table: AnyStoreTable, field: string): string =>
  `CREATE INDEX IF NOT EXISTS ${quoteIdentifier(indexName(table, field))} ON ${quoteIdentifier(table.name)} (${quoteIdentifier(field)})`;

export const assertTabularStoreKind = (
  definition: AnyStoreDefinition
): void => {
  if (definition.kind === 'tabular') {
    return;
  }

  throw new ValidationError(
    `@ontrails/drizzle only supports store definitions with kind "tabular". Received "${definition.kind}".`
  );
};

export const definedTables = (
  definition: AnyStoreDefinition
): readonly AnyStoreTable[] =>
  definition.tableNames.flatMap((name) => {
    const table = definition.tables[name];
    return table === undefined ? [] : [table];
  });

/** The indexes of one table. Its indexed columns must exist. */
export const createTableIndexStatements = (
  table: AnyStoreTable
): readonly string[] =>
  table.indexes.map((field) => createIndexSql(table, field));

export const createIndexStatements = (
  definition: AnyStoreDefinition
): readonly string[] =>
  definedTables(definition).flatMap(createTableIndexStatements);
