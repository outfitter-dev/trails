const isObjectRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const schemaTypeAccepts = (type: unknown, value: unknown): boolean => {
  if (Array.isArray(type)) {
    return type.some((entry) => schemaTypeAccepts(entry, value));
  }
  switch (type) {
    case 'array': {
      return Array.isArray(value);
    }
    case 'boolean': {
      return typeof value === 'boolean';
    }
    case 'integer': {
      return typeof value === 'number' && Number.isInteger(value);
    }
    case 'null': {
      return value === null;
    }
    case 'number': {
      return typeof value === 'number' && Number.isFinite(value);
    }
    case 'object': {
      return isObjectRecord(value);
    }
    case 'string': {
      return typeof value === 'string';
    }
    case undefined: {
      return true;
    }
    default: {
      return false;
    }
  }
};

const alternativesAccept = (
  alternatives: unknown,
  value: unknown,
  accept: (schema: Readonly<Record<string, unknown>>, value: unknown) => boolean
): boolean =>
  !Array.isArray(alternatives) ||
  alternatives.some(
    (branch) => isObjectRecord(branch) && accept(branch, value)
  );

const objectSchemaAccepts = (
  schema: Readonly<Record<string, unknown>>,
  value: Readonly<Record<string, unknown>>,
  accept: (schema: Readonly<Record<string, unknown>>, value: unknown) => boolean
): boolean => {
  const properties = isObjectRecord(schema['properties'])
    ? schema['properties']
    : {};
  const required = Array.isArray(schema['required'])
    ? schema['required'].filter(
        (entry): entry is string => typeof entry === 'string'
      )
    : [];
  if (required.some((key) => !Object.hasOwn(value, key))) {
    return false;
  }
  for (const [key, fieldValue] of Object.entries(value)) {
    const fieldSchema = properties[key];
    if (isObjectRecord(fieldSchema) && !accept(fieldSchema, fieldValue)) {
      return false;
    }
    if (fieldSchema === undefined && schema['additionalProperties'] === false) {
      return false;
    }
  }
  return true;
};

const jsonSchemaAccepts = (
  schema: Readonly<Record<string, unknown>>,
  value: unknown
): boolean => {
  if (
    Array.isArray(schema['allOf']) &&
    !schema['allOf'].every(
      (branch) => isObjectRecord(branch) && jsonSchemaAccepts(branch, value)
    )
  ) {
    return false;
  }
  if (
    !alternativesAccept(schema['anyOf'], value, jsonSchemaAccepts) ||
    !alternativesAccept(schema['oneOf'], value, jsonSchemaAccepts)
  ) {
    return false;
  }
  if (Object.hasOwn(schema, 'const') && !Object.is(schema['const'], value)) {
    return false;
  }
  if (
    Array.isArray(schema['enum']) &&
    !schema['enum'].some((entry) => Object.is(entry, value))
  ) {
    return false;
  }
  if (!schemaTypeAccepts(schema['type'], value)) {
    return false;
  }
  if (Array.isArray(value) && isObjectRecord(schema['items'])) {
    const itemSchema = schema['items'];
    return value.every((entry) => jsonSchemaAccepts(itemSchema, entry));
  }
  if (!isObjectRecord(value)) {
    return true;
  }
  return objectSchemaAccepts(schema, value, jsonSchemaAccepts);
};

/** Assert that a request accepted at runtime also fits a surface's advertised schema. */
export const assertAdvertisedInputAccepted = (
  schema: Readonly<Record<string, unknown>>,
  input: unknown,
  surface: 'cli' | 'http' | 'mcp' | 'rpc',
  trailId: string
): void => {
  if (!jsonSchemaAccepts(schema, input)) {
    throw new Error(
      `Surface parity: ${surface} advertises an input schema that rejects the request for "${trailId}"`
    );
  }
};
