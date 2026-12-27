import { isPlainObject } from '@ontrails/core';
import { z } from 'zod';

import type { StoreObjectSchema } from './types.js';

type Fields = Readonly<Record<string, unknown>>;

/** Schema types whose one inner schema describes the same value. */
const innerSchemaTypes = new Set([
  'catch',
  'default',
  'nonoptional',
  'nullable',
  'optional',
  'prefault',
  'readonly',
]);

interface SchemaDef {
  readonly checks?: readonly z.core.$ZodCheck[];
  readonly element: z.ZodType;
  readonly getter: () => z.ZodType;
  readonly innerType: z.ZodType;
  readonly items: readonly z.ZodType[];
  readonly left: z.ZodType;
  readonly options: readonly z.ZodType[];
  readonly out: z.ZodType;
  readonly rest: z.ZodType | null;
  readonly right: z.ZodType;
  readonly shape: Readonly<Record<string, z.ZodType>>;
  readonly type: string;
  readonly valueType: z.ZodType;
}

const defOf = (schema: z.ZodType): SchemaDef =>
  schema.def as unknown as SchemaDef;

/** Parse, and treat a transform that throws as a value that does not fit. */
const tryParse = (
  schema: z.ZodType,
  value?: unknown
): { readonly data: unknown } | undefined => {
  try {
    const parsed = schema.safeParse(value);
    return parsed.success ? { data: parsed.data } : undefined;
  } catch {
    return undefined;
  }
};

const reviveDate = (value: unknown): unknown => {
  if (typeof value !== 'string') {
    return value;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date;
};

const mapFields = (
  shape: Readonly<Record<string, z.ZodType>>,
  value: Fields,
  map: (schema: z.ZodType, item: unknown) => unknown
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(value).map(([field, item]) => {
      const schema = Object.hasOwn(shape, field) ? shape[field] : undefined;
      return [field, schema === undefined ? item : map(schema, item)];
    })
  );

/**
 * Turn the ISO strings JSON leaves behind for `z.date()` fields back into
 * dates, so a backend that stores entities as JSON returns what the schema
 * declares.
 * @remarks
 * Follows object fields and array items, through wrappers such as `optional`
 * and `default`. A date inside any other container, such as a union or a
 * record, stays a string.
 * @example
 * ```ts
 * const entity = reviveStoredDates(table.schema, JSON.parse(row.entity));
 * ```
 */
export const reviveStoredDates = (
  schema: z.ZodType,
  value: unknown
): unknown => {
  const def = defOf(schema);
  if (innerSchemaTypes.has(def.type)) {
    return reviveStoredDates(def.innerType, value);
  }
  if (def.type === 'date') {
    return reviveDate(value);
  }
  if (def.type === 'array' && Array.isArray(value)) {
    return value.map((item) => reviveStoredDates(def.element, item));
  }
  if (def.type === 'object' && isPlainObject(value)) {
    return mapFields(def.shape, value, reviveStoredDates);
  }
  return value;
};

/**
 * Bring a stored value back to what was saved: dates become dates again, and a
 * field the row lacks gets what the schema gives a field left out of the input.
 */
const restoreValue = (schema: z.ZodType, value?: unknown): unknown => {
  if (value === undefined) {
    return tryParse(schema, value)?.data;
  }
  const def = defOf(schema);
  if (innerSchemaTypes.has(def.type)) {
    return restoreValue(def.innerType, value);
  }
  if (def.type === 'lazy') {
    return restoreValue(def.getter(), value);
  }
  if (def.type === 'date') {
    return reviveDate(value);
  }
  if (def.type === 'pipe' && defOf(def.out).type !== 'transform') {
    return restoreValue(def.out, value);
  }
  if (def.type === 'pipe') {
    // Only the transform itself knows that it returns a date.
    return typeof value === 'string' &&
      tryParse(schema, value)?.data instanceof Date
      ? reviveDate(value)
      : value;
  }
  if (def.type === 'array' && Array.isArray(value)) {
    return value.map((item) => restoreValue(def.element, item));
  }
  if (def.type === 'object' && isPlainObject(value)) {
    const restored = mapFields(def.shape, value, restoreValue);
    for (const [field, fieldSchema] of Object.entries(def.shape)) {
      const filled =
        restored[field] === undefined ? restoreValue(fieldSchema) : undefined;
      if (filled !== undefined) {
        restored[field] = filled;
      }
    }
    return restored;
  }
  return value;
};

/** Accept any stored value, and a missing one only where the schema does. */
const anyStoredValue = (schema: z.ZodType): z.ZodType =>
  tryParse(schema) === undefined
    ? z.custom((value) => value !== undefined)
    : z.any().optional();

/** Run a check for its issues only: `check` and `superRefine` can also write. */
const withoutWriting = (check: z.core.$ZodCheck): z.core.$ZodCheck => {
  if (check._zod.def.check !== 'custom' || 'fn' in check._zod.def) {
    return check;
  }
  return z.check((payload) => {
    const { value } = payload;
    const restore = () => {
      payload.value = value;
    };
    const pending = check._zod.check(payload);
    if (pending instanceof Promise) {
      return pending.then(restore);
    }
    return restore();
  });
};

/**
 * The checks a stored value still has to pass. Checks up to the last one that
 * rewrites, such as `trim()`, saw the value before it was rewritten.
 */
const storedChecks = (
  checks: readonly z.core.$ZodCheck[]
): readonly z.core.$ZodCheck[] =>
  checks
    .slice(
      checks.findLastIndex(({ _zod }) => _zod.def.check === 'overwrite') + 1
    )
    .map(withoutWriting);

const storedInner = (
  def: SchemaDef,
  stored: (schema: z.ZodType) => z.ZodType
): Partial<SchemaDef> => {
  if (innerSchemaTypes.has(def.type)) {
    return { innerType: stored(def.innerType) };
  }
  switch (def.type) {
    case 'array': {
      return { element: stored(def.element) };
    }
    case 'intersection': {
      return { left: stored(def.left), right: stored(def.right) };
    }
    case 'object': {
      return {
        shape: Object.fromEntries(
          Object.entries(def.shape).map(([field, item]) => [
            field,
            stored(item),
          ])
        ),
      };
    }
    case 'record': {
      return { valueType: stored(def.valueType) };
    }
    case 'tuple': {
      return {
        items: def.items.map(stored),
        rest: def.rest === null ? null : stored(def.rest),
      };
    }
    case 'union': {
      return { options: def.options.map(stored) };
    }
    default: {
      return {};
    }
  }
};

const storedSchemas = new WeakMap<z.ZodType, z.ZodType>();

/** The schema of a value that was already parsed: the same, minus transforms. */
const storedSchemaOf = (schema: z.ZodType): z.ZodType => {
  const known = storedSchemas.get(schema);
  if (known !== undefined) {
    return known;
  }
  const def = defOf(schema);
  let stored: z.ZodType;
  if (def.type === 'pipe') {
    stored =
      defOf(def.out).type === 'transform'
        ? anyStoredValue(schema)
        : storedSchemaOf(def.out);
  } else if (def.type === 'transform') {
    stored = anyStoredValue(schema);
  } else if (def.type === 'lazy') {
    // A clone would share the inner schema that Zod caches on the definition.
    stored = z.lazy(() => storedSchemaOf(def.getter()));
  } else {
    stored = schema.clone({
      ...schema.def,
      ...storedInner(def, storedSchemaOf),
      ...(def.checks === undefined ? {} : { checks: storedChecks(def.checks) }),
    } as typeof schema.def);
  }
  storedSchemas.set(schema, stored);
  return stored;
};

/** What reading or merging a stored entity gives: the entity, or its issues. */
export type StoredEntityResult =
  | { readonly data: Record<string, unknown>; readonly success: true }
  | {
      readonly issues: readonly { readonly message: string }[];
      readonly success: false;
    };

/**
 * Read an entity that was already parsed when it was saved.
 * @remarks
 * Brings back dates, fills in the defaults of fields the row lacks and checks
 * the result, without running a transform on a value that already went through
 * it. A row saved before its field got a transform keeps its old value.
 * @example
 * ```ts
 * const read = readStoredEntity(table.schema, JSON.parse(row.entity));
 * ```
 */
export const readStoredEntity = (
  schema: StoreObjectSchema,
  stored: unknown
): StoredEntityResult => {
  const parsed = storedSchemaOf(schema).safeParse(restoreValue(schema, stored));
  return parsed.success
    ? { data: parsed.data as Record<string, unknown>, success: true }
    : { issues: parsed.error.issues, success: false };
};

/**
 * Put new field values on top of an entity that was already parsed.
 * @remarks
 * Runs the transforms of the `supplied` fields only, so every other field
 * keeps the value it was saved with.
 * @example
 * ```ts
 * const merged = mergeStoredEntity(table.schema, existing, { updatedAt });
 * ```
 */
export const mergeStoredEntity = (
  schema: StoreObjectSchema,
  stored: Fields,
  supplied: Fields
): StoredEntityResult => {
  const merged: Record<string, unknown> = { ...stored };
  const issues: { readonly message: string }[] = [];
  for (const [field, value] of Object.entries(supplied)) {
    const fieldSchema = Object.hasOwn(schema.shape, field)
      ? (schema.shape[field] as z.ZodType)
      : undefined;
    const parsed = fieldSchema?.safeParse(value);
    if (parsed?.success === false) {
      issues.push(...parsed.error.issues);
    } else {
      merged[field] = parsed === undefined ? value : parsed.data;
    }
  }
  return issues.length > 0
    ? { issues, success: false }
    : readStoredEntity(schema, merged);
};
