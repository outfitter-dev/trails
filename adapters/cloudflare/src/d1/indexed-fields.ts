import type { AnyStoreTable } from '@ontrails/store';
import type { z } from 'zod';

type Schema = z.core.$ZodType;

/** Checks that only accept or reject a value. Any other check may rewrite it. */
const readOnlyChecks: ReadonlySet<string> = new Set([
  'greater_than',
  'length_equals',
  'less_than',
  'max_length',
  'min_length',
  'multiple_of',
  'number_format',
]);

const isReadOnlyCheck = (check: z.core.$ZodCheck): boolean => {
  const { def } = check._zod;
  if (def.check === 'string_format') {
    // Zod trims a URL, and can normalize it.
    return !('format' in def && def.format === 'url');
  }
  // `refine` only answers yes or no. `check` and `superRefine` can write.
  return (
    readOnlyChecks.has(def.check) || (def.check === 'custom' && 'fn' in def)
  );
};

const hasReadOnlyChecks = (schema: Schema): boolean =>
  (schema._zod.def.checks ?? []).every(isReadOnlyCheck);

/**
 * Whether parsing a stored value always gives that same value back.
 *
 * SQL compares the stored JSON, but a filter means the parsed entity. A
 * default, transform or coercion can make the two differ, and then SQL would
 * miss a row that matches.
 */
const parsesUnchanged = (schema: Schema): boolean => {
  if (!hasReadOnlyChecks(schema)) {
    return false;
  }
  const { def } = (schema as z.core.$ZodTypes)._zod;
  switch (def.type) {
    case 'boolean':
    case 'number':
    case 'string': {
      return (
        !('coerce' in def && def.coerce === true) &&
        !('format' in def && def.format === 'url')
      );
    }
    case 'enum':
    case 'literal': {
      return true;
    }
    case 'nullable':
    case 'optional': {
      return parsesUnchanged(def.innerType);
    }
    default: {
      return false;
    }
  }
};

/** SQLite has no escape for a quote inside a JSON path. */
const fitsJsonPath = (field: string): boolean => !/["'\\]/u.test(field);

/**
 * The declared `indexes` that D1 can use.
 *
 * Leaves out a field whose stored value can differ from its parsed value, such
 * as a date or a field with a default. Its filter still works, but reads every
 * row, so an index would only add to the cost of each write.
 */
export const usableIndexes = (table: AnyStoreTable): readonly string[] =>
  hasReadOnlyChecks(table.schema)
    ? table.indexes.filter((field) => {
        const schema = table.schema.shape[field];
        return (
          schema !== undefined && fitsJsonPath(field) && parsesUnchanged(schema)
        );
      })
    : [];

/** SQLite uses an expression index only when the query repeats its expression. */
export const fieldExpression = (field: string): string =>
  `json_extract(entity, '$."${field}"')`;

/**
 * The value to compare in SQL, or `undefined` when SQLite and JavaScript could
 * disagree about equality.
 */
const comparableValue = (value: unknown): number | string | undefined => {
  if (typeof value === 'string') {
    return value.isWellFormed() && !value.includes('\0') ? value : undefined;
  }
  if (typeof value === 'boolean') {
    return Number(value);
  }
  return Number.isSafeInteger(value) ? (value as number) : undefined;
};

/**
 * Narrow a filter in SQL through the table's indexes.
 *
 * This may keep rows that do not match, never the other way around. The caller
 * still applies the whole filter to the parsed entities.
 */
export const narrowByIndexes = (
  table: AnyStoreTable,
  filters: Readonly<Record<string, unknown>>
): { readonly clause: string; readonly values: readonly unknown[] } => {
  const conditions: string[] = [];
  const values: unknown[] = [];
  for (const field of usableIndexes(table)) {
    const value = comparableValue(filters[field]);
    if (value !== undefined) {
      conditions.push(`${fieldExpression(field)} = ?`);
      values.push(value);
    }
  }
  return {
    clause: conditions.length === 0 ? '' : ` WHERE ${conditions.join(' AND ')}`,
    values,
  };
};
