import { isDeepStrictEqual } from 'node:util';
import {
  blobRefJsonSchema,
  isPlainObject,
  ValidationError,
} from '@ontrails/core';

type Schema = Readonly<Record<string, unknown>>;

const annotations = new Set([
  'description',
  'title',
  'default',
  'examples',
  '$schema',
]);

const unsupported = (path: string): never => {
  throw new ValidationError(`Cannot project the client contract at ${path}`);
};

const assertKeywords = (
  schema: Schema,
  path: string,
  allowed: readonly string[]
) => {
  for (const key of Object.keys(schema)) {
    if (!(annotations.has(key) || allowed.includes(key))) {
      unsupported(`${path}.${key}`);
    }
  }
};

const isLiteral = (value: unknown) =>
  value === null ||
  typeof value === 'string' ||
  typeof value === 'boolean' ||
  Number.isFinite(value);

const literal = (value: unknown, path: string, type?: unknown): string => {
  if (
    !isLiteral(value) ||
    (type !== undefined && type !== (value === null ? 'null' : typeof value))
  ) {
    return unsupported(path);
  }
  return JSON.stringify(value);
};

export const objectFields = (schema: Schema, path: string) => {
  const { properties = {}, required = [] } = schema;
  if (
    schema['type'] !== 'object' ||
    !isPlainObject(properties) ||
    !Array.isArray(required) ||
    required.some(
      (field) => typeof field !== 'string' || !Object.hasOwn(properties, field)
    )
  ) {
    return unsupported(path);
  }
  if (Object.hasOwn(properties, '__proto__')) {
    return unsupported(`${path}.properties.__proto__`);
  }
  return { properties, required: required as string[] };
};

const objectType = (schema: Schema, path: string, request: boolean): string => {
  assertKeywords(schema, path, [
    'type',
    'properties',
    'required',
    'additionalProperties',
  ]);
  const { properties, required } = objectFields(schema, path);
  // V5 uses the same descriptor for raw blobs and plain descriptor objects.
  // A JSON client cannot infer which wire response it will receive.
  if (isDeepStrictEqual(properties, blobRefJsonSchema.properties)) {
    throw new ValidationError(
      `Cannot project a BlobRef descriptor at ${path} without a response mode`
    );
  }
  const extra = schema['additionalProperties'];
  if (
    (request && extra === true) ||
    (extra !== undefined && typeof extra !== 'boolean')
  ) {
    return unsupported(`${path}.additionalProperties`);
  }
  const fields = Object.keys(properties)
    .toSorted()
    .map((key) => {
      // eslint-disable-next-line no-use-before-define -- object fields recurse into the same schema renderer
      const field = renderType(properties[key], `${path}.properties.${key}`);
      return `readonly ${JSON.stringify(key)}${required.includes(key) ? '' : '?'}: ${field}`;
    });
  if (fields.length === 0) {
    return extra === false || (request && extra !== true)
      ? 'Record<string, never>'
      : 'Record<string, unknown>';
  }
  if (extra === true) {
    fields.push('readonly [key: string]: unknown');
  }
  return `{ ${fields.join('; ')} }`;
};

export const renderType = (
  value: unknown,
  path: string,
  request = false
): string => {
  if (!isPlainObject(value)) {
    return unsupported(path);
  }
  const { type, enum: choices, anyOf } = value;
  if (choices !== undefined) {
    assertKeywords(value, path, ['type', 'enum']);
    if (!Array.isArray(choices) || choices.length === 0) {
      return unsupported(path);
    }
    return choices.map((item) => literal(item, path, type)).join(' | ');
  }
  if (Object.hasOwn(value, 'const')) {
    assertKeywords(value, path, ['type', 'const']);
    return literal(value['const'], path, type);
  }
  if (anyOf !== undefined) {
    assertKeywords(value, path, ['anyOf']);
    if (!Array.isArray(anyOf) || anyOf.length === 0) {
      return unsupported(path);
    }
    return anyOf
      .map((item, index) => renderType(item, `${path}.anyOf[${index}]`))
      .join(' | ');
  }
  if (type === 'object') {
    return objectType(value, path, request);
  }
  if (type === 'array') {
    assertKeywords(value, path, ['type', 'items']);
    return `readonly (${renderType(value['items'], `${path}.items`)})[]`;
  }
  assertKeywords(value, path, ['type']);
  if (type === undefined) {
    return 'unknown';
  }
  if (type === 'integer') {
    return 'number';
  }
  if (
    type === 'string' ||
    type === 'number' ||
    type === 'boolean' ||
    type === 'null'
  ) {
    return type;
  }
  return unsupported(`${path}.type`);
};
