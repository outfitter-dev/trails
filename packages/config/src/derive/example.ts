/**
 * Config example file generation in multiple formats.
 *
 * Produces TOML, JSON, JSONC, and YAML example files from a Zod schema,
 * with defaults shown and deprecated fields annotated.
 */
import type { z } from 'zod';

import { isDeclaredSecret, isSensitive } from '../sensitive-fields.js';

import {
  acceptsUnset,
  fieldComments,
  fieldValue,
  formatKey,
  formatValue,
  getObjectShape,
  hasDefault,
  isRecursiveField,
  pushComments,
  withAncestor,
  zodTypeName,
} from './helpers.js';
import type { Ancestors } from './helpers.js';

// ---------------------------------------------------------------------------
// Field tree
// ---------------------------------------------------------------------------

/** One field of the example file: a value, or a nested object of fields. */
interface ExampleField {
  readonly fields?: readonly ExampleField[];
  readonly key: string;
  readonly schema: z.ZodType;
  /** Default value, or an empty placeholder when there is none. */
  readonly value: unknown;
  /**
   * A secret default, or the default of an object that holds a secret. Its key
   * is commented out, or left out of JSON, so the file still reads back as the
   * schema defaults without showing the value. An object inside itself is
   * withheld too, because listing its fields would never end.
   */
  readonly withheld: boolean;
}

/** The defaults an object around some fields sets for them. */
type ObjectDefaults = Readonly<Record<string, unknown>>;

/** Read the default of an object, unless it could hold a secret. */
const objectDefault = (
  schema: z.ZodType,
  outer: unknown,
  secret: boolean
): unknown => {
  if (secret || isSensitive(schema)) {
    return undefined;
  }
  return outer === undefined ? fieldValue(schema) : outer;
};

const asObjectDefaults = (value: unknown): ObjectDefaults =>
  typeof value === 'object' && value !== null ? (value as ObjectDefaults) : {};

/** Whether the fields can all stay unset without the object's own default. */
const fieldsStandAlone = (
  shape: Record<string, z.ZodType>,
  ancestors: Ancestors
): boolean =>
  Object.values(shape).every((schema) => {
    const nested = getObjectShape(schema);
    return (
      acceptsUnset(schema) ||
      (nested !== undefined &&
        !isRecursiveField(schema, ancestors) &&
        fieldsStandAlone(nested, withAncestor(schema, ancestors)))
    );
  });

/**
 * Whether the values of an object with a secret come from its own default,
 * which can't be shown. Listing the fields would replace that default with
 * blanks. A prefault such as `{}` still reads the defaults of the fields.
 */
const withholdsObject = (
  schema: z.ZodType,
  shape: Record<string, z.ZodType>,
  secret: boolean
): boolean =>
  hasDefault(schema) &&
  (secret || isSensitive(schema)) &&
  !(
    zodTypeName(schema) === 'prefault' &&
    fieldsStandAlone(shape, withAncestor(schema))
  );

/** Resolve the fields of an object, withholding defaults inside a secret one. */
const collectFields = (
  shape: Record<string, z.ZodType>,
  ancestors: Ancestors,
  secret = false,
  defaults: ObjectDefaults = {}
): readonly ExampleField[] =>
  Object.entries(shape).map(([key, schema]) => {
    const outer = Object.hasOwn(defaults, key) ? defaults[key] : undefined;
    const nested = getObjectShape(schema);
    if (nested) {
      if (
        isRecursiveField(schema, ancestors) ||
        withholdsObject(schema, nested, secret)
      ) {
        return { key, schema, value: '', withheld: true };
      }
      const value = objectDefault(schema, outer, secret);
      if (value === null) {
        return { key, schema, value, withheld: false };
      }
      const fields = collectFields(
        nested,
        withAncestor(schema, ancestors),
        secret || isDeclaredSecret(schema),
        asObjectDefaults(value)
      );
      return { fields, key, schema, value: '', withheld: false };
    }
    if (secret || isSensitive(schema)) {
      // Look for a default without reading it, so a computed secret never runs.
      return { key, schema, value: '', withheld: hasDefault(schema) };
    }
    const value = outer === undefined ? fieldValue(schema) : outer;
    return { key, schema, value, withheld: false };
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
  for (const { fields: nested, key, schema, value, withheld } of fields) {
    if (withheld) {
      pushComments(lines, fieldComments(schema, '#'), '');
      lines.push(`# ${formatKey(key)} =`);
    } else if (!nested) {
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
    fields
      .filter(({ withheld }) => !withheld)
      .map(({ fields: nested, key, value }) => [
        key,
        nested ? buildJsonObject(nested) : value,
      ])
  );

const formatJson = (fields: readonly ExampleField[]): string =>
  `${JSON.stringify(buildJsonObject(fields), null, 2)}\n`;

const formatJsonc = (fields: readonly ExampleField[]): string => {
  const lines: string[] = ['{'];
  const lastShown = fields.findLastIndex(({ withheld }) => !withheld);
  for (const [index, field] of fields.entries()) {
    pushComments(lines, fieldComments(field.schema, '//'), '  ');
    if (field.withheld) {
      lines.push(`  // ${JSON.stringify(field.key)}:`);
      continue;
    }
    const value = field.fields
      ? JSON.stringify(buildJsonObject(field.fields), null, 2).replaceAll(
          '\n',
          '\n  '
        )
      : formatValue(field.value);
    const comma = index === lastShown ? '' : ',';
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
  for (const { fields: nested, key, schema, value, withheld } of fields) {
    if (nested) {
      // A key with only comments below it would read as null.
      const empty = nested.every((field) => field.withheld) ? ' {}' : '';
      lines.push(`${indent}${formatKey(key)}:${empty}`);
      renderYaml(nested, lines, `${indent}  `);
    } else if (withheld) {
      pushComments(lines, fieldComments(schema, '#'), indent);
      lines.push(`${indent}# ${formatKey(key)}:`);
    } else {
      pushComments(lines, fieldComments(schema, '#'), indent);
      lines.push(`${indent}${formatKey(key)}: ${formatValue(value)}`);
    }
  }
};

const formatYaml = (fields: readonly ExampleField[]): string => {
  const lines: string[] = [];
  renderYaml(fields, lines);
  if (fields.every(({ withheld }) => withheld)) {
    lines.push('{}');
  }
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
 * annotated. A secret default is commented out, or left out of JSON.
 */
export const deriveConfigExample = (
  schema: z.ZodObject<Record<string, z.ZodType>>,
  format: ExampleFormat
): string =>
  formatters[format](
    collectFields(
      schema.shape as Record<string, z.ZodType>,
      withAncestor(schema),
      isDeclaredSecret(schema)
    )
  );
