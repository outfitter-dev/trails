import { z } from 'zod';

const parses = (
  schema: Readonly<Record<string, unknown>>,
  value?: unknown
): boolean => {
  // Always send and return the original value. The server owns defaults.
  try {
    return z.fromJSONSchema(schema).safeParse(value).success;
  } catch {
    return false;
  }
};

/** Whether a value satisfies a JSON Schema taken from the client contract. */
export const matchesSchema = (
  schema: Readonly<Record<string, unknown>>,
  value: unknown
): boolean => parses(schema, value);

/**
 * Whether a trail's output may be no value at all (`z.void()`,
 * `z.undefined()`). JSON cannot carry `undefined`, so a surface answers such
 * a trail with an envelope that has no value member; a transport accepts that
 * envelope only when this holds.
 */
export const acceptsNoValue = (
  schema: Readonly<Record<string, unknown>>
): boolean => parses(schema);
