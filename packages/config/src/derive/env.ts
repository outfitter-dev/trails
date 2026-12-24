/**
 * `.env.example` file generation from Zod schema `env()` bindings.
 *
 * Lists each env var with its type, nonsecret default, and secret annotation.
 * Returns an empty string when no env bindings are present.
 */
import type { z } from 'zod';

import { collectConfigMeta } from '../collect.js';

import { collectSensitivePaths } from '../sensitive-fields.js';
import { isZodContainer, zodDef } from '../zod-utils.js';

import {
  commentLines,
  formatValue,
  getDefault,
  getDescription,
  deriveFieldByPath,
  unwrap,
  zodTypeName,
  zodTypeToJsonSchema,
} from './helpers.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Map Zod type names to human-readable type labels. */
const typeLabel = (schema: z.ZodType): string => {
  const typeName = zodTypeName(unwrap(schema));
  return zodTypeToJsonSchema[typeName] ?? typeName;
};

/** Build the type annotation comment for an env entry. */
const envTypeAnnotation = (
  fieldSchema: z.ZodType,
  secret: boolean,
  info: ReturnType<typeof getDefault>
): string => {
  const parts = [`type: ${typeLabel(fieldSchema)}`];
  if (secret) {
    parts.push('secret');
  } else if (info.has) {
    parts.push(`default: ${formatValue(info.value)}`);
  }
  return `# ${parts.join(', ')}`;
};

/** Whether the field accepts being unset, through a default or `.optional()`. */
const acceptsUnset = (schema: z.ZodType): boolean => {
  let current: z.ZodType | undefined = schema;
  while (current) {
    const def = zodDef(current);
    if (['default', 'optional', 'prefault'].includes(def['type'] as string)) {
      return true;
    }
    current = def['innerType'] as z.ZodType | undefined;
  }
  return false;
};

/** Format a value for a dotenv file, quoting only when it needs it. */
const formatEnvValue = (value: unknown): string => {
  const text = String(value);
  if (/^[\w./:@+,-]*$/.test(text)) {
    return text;
  }
  return /['\n\r]/.test(text) ? JSON.stringify(text) : `'${text}'`;
};

/**
 * Format the assignment. A field that accepts being unset is commented out, so
 * a copied file keeps the schema default instead of setting an empty value.
 */
const envAssignment = (
  envVar: string,
  fieldSchema: z.ZodType,
  info: ReturnType<typeof getDefault>
): string => {
  const line = `${envVar}=${info.has ? formatEnvValue(info.value) : ''}`;
  return acceptsUnset(fieldSchema) ? `# ${line}` : line;
};

/** Format a single env var entry. */
const envEntry = (
  envVar: string,
  fieldSchema: z.ZodType,
  secret: boolean
): readonly string[] => {
  const info = secret ? ({ has: false } as const) : getDefault(fieldSchema);
  const lines: string[] = [];
  const desc = getDescription(fieldSchema);
  if (desc) {
    lines.push(...commentLines(desc, '#'));
  }
  lines.push(
    envTypeAnnotation(fieldSchema, secret, info),
    envAssignment(envVar, fieldSchema, info)
  );
  return lines;
};

/** Collect env entries from config metadata. */
const collectEnvEntries = (
  schema: z.ZodObject<Record<string, z.ZodType>>
): readonly string[] => {
  const sensitivePaths = collectSensitivePaths(schema);
  const entries: string[] = [];
  for (const [path, fieldMeta] of collectConfigMeta(schema)) {
    if (!fieldMeta.env) {
      continue;
    }
    const fieldSchema = deriveFieldByPath(schema, path);
    if (!fieldSchema) {
      continue;
    }
    if (isZodContainer(fieldSchema)) {
      continue;
    }
    entries.push(
      ...envEntry(fieldMeta.env, fieldSchema, sensitivePaths.has(path))
    );
    entries.push('');
  }
  return entries;
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Generate a `.env.example` file from `env()` bindings in the schema.
 *
 * Lists each env var with its type, nonsecret default, and secret annotation.
 * Returns an empty string when no env bindings are present.
 */
export const deriveConfigEnvExample = (
  schema: z.ZodObject<Record<string, z.ZodType>>
): string => {
  const entries = collectEnvEntries(schema);
  return entries.length === 0 ? '' : entries.join('\n');
};
