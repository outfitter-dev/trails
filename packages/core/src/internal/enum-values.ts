type EnumValue = number | string;

/**
 * List the values an enum schema accepts. TypeScript compiles a numeric enum
 * to an object that also maps each number back to its name, so those names
 * are lookup keys, not values.
 */
export const enumValues = (
  entries: Readonly<Record<string, EnumValue>>
): readonly EnumValue[] => {
  const reverseKeys = new Set(
    Object.values(entries)
      .filter((value) => typeof value === 'number')
      .map(String)
  );
  return Object.entries(entries)
    .filter(([key]) => !reverseKeys.has(key))
    .map(([, value]) => value);
};

/** Describe a closed set of values, with a type when they all share one. */
export const enumJsonSchema = (
  values: readonly unknown[]
): Record<string, unknown> => {
  const types = new Set(values.map((value) => typeof value));
  const [type] = types;
  return types.size === 1 && (type === 'number' || type === 'string')
    ? { enum: [...values], type }
    : { enum: [...values] };
};
