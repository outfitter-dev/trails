/**
 * Whether a trail's input schema claims a field name.
 */

import type { z } from 'zod';

import type { AnyTrail } from './trail.js';
import { resolveTrailVersion } from './version-resolution.js';
import type { TrailVersionReference } from './version-resolution.js';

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

/**
 * Whether the version of a trail that a call selects declares a top-level
 * input field.
 *
 * Surfaces ask before they read a parameter of their own, so that a trail's
 * authored field keeps its meaning. A reference that does not resolve answers
 * for the current version; execution reports the reference itself.
 *
 * @example
 * ```ts
 * const search = trail('note.search', {
 *   input: z.object({ dryRun: z.string() }),
 *   implementation: ({ dryRun }) => Result.ok(dryRun),
 * });
 * trailDeclaresInputField(search, 'dryRun'); // true
 * ```
 */
export const trailDeclaresInputField = (
  trail: AnyTrail,
  field: string,
  reference?: TrailVersionReference | undefined
): boolean => {
  const resolved = resolveTrailVersion(trail, reference);
  const input =
    resolved.isErr() || resolved.value.current
      ? trail.input
      : resolved.value.entry.input;
  return declaresInputField(input, field);
};
