/**
 * Config example file generation in multiple formats.
 *
 * Produces TOML, JSON, JSONC, and YAML example files from a Zod schema,
 * with defaults shown and deprecated fields annotated.
 */
import type { z } from 'zod';

import { isDeclaredSecret, isSensitive } from '../sensitive-fields.js';

import {
  fieldComments,
  fieldValue,
  formatKey,
  formatValue,
  getObjectShape,
  pushComments,
} from './helpers.js';

// ---------------------------------------------------------------------------
// Field tree
// ---------------------------------------------------------------------------

/** One field of the example file: a value, or a nested object of fields. */
interface ExampleField {
  readonly fields?: readonly ExampleField[];
  readonly key: string;
  readonly schema: z.ZodType;
  /** Default value, or an empty placeholder when absent or secret. */
  readonly value: unknown;
}

/** Resolve the fields of an object, withholding defaults inside a secret one. */
const collectFields = (
  shape: Record<string, z.ZodType>,
  secret = false
): readonly ExampleField[] =>
  Object.entries(shape).map(([key, schema]) => {
    const nested = getObjectShape(schema);
    if (nested) {
      const fields = collectFields(nested, secret || isDeclaredSecret(schema));
      return { fields, key, schema, value: '' };
    }
    const value = secret || isSensitive(schema) ? '' : fieldValue(schema);
    return { key, schema, value };
  });

// ---------------------------------------------------------------------------
// TOML generation
// ---------------------------------------------------------------------------

/** Format a value for TOML, where a table uses `=` between key and value. */
const formatTomlValue = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `[${value.map(formatTomlValue).join(', ')}]`;
  }
  if (typeof value === 'object' && value !== null && !(value instanceof Date)) {
    const entries = Object.entries(value).map(
      ([key, entry]) => `${formatKey(key)} = ${formatTomlValue(entry)}`
    );
    return `{ ${entries.join(', ')} }`;
  }
  return formatValue(value);
};

/** Render the scalar fields, then each nested object as a dotted section. */
const renderToml = (
  fields: readonly ExampleField[],
  lines: string[],
  prefix = ''
): void => {
  for (const { fields: nested, key, schema, value } of fields) {
    if (!nested) {
      pushComments(lines, fieldComments(schema, '#'), '');
      const entry = `${formatKey(key)} = ${formatTomlValue(value)}`;
      // TOML has no null, so a field that defaults to it stays unset.
      lines.push(value === null ? `# ${entry}` : entry);
    }
  }
  for (const { fields: nested, key } of fields) {
    if (nested) {
      const name = formatKey(key);
      const section = prefix ? `${prefix}.${name}` : name;
      lines.push(...(lines.length > 0 ? [''] : []), `[${section}]`);
      renderToml(nested, lines, section);
    }
  }
};

const formatToml = (fields: readonly ExampleField[]): string => {
  const lines: string[] = [];
  renderToml(fields, lines);
  return `${lines.join('\n')}\n`;
};

// ---------------------------------------------------------------------------
// JSON / JSONC generation
// ---------------------------------------------------------------------------

/** Build a plain object with default/placeholder values for JSON output. */
const buildJsonObject = (
  fields: readonly ExampleField[]
): Record<string, unknown> =>
  Object.fromEntries(
    fields.map(({ fields: nested, key, value }) => [
      key,
      nested ? buildJsonObject(nested) : value,
    ])
  );

const formatJson = (fields: readonly ExampleField[]): string =>
  `${JSON.stringify(buildJsonObject(fields), null, 2)}\n`;

const formatJsonc = (fields: readonly ExampleField[]): string => {
  const lines: string[] = ['{'];
  for (const [index, field] of fields.entries()) {
    pushComments(lines, fieldComments(field.schema, '//'), '  ');
    const value = field.fields
      ? JSON.stringify(buildJsonObject(field.fields), null, 2).replaceAll(
          '\n',
          '\n  '
        )
      : formatValue(field.value);
    const comma = index === fields.length - 1 ? '' : ',';
    lines.push(`  ${JSON.stringify(field.key)}: ${value}${comma}`);
  }
  lines.push('}');
  return `${lines.join('\n')}\n`;
};

// ---------------------------------------------------------------------------
// YAML generation
// ---------------------------------------------------------------------------

/** Render YAML fields at a given indent level. */
const renderYaml = (
  fields: readonly ExampleField[],
  lines: string[],
  indent = ''
): void => {
  for (const { fields: nested, key, schema, value } of fields) {
    if (nested) {
      lines.push(`${indent}${formatKey(key)}:`);
      renderYaml(nested, lines, `${indent}  `);
    } else {
      pushComments(lines, fieldComments(schema, '#'), indent);
      lines.push(`${indent}${formatKey(key)}: ${formatValue(value)}`);
    }
  }
};

const formatYaml = (fields: readonly ExampleField[]): string => {
  const lines: string[] = [];
  renderYaml(fields, lines);
  return `${lines.join('\n')}\n`;
};

// ---------------------------------------------------------------------------
// Format dispatch
// ---------------------------------------------------------------------------

type ExampleFormat = 'json' | 'jsonc' | 'toml' | 'yaml';

const formatters: Record<
  ExampleFormat,
  (fields: readonly ExampleField[]) => string
> = {
  json: formatJson,
  jsonc: formatJsonc,
  toml: formatToml,
  yaml: formatYaml,
};

/**
 * Generate an example config file in the specified format.
 *
 * Includes descriptions as comments, defaults shown, deprecated fields
 * annotated. Secret fields get an empty placeholder instead of their default.
 */
export const deriveConfigExample = (
  schema: z.ZodObject<Record<string, z.ZodType>>,
  format: ExampleFormat
): string =>
  formatters[format](
    collectFields(
      schema.shape as Record<string, z.ZodType>,
      isDeclaredSecret(schema)
    )
  );
