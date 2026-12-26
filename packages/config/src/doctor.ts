/**
 * Config doctor — structured field reports for a config object against a schema.
 *
 * Reports which fields are valid, missing, using defaults, deprecated, or invalid.
 */

import type { z } from 'zod';

import { collectConfigMeta } from './collect.js';
import { getDefault } from './derive/helpers.js';
import {
  coerceEnvValue,
  enterObject,
  getSchemaAtPath,
  isZodContainer,
  isZodObject,
  readEnvValue,
  startObjectWalk,
  unwrapToBase,
  zodDef,
} from './zod-utils.js';
import type { ObjectWalk } from './zod-utils.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Validation status for a single config field. */
export interface ConfigFieldReport {
  readonly path: string;
  readonly status: 'valid' | 'missing' | 'invalid' | 'deprecated' | 'default';
  readonly message: string;
  readonly value?: unknown;
}

/** Aggregated result from checking config against a schema. */
export interface ConfigReport {
  readonly fields: readonly ConfigFieldReport[];
  readonly valid: boolean;
}

// ---------------------------------------------------------------------------
// Helpers (defined before consumers)
// ---------------------------------------------------------------------------

/** Set a value at a dot-separated path, creating intermediate objects. */
const setAtPath = (
  obj: Record<string, unknown>,
  path: string,
  value: unknown
): void => {
  const parts = path.split('.');
  let current: Record<string, unknown> = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const part = parts[i] as string;
    const next = current[part];
    const nested =
      typeof next === 'object' && next !== null
        ? (next as Record<string, unknown>)
        : {};
    current[part] = nested;
    current = nested;
  }
  const lastPart = parts.at(-1) as string;
  current[lastPart] = value;
};

/** Build values object with env overrides applied. */
const applyEnvToValues = (
  values: Record<string, unknown>,
  schema: z.ZodObject<Record<string, z.ZodType>>,
  envVars: Record<string, string | undefined>
): Record<string, unknown> => {
  const meta = collectConfigMeta(schema);
  const result = structuredClone(values) as Record<string, unknown>;
  for (const [path, fieldMeta] of meta) {
    const fieldSchema = getSchemaAtPath(schema, path);
    const envName = fieldMeta.env;
    const envValue = envName
      ? readEnvValue(envVars, envName, fieldSchema)
      : undefined;
    if (!envName || envValue === undefined) {
      continue;
    }
    if (fieldSchema && isZodContainer(fieldSchema)) {
      continue;
    }
    setAtPath(
      result,
      path,
      fieldSchema ? coerceEnvValue(envValue, fieldSchema) : envValue
    );
  }
  return result;
};

// ---------------------------------------------------------------------------
// Schema walking
// ---------------------------------------------------------------------------

type ConfigValues = Record<string, unknown>;

/** The values found for an object. */
interface ObjectValues {
  /** Whether they come from the default of an absent object. */
  readonly fromDefault: boolean;
  readonly values: ConfigValues;
}

/** An object to walk. */
interface ObjectEntry extends ObjectValues, ObjectWalk {
  readonly path: string;
}

/** A leaf field with its value. */
interface LeafEntry {
  readonly path: string;
  readonly schema: z.ZodType;
  readonly fromDefault: boolean;
  readonly value: unknown;
}

const asValues = (value: unknown): ConfigValues =>
  typeof value === 'object' && value !== null ? (value as ConfigValues) : {};

/** Whether a value stands where an object belongs. */
const isMisplaced = (schema: z.ZodType, value: unknown): boolean =>
  value === null
    ? !schema.safeParse(null).success
    : value !== undefined &&
      (typeof value !== 'object' || Array.isArray(value));

/** Validate a single field value against its schema. */
const validateFieldValue = (
  path: string,
  fieldSchema: z.ZodType,
  value: unknown
): ConfigFieldReport => {
  const result = fieldSchema.safeParse(value);
  if (result.success) {
    return { message: 'OK', path, status: 'valid', value };
  }
  const issue = result.error?.issues?.[0];
  const msg = issue ? issue.message : 'Invalid value';
  return { message: msg, path, status: 'invalid', value };
};

/** Classify a single field and produce a diagnostic. */
const classifyField = (
  { fromDefault, path, schema: fieldSchema, value }: LeafEntry,
  deprecatedMeta: Map<string, string>
): ConfigFieldReport => {
  if (fromDefault) {
    return { message: 'Using default value', path, status: 'default', value };
  }

  if (isZodObject(fieldSchema)) {
    // The value may be a secret in the wrong place, so leave it out.
    const { value: _value, ...report } = validateFieldValue(
      path,
      fieldSchema,
      value
    );
    return report;
  }

  const deprecationMsg = deprecatedMeta.get(path);

  if (deprecationMsg && value !== undefined) {
    return { message: deprecationMsg, path, status: 'deprecated', value };
  }

  const unset = value === undefined ? getDefault(fieldSchema) : undefined;
  if (unset?.has) {
    return {
      message: 'Using default value',
      path,
      status: 'default',
      value: unset.value,
    };
  }

  if (value === undefined && !fieldSchema.safeParse(value).success) {
    return {
      message: `Required field "${path}" is missing`,
      path,
      status: 'missing',
    };
  }

  return validateFieldValue(path, fieldSchema, value);
};

/** Collect deprecated metadata paths from config meta. */
const collectDeprecatedPaths = (
  schema: z.ZodObject<Record<string, z.ZodType>>
): Map<string, string> => {
  const meta = collectConfigMeta(schema);
  const result = new Map<string, string>();
  for (const [path, fieldMeta] of meta) {
    if (fieldMeta.deprecated) {
      result.set(path, fieldMeta.deprecated);
    }
  }
  return result;
};

/** A default is used as authored, so an object absent from it stays absent. */
const resolveDefaultedValues = (value: unknown): ObjectValues | undefined =>
  value === null || value === undefined
    ? undefined
    : { fromDefault: true, values: asValues(value) };

/**
 * Resolve the values of a nested object field the way parsing would: an absent
 * object takes its default, and one that may be absent or null has no fields
 * to report.
 */
const resolveObjectValues = (
  fieldSchema: z.ZodType,
  value: unknown
): ObjectValues | undefined => {
  const base = unwrapToBase(fieldSchema);
  let current = fieldSchema;
  let mayBeAbsent = false;
  while (current !== base) {
    const def = zodDef(current);
    if (value === undefined && def['type'] === 'default') {
      return resolveDefaultedValues(def['defaultValue']);
    }
    mayBeAbsent ||=
      (value === undefined && def['type'] === 'optional') ||
      (value === null && def['type'] === 'nullable');
    current = def['innerType'] as z.ZodType;
  }
  return mayBeAbsent
    ? undefined
    : { fromDefault: false, values: asValues(value) };
};

/** Walk an object shape and enqueue leaf fields or nested objects. */
const walkShape = (
  entry: ObjectEntry,
  queue: ObjectEntry[],
  leaves: LeafEntry[]
): void => {
  const shape = zodDef(entry.schema)['shape'] as Record<string, z.ZodType>;
  for (const [key, schema] of Object.entries(shape)) {
    const path = entry.path ? `${entry.path}.${key}` : key;
    const value = entry.values[key];
    if (
      !isZodObject(schema) ||
      (!entry.fromDefault && isMisplaced(schema, value))
    ) {
      leaves.push({ fromDefault: entry.fromDefault, path, schema, value });
      continue;
    }
    const nested = entry.fromDefault
      ? resolveDefaultedValues(value)
      : resolveObjectValues(schema, value);
    if (!nested) {
      continue;
    }
    const walk = enterObject(schema, entry);
    if (walk) {
      queue.push({ ...nested, ...walk, path });
    } else if (value === undefined) {
      // An object that requires another of itself has no end to report.
      leaves.push({ fromDefault: false, path, schema, value });
    } else {
      queue.push({ ...nested, ...startObjectWalk(schema), path });
    }
  }
};

/** Collect all leaf fields from a schema, walking nested objects iteratively. */
const collectLeaves = (
  schema: z.ZodType,
  values: ConfigValues
): LeafEntry[] => {
  const queue: ObjectEntry[] = [
    { fromDefault: false, path: '', values, ...startObjectWalk(schema) },
  ];
  const leaves: LeafEntry[] = [];

  for (let entry = queue.pop(); entry; entry = queue.pop()) {
    walkShape(entry, queue, leaves);
  }

  return leaves;
};

const isFailing = ({ status }: ConfigFieldReport): boolean =>
  status === 'missing' || status === 'invalid';

/**
 * Add what only an object as a whole can reject, such as an unknown key of a
 * strict object or a rule across its fields.
 */
const withObjectIssues = (
  schema: z.ZodType,
  values: ConfigValues,
  fields: readonly ConfigFieldReport[]
): ConfigFieldReport[] => {
  const reports = new Map(fields.map((report) => [report.path, report]));
  const issues = schema.safeParse(values).error?.issues ?? [];
  for (const { code, message, path: segments } of issues) {
    const path = segments.map(String).join('.');
    // A missing object is already reported by its missing fields.
    const reported =
      code === 'invalid_type' &&
      fields.some(
        (report) => isFailing(report) && report.path.startsWith(`${path}.`)
      );
    if (reported || reports.get(path)?.status === 'invalid') {
      continue;
    }
    const field = fields.find(
      (report) => path === report.path || path.startsWith(`${report.path}.`)
    );
    if (!field) {
      // The value may hold a secret, so leave it out.
      reports.set(path, { message, path, status: 'invalid' });
    } else if (!isFailing(field)) {
      reports.set(field.path, { ...field, message, status: 'invalid' });
    }
  }
  return [...reports.values()];
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Check a config object against a schema and return structured field reports.
 *
 * Reports which fields are valid, missing, using defaults, deprecated, or invalid.
 */
export const checkConfig = <T extends z.ZodType>(
  schema: T,
  values: Record<string, unknown>,
  options?: { readonly env?: Record<string, string | undefined> }
): ConfigReport => {
  const objSchema = schema as unknown as z.ZodObject<Record<string, z.ZodType>>;
  const effectiveValues = options?.env
    ? applyEnvToValues(values, objSchema, options.env)
    : values;

  const deprecatedMeta = collectDeprecatedPaths(objSchema);
  const fields = withObjectIssues(
    objSchema,
    effectiveValues,
    collectLeaves(objSchema, effectiveValues).map((leaf) =>
      classifyField(leaf, deprecatedMeta)
    )
  );

  return { fields, valid: !fields.some(isFailing) };
};
