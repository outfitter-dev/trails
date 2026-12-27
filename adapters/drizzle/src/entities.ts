import { ConflictError, InternalError, ValidationError } from '@ontrails/core';
import { versionFieldName } from '@ontrails/store';
import type { AnyStoreTable, EntityOf, StoreFieldKey } from '@ontrails/store';
import {
  mergeStoredEntity,
  readStoredEntity,
} from '@ontrails/store/adapter-support';
import type { z } from 'zod';

import { deriveFieldSpec } from './fields.js';

/** Make a value for a generated text ID. */
export type GenerateIdentity = () => string;

export const cloneValue = <T>(value: T): T => structuredClone(value);

export const formatIssues = (
  issues: readonly { readonly message: string }[]
): string => issues.map((issue) => issue.message).join('; ');

export const parseEntity = <TTable extends AnyStoreTable>(
  table: TTable,
  value: unknown
): EntityOf<TTable> => {
  const read = readStoredEntity(table.schema, value);
  if (!read.success) {
    throw new InternalError(
      `Drizzle store for table "${table.name}" returned an entity that does not match the schema: ${formatIssues(read.issues)}`
    );
  }

  return read.data as EntityOf<TTable>;
};

export const normalizeWriteInput = (
  input: Record<string, unknown>
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined)
  );

/** A transform can give a value to a field that the caller left out. */
export const suppliedFields = (
  parsed: Readonly<Record<string, unknown>>,
  input: Readonly<Record<string, unknown>>
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(parsed).filter(([field]) => input[field] !== undefined)
  );

const baseFieldKind = <TTable extends AnyStoreTable>(
  table: TTable,
  field: StoreFieldKey<TTable['schema']>
): string =>
  deriveFieldSpec(
    field as string,
    table.schema.shape[field as keyof typeof table.schema.shape] as z.ZodType
  ).kind;

const TIMESTAMP_FIELD_NAMES = new Set([
  'createdAt',
  'updatedAt',
  'created_at',
  'updated_at',
]);

const ID_FIELD_SUFFIX_RE = /[Ii]d$/;

/**
 * Returns true when the given field on `table` is the framework-managed
 * version column. Used by insert and upsert paths to gate behavior that
 * only applies to versioned tables, preventing silent data loss when a
 * non-versioned table happens to have a user field named `version`.
 */
export const isVersionManagedField = <TTable extends AnyStoreTable>(
  table: TTable,
  fieldName: string
): boolean => table.versioned && fieldName === versionFieldName;

/**
 * Synthesize a value for a generated field during insert.
 *
 * The adapter recognizes these conventions for generated fields:
 *
 * - **Primary key** (`integer` type): left to the database, which counts up.
 * - **Timestamp fields** (`createdAt`, `updatedAt`, `created_at`,
 *   `updated_at`): materialized as `new Date()` (date type) or ISO 8601
 *   string (text type).
 * - **ID-like text fields** (name ends with `Id` or `id`): filled with
 *   `generateIdentity`.
 *
 * Any other generated `text` field that does not match a recognized convention
 * throws a `ValidationError` — the developer must either supply a value or
 * give the field a Zod default.
 *
 * All other generated field types fall through to `undefined`, letting the
 * schema's Zod default (if any) apply during validation.
 */
const generatedTimestamp = (kind: string): unknown =>
  kind === 'date' ? new Date() : new Date().toISOString();

const generatedTextValue = (
  tableName: string,
  fieldName: string,
  generateIdentity: GenerateIdentity
): unknown => {
  if (ID_FIELD_SUFFIX_RE.test(fieldName)) {
    return generateIdentity();
  }
  throw new ValidationError(
    `Store table "${tableName}" has a generated text field "${fieldName}" that does not match a recognized convention (timestamp or ID field). Supply a value or add a Zod default.`
  );
};

const generatedVersionValue = (tableName: string, kind: string): number => {
  if (kind === 'integer') {
    return 1;
  }

  throw new ValidationError(
    `Store table "${tableName}" has a versioned "${versionFieldName}" field of type "${kind}", but the framework requires it to be an integer. Ensure the schema uses z.number().int() for the version field.`
  );
};

const generatedFallbackValue = <TTable extends AnyStoreTable>(
  table: TTable,
  field: StoreFieldKey<TTable['schema']>,
  fieldName: string,
  kind: string,
  generateIdentity: GenerateIdentity
): unknown => {
  if (field === table.primaryKey && kind === 'integer') {
    return undefined;
  }
  if (TIMESTAMP_FIELD_NAMES.has(fieldName)) {
    return generatedTimestamp(kind);
  }
  if (kind === 'text') {
    return generatedTextValue(table.name, fieldName, generateIdentity);
  }

  throw new ValidationError(
    `Store table "${table.name}" has a generated field "${fieldName}" of unrecognized type "${kind}". Only "integer" (primary key), "text", and timestamp fields are supported as generated fields. Supply a value or add a Zod default.`
  );
};

const generatedValueForInsert = <TTable extends AnyStoreTable>(
  table: TTable,
  field: StoreFieldKey<TTable['schema']>,
  generateIdentity: GenerateIdentity
): unknown => {
  const fieldName = field as string;
  const kind = baseFieldKind(table, field);

  if (isVersionManagedField(table, fieldName)) {
    return generatedVersionValue(table.name, kind);
  }

  return generatedFallbackValue(
    table,
    field,
    fieldName,
    kind,
    generateIdentity
  );
};

/** Values for the generated fields that the input leaves out. */
const materializeGeneratedFields = <TTable extends AnyStoreTable>(
  table: TTable,
  input: Record<string, unknown>,
  generateIdentity: GenerateIdentity
): Record<string, unknown> => {
  const materialized: Record<string, unknown> = {};

  for (const field of table.generated) {
    if (input[field] !== undefined) {
      continue;
    }

    const generated = generatedValueForInsert(
      table,
      field as StoreFieldKey<TTable['schema']>,
      generateIdentity
    );
    if (generated !== undefined) {
      materialized[field] = generated;
    }
  }

  return materialized;
};

/** Complete an input that already went through one of the table's schemas. */
export const applyGeneratedInsertFields = <TTable extends AnyStoreTable>(
  table: TTable,
  input: Record<string, unknown>,
  generateIdentity: GenerateIdentity
): Record<string, unknown> => {
  const merged = mergeStoredEntity(
    table.fixtureSchema,
    input,
    materializeGeneratedFields(table, input, generateIdentity)
  );
  if (!merged.success) {
    throw new ValidationError(
      `Store table "${table.name}" insert payload is invalid after generated-field materialization: ${formatIssues(merged.issues)}`
    );
  }

  return normalizeWriteInput(merged.data);
};

export const applyGeneratedUpdateFields = <TTable extends AnyStoreTable>(
  table: TTable,
  input: Record<string, unknown>
): Record<string, unknown> => {
  const updatedAtKey = (['updatedAt', 'updated_at'] as const).find((key) =>
    table.generated.includes(key as StoreFieldKey<TTable['schema']>)
  );

  const supplied = updatedAtKey && input[updatedAtKey];
  if (!updatedAtKey || (supplied !== undefined && supplied !== null)) {
    return normalizeWriteInput(input);
  }

  const kind = baseFieldKind(
    table,
    updatedAtKey as StoreFieldKey<TTable['schema']>
  );

  const parsed = (table.schema.shape[updatedAtKey] as z.ZodType).safeParse(
    kind === 'date' ? new Date() : new Date().toISOString()
  );
  if (!parsed.success) {
    throw new ValidationError(
      `Store table "${table.name}" cannot generate "${updatedAtKey}": ${formatIssues(parsed.error.issues)}`
    );
  }
  return normalizeWriteInput({ ...input, [updatedAtKey]: parsed.data });
};

export const versionFromEntity = <TTable extends AnyStoreTable>(
  table: TTable,
  entity: EntityOf<TTable>
): number => {
  const version = (entity as Record<string, unknown>)[versionFieldName];
  if (typeof version === 'number' && Number.isInteger(version) && version > 0) {
    return version;
  }

  throw new InternalError(
    `Drizzle store for table "${table.name}" returned a versioned entity without a valid integer "${versionFieldName}" field.`
  );
};

export const versionConflictError = (
  tableName: string,
  id: string | number,
  expectedVersion: number,
  actualVersion: number | null
): ConflictError =>
  new ConflictError(
    actualVersion === null
      ? `Store table "${tableName}" expected version ${expectedVersion} for "${String(id)}" but found no existing row.`
      : `Store table "${tableName}" expected version ${expectedVersion} for "${String(id)}" but found ${actualVersion}.`
  );

export const expectedVersionFromInput = (
  input: Record<string, unknown>
): number | undefined => {
  const candidate = input[versionFieldName];
  return typeof candidate === 'number' &&
    Number.isInteger(candidate) &&
    candidate > 0
    ? candidate
    : undefined;
};

export const requireUpdateFields = (
  tableName: string,
  input: Record<string, unknown>
): Record<string, unknown> => {
  const userFields = normalizeWriteInput(input);
  if (Object.keys(userFields).length > 0) {
    return userFields;
  }

  throw new ValidationError(
    `Store table "${tableName}" update requires at least one field to set.`
  );
};
