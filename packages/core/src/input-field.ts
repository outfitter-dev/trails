/**
 * Whether a trail's input schema claims a field name.
 */

import type { z } from 'zod';

const innerSchemas = (schema: z.ZodType): readonly z.ZodType[] => {
  const def = schema._zod.def as unknown as Readonly<Record<string, unknown>>;
  switch (def['type']) {
    case 'union': {
      return def['options'] as readonly z.ZodType[];
    }
    case 'intersection': {
      return [def['left'] as z.ZodType, def['right'] as z.ZodType];
    }
    case 'pipe': {
      // `z.preprocess` starts with a transform, so its fields are on the way out.
      const input = def['in'] as z.ZodType;
      return [
        input._zod.def.type === 'transform' ? (def['out'] as z.ZodType) : input,
      ];
    }
    case 'lazy': {
      return [(def['getter'] as () => z.ZodType)()];
    }
    default: {
      const inner = def['innerType'] as z.ZodType | undefined;
      return inner === undefined ? [] : [inner];
    }
  }
};

/**
 * Whether an input schema declares a top-level field, on the object itself or
 * on any branch of a union or intersection.
 *
 * Surfaces call this before they read a parameter of their own, so that a
 * trail's authored field keeps its meaning.
 *
 * @example
 * ```ts
 * const input = z.union([
 *   z.object({ dryRun: z.string() }),
 *   z.object({ query: z.string() }),
 * ]);
 * declaresInputField(input, 'dryRun'); // true
 * ```
 */
export const declaresInputField = (
  schema: z.ZodType,
  field: string
): boolean => {
  const seen = new Set<z.ZodType>();
  const visit = (current: z.ZodType): boolean => {
    if (seen.has(current)) {
      return false;
    }
    seen.add(current);
    const { shape } = current._zod.def as unknown as {
      readonly shape?: Readonly<Record<string, unknown>>;
    };
    return shape === undefined
      ? innerSchemas(current).some(visit)
      : Object.hasOwn(shape, field);
  };
  return visit(schema);
};
