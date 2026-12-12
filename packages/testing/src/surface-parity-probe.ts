import { z } from 'zod';

const MAX_SCHEMA_DEPTH = 8;
const MAX_ARRAY_ITEMS = 4;

const FORMAT_EXAMPLES: Readonly<Record<string, string>> = {
  date: '2000-01-01',
  'date-time': '2000-01-01T00:00:00.000Z',
  email: 'parity@example.test',
  uri: 'https://example.test/parity',
  url: 'https://example.test/parity',
  uuid: '00000000-0000-4000-8000-000000000001',
};

type JsonSchema = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const clone = (value: unknown): unknown => structuredClone(value);

const schemaValidator = (schema: JsonSchema): z.ZodType => {
  try {
    return z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0]);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`unsupported advertised JSON Schema: ${message}`, {
      cause: error,
    });
  }
};

const firstAccepted = (
  schema: JsonSchema,
  candidates: readonly unknown[]
): unknown => {
  const validator = schemaValidator(schema);
  for (const candidate of candidates) {
    if (validator.safeParse(candidate).success) {
      return candidate;
    }
  }
  throw new Error('could not construct a bounded value accepted by the schema');
};

const stringCandidates = (schema: JsonSchema): readonly string[] => {
  const minLength =
    typeof schema['minLength'] === 'number' ? schema['minLength'] : 0;
  const maxLength =
    typeof schema['maxLength'] === 'number' ? schema['maxLength'] : undefined;
  const boundedLength = Math.max(
    1,
    Math.min(minLength, maxLength ?? minLength)
  );
  const { format } = schema;
  const formatted =
    typeof format === 'string' ? FORMAT_EXAMPLES[format] : undefined;
  return [
    ...(formatted === undefined ? [] : [formatted]),
    'surface-parity',
    'test',
    'x'.repeat(boundedLength),
    'a',
    '0',
    '',
  ].map((value) =>
    maxLength === undefined ? value : value.slice(0, maxLength)
  );
};

const numberCandidates = (schema: JsonSchema): readonly number[] => {
  const minimum =
    typeof schema['minimum'] === 'number' ? schema['minimum'] : undefined;
  const exclusiveMinimum =
    typeof schema['exclusiveMinimum'] === 'number'
      ? schema['exclusiveMinimum']
      : undefined;
  const maximum =
    typeof schema['maximum'] === 'number' ? schema['maximum'] : undefined;
  const exclusiveMaximum =
    typeof schema['exclusiveMaximum'] === 'number'
      ? schema['exclusiveMaximum']
      : undefined;
  const lowerBound = Math.max(
    minimum ?? Number.NEGATIVE_INFINITY,
    exclusiveMinimum ?? Number.NEGATIVE_INFINITY
  );
  const upperBound = Math.min(
    maximum ?? Number.POSITIVE_INFINITY,
    exclusiveMaximum ?? Number.POSITIVE_INFINITY
  );
  const midpoint =
    Number.isFinite(lowerBound) && Number.isFinite(upperBound)
      ? lowerBound + (upperBound - lowerBound) / 2
      : undefined;
  return [
    midpoint,
    minimum,
    maximum,
    exclusiveMinimum === undefined ? undefined : exclusiveMinimum + 0.5,
    exclusiveMaximum === undefined ? undefined : exclusiveMaximum - 0.5,
    exclusiveMinimum === undefined ? undefined : exclusiveMinimum + 1,
    exclusiveMaximum === undefined ? undefined : exclusiveMaximum - 1,
    0.5,
    -0.5,
    0,
    1,
    -1,
  ].filter(
    (value): value is number => value !== undefined && Number.isFinite(value)
  );
};

const schemaBranches = (schema: JsonSchema): readonly JsonSchema[] => {
  for (const key of ['oneOf', 'anyOf'] as const) {
    const branches = schema[key];
    if (Array.isArray(branches)) {
      return branches.filter(isRecord);
    }
  }
  return [];
};

const mergeSchemas = (schemas: readonly JsonSchema[]): JsonSchema => {
  const merged: Record<string, unknown> = {};
  for (const schema of schemas) {
    Object.assign(merged, schema);
    if (isRecord(merged['properties']) && isRecord(schema['properties'])) {
      merged['properties'] = {
        ...merged['properties'],
        ...schema['properties'],
      };
    }
    if (
      Array.isArray(merged['required']) &&
      Array.isArray(schema['required'])
    ) {
      merged['required'] = [
        ...new Set([...merged['required'], ...schema['required']]),
      ];
    }
  }
  delete merged['allOf'];
  return merged;
};

// oxlint-disable-next-line prefer-const -- assigned after mutually recursive helpers are declared
let generateValue: (
  schema: JsonSchema,
  seed: unknown,
  depth: number
) => unknown;

const generateObject = (
  schema: JsonSchema,
  seed: Readonly<Record<string, unknown>> | undefined,
  depth: number
): Record<string, unknown> => {
  const properties = isRecord(schema['properties']) ? schema['properties'] : {};
  const required = Array.isArray(schema['required'])
    ? schema['required'].filter((key): key is string => typeof key === 'string')
    : [];
  const result: Record<string, unknown> =
    seed === undefined ? {} : (clone(seed) as Record<string, unknown>);
  for (const key of required) {
    if (Object.hasOwn(result, key)) {
      continue;
    }
    const property = properties[key];
    if (!isRecord(property)) {
      throw new Error(`required property "${key}" has no supported schema`);
    }
    result[key] = generateValue(property, undefined, depth + 1);
  }
  const minimum =
    typeof schema['minProperties'] === 'number' ? schema['minProperties'] : 0;
  for (const [key, property] of Object.entries(properties)) {
    if (Object.keys(result).length >= minimum || Object.hasOwn(result, key)) {
      continue;
    }
    if (isRecord(property)) {
      result[key] = generateValue(property, undefined, depth + 1);
    }
  }
  return result;
};

const generateArray = (
  schema: JsonSchema,
  seed: readonly unknown[] | undefined,
  depth: number
): readonly unknown[] => {
  if (seed !== undefined) {
    return clone(seed) as readonly unknown[];
  }
  const minimum =
    typeof schema['minItems'] === 'number' ? schema['minItems'] : 0;
  const maximum =
    typeof schema['maxItems'] === 'number'
      ? schema['maxItems']
      : MAX_ARRAY_ITEMS;
  const count = Math.min(Math.max(minimum, 1), maximum, MAX_ARRAY_ITEMS);
  const { items } = schema;
  if (count === 0) {
    return [];
  }
  if (!isRecord(items)) {
    throw new Error('array items have no supported schema');
  }
  return Array.from({ length: count }, () =>
    generateValue(items, undefined, depth + 1)
  );
};

const generateUnionValue = (
  schema: JsonSchema,
  branches: readonly JsonSchema[],
  seed: unknown,
  depth: number
): unknown => {
  const failures: string[] = [];
  for (const branch of branches) {
    try {
      const value = generateValue(branch, seed, depth + 1);
      if (schemaValidator(schema).safeParse(value).success) {
        return value;
      }
    } catch (error: unknown) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  throw new Error(
    `no union branch produced a valid value: ${failures.join('; ')}`
  );
};

const generateTypedValue = (
  schema: JsonSchema,
  seed: unknown,
  depth: number,
  type: unknown
): unknown => {
  switch (type) {
    case 'object': {
      return generateObject(schema, isRecord(seed) ? seed : undefined, depth);
    }
    case 'array': {
      return generateArray(
        schema,
        Array.isArray(seed) ? seed : undefined,
        depth
      );
    }
    case 'string': {
      return firstAccepted(schema, stringCandidates(schema));
    }
    case 'integer': {
      return firstAccepted(
        schema,
        numberCandidates(schema).map((value) => Math.trunc(value))
      );
    }
    case 'number': {
      return firstAccepted(schema, numberCandidates(schema));
    }
    case 'boolean': {
      return firstAccepted(schema, [false, true]);
    }
    case 'null': {
      return null;
    }
    default: {
      throw new Error(`unsupported schema type ${JSON.stringify(type)}`);
    }
  }
};

generateValue = (schema, seed, depth): unknown => {
  if (depth > MAX_SCHEMA_DEPTH) {
    throw new Error(`schema exceeds the ${MAX_SCHEMA_DEPTH}-level probe limit`);
  }
  if (schema['const'] !== undefined) {
    return clone(schema['const']);
  }
  if (Array.isArray(schema['enum']) && schema['enum'].length > 0) {
    if (seed !== undefined && schema['enum'].includes(seed)) {
      return clone(seed);
    }
    return clone(schema['enum'][0]);
  }
  if (seed !== undefined && schemaValidator(schema).safeParse(seed).success) {
    return clone(seed);
  }
  const branches = schemaBranches(schema);
  if (branches.length > 0) {
    return generateUnionValue(schema, branches, seed, depth);
  }
  if (Array.isArray(schema['allOf'])) {
    const parts = schema['allOf'].filter(isRecord);
    return generateValue(mergeSchemas([schema, ...parts]), seed, depth + 1);
  }
  const type = Array.isArray(schema['type'])
    ? schema['type'].find((candidate) => candidate !== 'null')
    : schema['type'];
  return generateTypedValue(schema, seed, depth, type);
};

/** Construct one deterministic, bounded value from an advertised JSON Schema. */
export const createAdvertisedSchemaProbe = (
  schema: JsonSchema,
  options: {
    readonly seed?: unknown;
    readonly surface: 'cli' | 'http' | 'mcp' | 'rpc';
    readonly trailId: string;
  }
): unknown => {
  let value: unknown;
  try {
    value = generateValue(schema, options.seed, 0);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Surface parity: ${options.surface} cannot construct an advertised-schema probe for "${options.trailId}": ${message}`,
      { cause: error }
    );
  }
  if (!schemaValidator(schema).safeParse(value).success) {
    throw new Error(
      `Surface parity: ${options.surface} generated a request rejected by its advertised schema for "${options.trailId}"`
    );
  }
  return value;
};
