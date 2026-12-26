import { globalRegistry } from 'zod';
import type { z } from 'zod';

import { zodDef } from '../zod-utils.js';

// ---------------------------------------------------------------------------
// Schema introspection helpers
// ---------------------------------------------------------------------------

/** Unwrap `.default()`, `.optional()`, `.nullable()` to reach the inner type. */
export const unwrap = (schema: z.ZodType): z.ZodType => {
  let current = schema;
  while (true) {
    const def = current.def as unknown as Record<string, unknown>;
    const inner = def['innerType'] as z.ZodType | undefined;
    if (!inner) {
      return current;
    }
    current = inner;
  }
};

/** Read the Zod type discriminant from a schema's def. */
export const zodTypeName = (schema: z.ZodType): string => {
  const def = schema.def as unknown as Record<string, unknown>;
  return (def['type'] as string) ?? 'unknown';
};

/** Walk the registry up through wrappers to find a metadata key. */
export const walkRegistryKey = (
  schema: z.ZodType,
  key: string
): unknown | undefined => {
  let current: z.ZodType | undefined = schema;
  while (current) {
    const meta = globalRegistry.get(current) as
      | Record<string, unknown>
      | undefined;
    if (meta?.[key] !== undefined) {
      return meta[key];
    }
    const def = current.def as unknown as Record<string, unknown>;
    current = def['innerType'] as z.ZodType | undefined;
  }
  return undefined;
};

/** Get the description from the global registry for a schema or its inner type. */
export const getDescription = (schema: z.ZodType): string | undefined =>
  walkRegistryKey(schema, 'description') as string | undefined;

/** Get the deprecation message from the config meta for a field. */
export const getDeprecation = (schema: z.ZodType): string | undefined =>
  walkRegistryKey(schema, 'deprecationMessage') as string | undefined;

/** The schema that reads the input next, inside a wrapper or a pipe. */
const nextInputSchema = (schema: z.ZodType): z.ZodType | undefined => {
  const def = zodDef(schema);
  // `z.preprocess()` is a pipe that starts with a bare transform.
  const input = def['in'] as z.ZodType | undefined;
  const next = input && zodTypeName(input) === 'transform' ? def['out'] : input;
  return (def['innerType'] ?? next) as z.ZodType | undefined;
};

/** Unwrap to the schema that reads the input itself. */
export const unwrapInput = (schema: z.ZodType): z.ZodType => {
  let current = schema;
  for (
    let next = nextInputSchema(current);
    next;
    next = nextInputSchema(current)
  ) {
    current = next;
  }
  return current;
};

/** Find a wrapper that decides what an unset field becomes. */
const findUnsetWrapper = (
  schema: z.ZodType,
  types: ReadonlySet<string>
): z.ZodType | undefined => {
  let current: z.ZodType | undefined = schema;
  // `.nonoptional()` rejects an unset field whatever it wraps.
  while (current && zodTypeName(current) !== 'nonoptional') {
    if (types.has(zodTypeName(current))) {
      return current;
    }
    current = nextInputSchema(current);
  }
  return undefined;
};

const DEFAULT_TYPES = new Set(['default', 'prefault']);
const FILLED_TYPES = new Set([...DEFAULT_TYPES, 'catch']);

/** Whether the schema has a default, without computing it. */
export const hasDefault = (schema: z.ZodType): boolean =>
  findUnsetWrapper(schema, DEFAULT_TYPES) !== undefined;

/** Whether an unset field may already have a value when a pipe's first stage ends. */
const mayFillUnset = (schema: z.ZodType): boolean => {
  const next = nextInputSchema(schema);
  const out = zodDef(schema)['out'] as z.ZodType | undefined;
  return (
    FILLED_TYPES.has(zodTypeName(schema)) ||
    (out !== undefined && zodTypeName(out) === 'transform') ||
    (next !== undefined && mayFillUnset(next))
  );
};

/** Whether the field accepts being unset. */
export const acceptsUnset = (schema: z.ZodType): boolean => {
  const type = zodTypeName(schema);
  if (type === 'optional' || FILLED_TYPES.has(type)) {
    return true;
  }
  const next = nextInputSchema(schema);
  if (type === 'nonoptional' || !next || !acceptsUnset(next)) {
    return false;
  }
  // The second stage of a pipe reads the unset value too, unless it was filled.
  const out = zodDef(schema)['out'] as z.ZodType | undefined;
  return (
    out === undefined ||
    out === next ||
    mayFillUnset(schema) ||
    acceptsUnset(out)
  );
};

/** Get the default value from a schema, on any of its wrappers. */
export const getDefault = (
  schema: z.ZodType
): { has: false } | { has: true; value: unknown } => {
  const wrapper = findUnsetWrapper(schema, DEFAULT_TYPES);
  return wrapper
    ? { has: true, value: zodDef(wrapper)['defaultValue'] }
    : { has: false };
};

/** Check whether a schema (or its inner type) is a ZodObject. */
export const isObjectType = (schema: z.ZodType): boolean => {
  const inner = unwrap(schema);
  const def = inner.def as unknown as Record<string, unknown>;
  return def['type'] === 'object' && 'shape' in def;
};

/** Get the shape of a ZodObject, unwrapping wrappers first. */
export const getObjectShape = (
  schema: z.ZodType
): Record<string, z.ZodType> | undefined => {
  const inner = unwrap(schema);
  const def = inner.def as unknown as Record<string, unknown>;
  if (def['type'] !== 'object' || !('shape' in def)) {
    return undefined;
  }
  return (inner as z.ZodObject<Record<string, z.ZodType>>).shape as Record<
    string,
    z.ZodType
  >;
};

/** The object schemas around a field. */
export type Ancestors = ReadonlySet<z.ZodType>;

/** Whether the field holds one of the objects around it. */
export const isRecursiveField = (
  schema: z.ZodType,
  ancestors: Ancestors
): boolean => ancestors.has(unwrap(schema));

/** The objects around the fields of this object. */
export const withAncestor = (
  schema: z.ZodType,
  ancestors: Ancestors = new Set()
): Ancestors => new Set([...ancestors, unwrap(schema)]);

/** Resolve a dot-separated path to the field schema within an object. */
export const deriveFieldByPath = (
  schema: z.ZodObject<Record<string, z.ZodType>>,
  path: string
): z.ZodType | undefined => {
  const parts = path.split('.');
  let current: z.ZodType = schema;

  for (const part of parts) {
    const shape = getObjectShape(current);
    if (!shape?.[part]) {
      return undefined;
    }
    current = shape[part];
  }

  return current;
};

// ---------------------------------------------------------------------------
// Value formatting helpers
// ---------------------------------------------------------------------------

/**
 * Format a value as JSON, which YAML and JSONC also read. TOML agrees for
 * strings, numbers, booleans, and arrays of them.
 */
export const formatValue = (value: unknown): string =>
  typeof value === 'bigint' ? String(value) : JSON.stringify(value);

/** Format a key for TOML or YAML, quoting anything but a plain word. */
export const formatKey = (key: string): string =>
  /^[A-Za-z_][\w-]*$/.test(key) ? key : JSON.stringify(key);

/** Prefix every line of a comment, so none of them is read as content. */
export const commentLines = (text: string, prefix: string): readonly string[] =>
  text.split(/\r\n|\r|\n/).map((line) => `${prefix} ${line}`.trimEnd());

/** Get the display value for a field (default or empty placeholder). */
export const fieldValue = (schema: z.ZodType): unknown => {
  const info = getDefault(schema);
  return info.has ? info.value : '';
};

/** Collect comment lines for a field (description + deprecation). */
export const fieldComments = (
  schema: z.ZodType,
  prefix: string
): readonly string[] => {
  const lines: string[] = [];
  const desc = getDescription(schema);
  if (desc) {
    lines.push(...commentLines(desc, prefix));
  }
  const dep = getDeprecation(schema);
  if (dep) {
    lines.push(...commentLines(`DEPRECATED: ${dep}`, prefix));
  }
  return lines;
};

/** Append comment lines to an output array. */
export const pushComments = (
  lines: string[],
  comments: readonly string[],
  indent: string
): void => {
  for (const c of comments) {
    lines.push(`${indent}${c}`);
  }
};

/** Map a Zod type name to a JSON Schema type. */
export const zodTypeToJsonSchema: Record<string, string> = {
  boolean: 'boolean',
  number: 'number',
  string: 'string',
};
