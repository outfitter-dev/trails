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

type Check = z.core.$ZodCheck<unknown>;

interface SchemaDef {
  readonly catchall?: z.ZodType;
  readonly check?: string;
  readonly checks?: readonly Check[];
  readonly element: z.ZodType;
  readonly getter: () => z.ZodType;
  readonly in: z.ZodType;
  readonly innerType: z.ZodType;
  readonly items: readonly z.ZodType[];
  readonly keyType: z.ZodType;
  readonly left: z.ZodType;
  readonly options: readonly z.ZodType[];
  readonly out: z.ZodType;
  readonly partial?: boolean;
  readonly rest: z.ZodType | null;
  readonly right: z.ZodType;
  readonly shape: Readonly<Record<string, z.ZodType>>;
  readonly transform?: unknown;
  readonly type: string;
  readonly valueType: z.ZodType;
}

const defOf = (schema: z.ZodType): SchemaDef =>
  schema.def as unknown as SchemaDef;

const isolatedCopy = (value: unknown): unknown => {
  try {
    return structuredClone(value);
  } catch {
    // A value that cannot be copied, such as a function, cannot be stored.
    return value;
  }
};

/**
 * Parse a copy, because a transform can write to its input, and treat a
 * transform that throws as a value that does not fit.
 */
const tryParse = (
  schema: z.ZodType,
  value?: unknown
): { readonly data: unknown } | undefined => {
  try {
    const parsed = schema.safeParse(isolatedCopy(value));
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
  { catchall, shape }: Pick<SchemaDef, 'catchall' | 'shape'>,
  value: Fields,
  map: (schema: z.ZodType, item: unknown) => unknown
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(value).map(([field, item]) => {
      const schema = Object.hasOwn(shape, field) ? shape[field] : catchall;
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
    return mapFields({ shape: def.shape }, value, reviveStoredDates);
  }
  return value;
};

/**
 * Turn stored strings back into dates where `parsed` has one. Only a transform
 * itself knows that it returns a date, so `parsed` is the result of running it
 * on the stored value.
 */
const reviveLike = (parsed: unknown, stored: unknown): unknown => {
  if (parsed instanceof Date) {
    const date = reviveDate(stored);
    // Any other text would not come from a date saved as JSON.
    return date instanceof Date && date.toISOString() === stored
      ? date
      : stored;
  }
  if (Array.isArray(parsed) && Array.isArray(stored)) {
    return stored.map((item, index) => reviveLike(parsed[index], item));
  }
  if (isPlainObject(parsed) && isPlainObject(stored)) {
    return Object.fromEntries(
      Object.entries(stored).map(([field, item]) => [
        field,
        reviveLike(
          Object.hasOwn(parsed, field) ? parsed[field] : undefined,
          item
        ),
      ])
    );
  }
  return stored;
};

/**
 * Add the fields that `filled` has and `stored` lacks, with the value that
 * `parsed` gives them. `filled` is the stored value with the defaults of the
 * schema in front of a transform, and `parsed` went through the transform too,
 * so a field that the transform drops or makes up itself is not added.
 */
const fillLike = (
  parsed: unknown,
  filled: unknown,
  stored: unknown
): unknown => {
  if (Array.isArray(parsed) && Array.isArray(filled) && Array.isArray(stored)) {
    return stored.map((item, index) =>
      fillLike(parsed[index], filled[index], item)
    );
  }
  if (
    !(isPlainObject(parsed) && isPlainObject(filled) && isPlainObject(stored))
  ) {
    return stored;
  }
  const result: Record<string, unknown> = { ...stored };
  for (const [field, item] of Object.entries(filled)) {
    if (Object.hasOwn(parsed, field) && parsed[field] !== undefined) {
      result[field] = Object.hasOwn(stored, field)
        ? fillLike(parsed[field], item, stored[field])
        : parsed[field];
    }
  }
  return result;
};

const restoreObject = (
  def: Pick<SchemaDef, 'catchall' | 'shape'>,
  value: Fields,
  restore: (schema: z.ZodType, item?: unknown) => unknown
): Fields => {
  const restored = mapFields(def, value, restore);
  for (const [field, fieldSchema] of Object.entries(def.shape)) {
    const filled =
      restored[field] === undefined ? restore(fieldSchema) : undefined;
    if (filled !== undefined) {
      restored[field] = filled;
    }
  }
  return restored;
};

/**
 * A record as the fields it declares. A record with a fixed set of keys, such
 * as an enum, needs all of them, so a key the row lacks is filled in too.
 */
const recordFields = ({
  keyType,
  partial,
  valueType,
}: SchemaDef): Pick<SchemaDef, 'catchall' | 'shape'> => {
  const keys = partial ? undefined : keyType._zod.values;
  return keys === undefined
    ? { catchall: valueType, shape: {} }
    : {
        shape: Object.fromEntries(
          [...keys].map((key) => [String(key), valueType])
        ),
      };
};

/** Items can only be missing from the end, up to one that has no default. */
const restoreTuple = (
  { items, rest }: SchemaDef,
  value: readonly unknown[],
  restore: (schema: z.ZodType, item?: unknown) => unknown
): unknown[] => {
  const restored = value.map((item, index) => {
    const itemSchema = items[index] ?? rest;
    return itemSchema ? restore(itemSchema, item) : item;
  });
  for (const itemSchema of items.slice(value.length)) {
    const filled = restore(itemSchema);
    if (filled === undefined) {
      break;
    }
    restored.push(filled);
  }
  return restored;
};

/** Accept any stored value, and a missing one only where the schema does. */
const anyStoredValue = (schema: z.ZodType): z.ZodType =>
  tryParse(schema) === undefined
    ? z.custom((value) => value !== undefined)
    : z.any().optional();

/** Whether a check is a function that can write, unlike the one of `refine`. */
const canWrite = ({ _zod }: Check): boolean =>
  _zod.def.check === 'custom' && !('fn' in _zod.def);

/** Run a check for its issues only: `check` and `superRefine` can also write. */
const withoutWriting = (check: Check): Check =>
  canWrite(check)
    ? z.check((payload) =>
        // The copy shares the list that the check adds its issues to.
        check._zod.check({ ...payload, value: isolatedCopy(payload.value) })
      )
    : check;

const isRewrite = ({ _zod }: Check): boolean => _zod.def.check === 'overwrite';

/**
 * The checks a stored value still has to pass. Checks up to the last one that
 * rewrites, such as `trim()`, saw the value before it was rewritten, and so may
 * have those in front of a function that can write.
 */
const storedChecks = ({ checks = [] }: SchemaDef): Check[] =>
  checks
    .slice(
      Math.max(
        checks.findLastIndex(isRewrite) + 1,
        checks.findLastIndex(canWrite)
      )
    )
    .map(withoutWriting);

/** The schemas inside a schema that see the value or a part of it. */
const innerSchemas = (def: SchemaDef): readonly z.ZodType[] =>
  [
    def.catchall,
    def.element,
    def.innerType,
    def.keyType,
    def.left,
    def.rest,
    def.right,
    def.valueType,
    ...(def.items ?? []),
    ...(def.options ?? []),
    ...Object.values(def.shape ?? {}),
    def.type === 'lazy' ? def.getter() : undefined,
  ].filter((inner) => inner !== undefined && inner !== null);

/** Whether parsing a value a second time can change it. */
const rewrites = (schema: z.ZodType, seen = new Set<z.ZodType>()): boolean => {
  if (seen.has(schema)) {
    return false;
  }
  seen.add(schema);
  const def = defOf(schema);
  return (
    def.type === 'pipe' ||
    def.type === 'transform' ||
    (def.checks ?? []).some(isRewrite) ||
    innerSchemas(def).some((inner) => rewrites(inner, seen))
  );
};

/**
 * A union whose branches have transforms. A saved value can fit several of
 * them, also where the input fits one, so it keeps its value unless exactly one
 * branch accepts it.
 */
const storedUnion = (options: readonly z.ZodType[]): z.ZodType =>
  z
    .any()
    .optional()
    .transform((value, ctx) => {
      const fits = options
        .map((option) => option.safeParse(value))
        .filter(({ success }) => success);
      if (fits.length === 0) {
        ctx.addIssue({ code: 'custom', message: 'Invalid input' });
        return z.NEVER;
      }
      return fits.length === 1 ? fits[0]?.data : value;
    });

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
        ...(def.catchall === undefined
          ? {}
          : { catchall: stored(def.catchall) }),
        shape: Object.fromEntries(
          Object.entries(def.shape).map(([field, item]) => [
            field,
            stored(item),
          ])
        ),
      };
    }
    case 'record': {
      return {
        keyType: stored(def.keyType),
        valueType: stored(def.valueType),
      };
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

/**
 * Whether a saved value no longer has to match the schema: a transform can give
 * anything, and so can a rewrite after a format or an inner schema.
 */
const isReplaced = (schema: z.ZodType): boolean => {
  const def = defOf(schema);
  return (
    def.type === 'transform' ||
    (def.type === 'pipe' && defOf(def.out).type === 'transform') ||
    ((def.checks ?? []).some(isRewrite) &&
      (def.check !== undefined ||
        def.type === 'pipe' ||
        innerSchemas(def).length > 0))
  );
};

/** Whether any saved value fits, looking through wrappers and nested unions. */
const fitsAnyValue = (schema: z.ZodType): boolean => {
  const def = defOf(schema);
  if (isReplaced(schema)) {
    return true;
  }
  if (innerSchemaTypes.has(def.type)) {
    return fitsAnyValue(def.innerType);
  }
  if (def.type === 'pipe') {
    return fitsAnyValue(def.out);
  }
  return def.type === 'lazy'
    ? fitsAnyValue(def.getter())
    : def.type === 'union' && def.options.some(fitsAnyValue);
};

const buildStoredSchema = (
  schema: z.ZodType,
  stored: (schema: z.ZodType) => z.ZodType
): z.ZodType => {
  const def = defOf(schema);
  const checks = storedChecks(def);
  if (isReplaced(schema)) {
    return anyStoredValue(schema).check(...checks);
  }
  if (def.type === 'pipe') {
    return stored(def.out).check(...checks);
  }
  if (def.type === 'lazy') {
    // A clone would share the inner schema that Zod caches on the definition.
    return z.lazy(() => stored(def.getter())).check(...checks);
  }
  if (def.type === 'union' && rewrites(schema)) {
    return storedUnion(def.options.map(stored)).check(...checks);
  }
  return schema.clone({
    ...schema.def,
    ...storedInner(def, stored),
    ...(def.checks === undefined ? {} : { checks }),
  } as typeof schema.def);
};

/** The schema of a value that was already parsed: the same, minus transforms. */
const storedSchemaOf = (schema: z.ZodType): z.ZodType => {
  const known = storedSchemas.get(schema);
  if (known !== undefined) {
    return known;
  }
  // A schema can reach itself through a getter, so the parts built below may ask
  // for this one before it exists. They get a schema that looks it up later.
  const built: { schema?: z.ZodType } = {};
  storedSchemas.set(
    schema,
    z.lazy(() => built.schema ?? schema)
  );
  built.schema = buildStoredSchema(schema, storedSchemaOf);
  storedSchemas.set(schema, built.schema);
  return built.schema;
};

/**
 * Restore with the branch that the value came from. When several branches
 * accept the value, nothing tells which one that was, so it only gets back the
 * dates that a transform returns and no field of one branch is filled in.
 */
const restoreUnion = (
  schema: z.ZodType,
  value: unknown,
  restore: (schema: z.ZodType, item?: unknown) => unknown
): unknown => {
  const { options } = defOf(schema);
  const accepting = options.filter(
    (option) => tryParse(option, value) !== undefined
  );
  if (accepting.length > 1) {
    return reviveLike(tryParse(schema, value)?.data, value);
  }
  if (accepting[0] !== undefined) {
    return restore(accepting[0], value);
  }
  const fitting = options
    .map((option) => ({ option, restored: restore(option, value) }))
    .filter(
      ({ option, restored }) =>
        tryParse(storedSchemaOf(option), restored) !== undefined
    );
  // Any value fits a branch that is transformed as a whole, so that says little.
  // Such a branch comes last, unless it accepts the value as an input.
  const match =
    fitting.find(
      ({ option, restored }) => tryParse(option, restored) !== undefined
    ) ??
    fitting.find(({ option }) => !fitsAnyValue(option)) ??
    fitting[0];
  return match === undefined ? value : match.restored;
};

/**
 * Restore a value that `next` may have changed after the schema that `restored`
 * comes from. Only `next` runs again. What is in front of it already ran, and
 * may no longer accept its own result.
 */
const restoreThrough = (
  value: unknown,
  restored: unknown,
  next: z.ZodType
): unknown => {
  const parsed = tryParse(next, restored)?.data;
  return fillLike(parsed, restored, reviveLike(parsed, value));
};

const restoreByType = (
  schema: z.ZodType,
  value: unknown,
  restore: (schema: z.ZodType, item?: unknown) => unknown
): unknown => {
  const def = defOf(schema);
  if (innerSchemaTypes.has(def.type)) {
    return restore(def.innerType, value);
  }
  switch (def.type) {
    case 'array': {
      return Array.isArray(value)
        ? value.map((item) => restore(def.element, item))
        : value;
    }
    case 'date': {
      return reviveDate(value);
    }
    case 'intersection': {
      return restore(def.right, restore(def.left, value));
    }
    case 'lazy': {
      return restore(def.getter(), value);
    }
    case 'object': {
      return isPlainObject(value) ? restoreObject(def, value, restore) : value;
    }
    case 'pipe': {
      // A codec changes the value between its two sides on purpose.
      if (def.transform !== undefined) {
        return restore(def.out, value);
      }
      const restored = restoreThrough(value, restore(def.in, value), def.out);
      return defOf(def.out).type === 'transform'
        ? restored
        : restore(def.out, restored);
    }
    case 'record': {
      return isPlainObject(value)
        ? restoreObject(recordFields(def), value, restore)
        : value;
    }
    case 'tuple': {
      return Array.isArray(value) ? restoreTuple(def, value, restore) : value;
    }
    case 'union': {
      return restoreUnion(schema, value, restore);
    }
    default: {
      return value;
    }
  }
};

/**
 * Bring a stored value back to what was saved: dates become dates again, and a
 * field the row lacks gets what the schema gives a field left out of the input.
 */
const restoreValue = (schema: z.ZodType, value?: unknown): unknown => {
  if (value === undefined) {
    return tryParse(schema, value)?.data;
  }
  const rewrite = (defOf(schema).checks ?? []).filter(isRewrite);
  const restored = restoreByType(schema, value, restoreValue);
  return rewrite.length === 0
    ? restored
    : restoreThrough(value, restored, z.any().check(...rewrite));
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
 * Parses the `supplied` fields, and a field that neither side has as a field
 * left out of the input. Every other field keeps the value it has. Checks on
 * the whole entity run on the result.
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
  const { catchall, shape } = defOf(schema);
  const merged: Record<string, unknown> = {};
  const issues: { readonly message: string }[] = [];
  const fields = new Set([
    ...Object.keys(shape),
    ...Object.keys(stored),
    ...Object.keys(supplied),
  ]);
  for (const field of fields) {
    const fieldSchema = Object.hasOwn(shape, field) ? shape[field] : catchall;
    // An object without a catchall leaves out the fields it does not name.
    if (fieldSchema === undefined) {
      continue;
    }
    if (!Object.hasOwn(supplied, field) && stored[field] !== undefined) {
      merged[field] = stored[field];
      continue;
    }
    const parsed = fieldSchema.safeParse(supplied[field]);
    if (!parsed.success) {
      issues.push(
        ...parsed.error.issues.map((issue) => ({
          ...issue,
          path: [field, ...issue.path],
        }))
      );
    } else if (parsed.data !== undefined) {
      merged[field] = parsed.data;
    }
  }
  if (issues.length > 0) {
    return { issues, success: false };
  }
  const checked = z
    .any()
    .check(...storedChecks(defOf(schema)))
    .safeParse(merged);
  return checked.success
    ? { data: merged, success: true }
    : { issues: checked.error.issues, success: false };
};
