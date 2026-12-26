/**
 * Validation utilities for @ontrails/core
 *
 * Wraps Zod parsing into Result types and provides JSON Schema conversion
 * for trail input schemas.
 */

import { z } from 'zod';

import { BLOB_REF_SCHEMA_META_KEY, blobRefJsonSchema } from './blob-ref.js';
import { ValidationError } from './errors.js';
import { enumJsonSchema, enumValues } from './internal/enum-values.js';
import { Result } from './result.js';

// ---------------------------------------------------------------------------
// Zod → JSON Schema (Zod v4)
// ---------------------------------------------------------------------------

/** Internal accessor for Zod v4's internals. */
interface ZodInternals {
  readonly _zod: {
    readonly def: Readonly<Record<string, unknown>>;
    readonly traits: ReadonlySet<string>;
  };
  readonly description?: string;
}

type JsonSchema = Record<string, unknown>;
type JsonSchemaConverter = (
  schema: z.ZodType,
  options?: { readonly preserveConstraints?: boolean }
) => JsonSchema;

// ---------------------------------------------------------------------------
// Internal helpers (defined before usage)
// ---------------------------------------------------------------------------

const isOptionalLike = (s: ZodInternals): boolean => {
  let current = s;
  const seen = new Set<ZodInternals>();
  while (
    current._zod.def['type'] === 'readonly' &&
    !seen.has(current) &&
    current._zod.def['innerType'] !== undefined
  ) {
    seen.add(current);
    current = current._zod.def['innerType'] as ZodInternals;
  }
  const defType = current._zod.def['type'] as string;
  return defType === 'optional' || defType === 'default';
};

const getSchemaMeta = (
  schema: z.ZodType
): Readonly<Record<string, unknown>> | undefined => {
  const maybeMeta = (schema as unknown as { meta?: () => unknown }).meta;
  if (typeof maybeMeta !== 'function') {
    return undefined;
  }
  const meta = maybeMeta.call(schema);
  return typeof meta === 'object' && meta !== null
    ? (meta as Readonly<Record<string, unknown>>)
    : undefined;
};

const getSchemaJsonSchemaOverride = (
  schema: z.ZodType
): JsonSchema | undefined => {
  const meta = getSchemaMeta(schema);
  if (meta?.[BLOB_REF_SCHEMA_META_KEY] === true) {
    const override: JsonSchema = {
      properties: Object.fromEntries(
        Object.entries(blobRefJsonSchema.properties).map(([key, value]) => [
          key,
          { ...value },
        ])
      ),
      required: [...blobRefJsonSchema.required],
      type: blobRefJsonSchema.type,
    };
    const { description } = schema as unknown as ZodInternals;
    if (description) {
      override['description'] = description;
    }
    return override;
  }
  return undefined;
};

/**
 * Whether a schema has a deterministic JSON-schema override derivation (for
 * example `blobRefSchema`, a `z.custom(...)` carrying the descriptor metadata).
 * Such schemas derive to a canonical descriptor regardless of their underlying
 * Zod internals, so marker derivation can treat them as supported.
 */
export const schemaHasJsonSchemaOverride = (schema: z.ZodType): boolean =>
  getSchemaJsonSchemaOverride(schema) !== undefined;

// ---------------------------------------------------------------------------
// Issue formatting
// ---------------------------------------------------------------------------

/** Format each ZodIssue as "path: message" (or just "message" for root). */
export const formatZodIssues = (issues: z.ZodIssue[]): string[] =>
  issues.map((issue) => {
    const path = issue.path.join('.');
    return path ? `${path}: ${issue.message}` : issue.message;
  });

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

/** Parse unknown data against a Zod schema, returning a Result. */
export const validateInput = <T>(
  schema: z.ZodType<T>,
  data: unknown
): Result<T, ValidationError> => {
  const parsed = schema.safeParse(data);
  if (parsed.success) {
    return Result.ok(parsed.data);
  }
  const messages = formatZodIssues(parsed.error.issues);
  return Result.err(
    new ValidationError(messages.join('; '), {
      cause: parsed.error,
      context: { issues: parsed.error.issues },
    })
  );
};

// ---------------------------------------------------------------------------
// Output validation
// ---------------------------------------------------------------------------

/** Parse unknown data against a Zod schema, returning a Result suitable for output validation. */
export const validateOutput = <T>(
  schema: z.ZodType<T>,
  data: unknown
): Result<T, ValidationError> => {
  const parsed = schema.safeParse(data);
  if (parsed.success) {
    return Result.ok(parsed.data);
  }
  const messages = formatZodIssues(parsed.error.issues);
  return Result.err(
    new ValidationError(`Output validation failed: ${messages.join('; ')}`, {
      cause: parsed.error,
      context: { issues: parsed.error.issues },
    })
  );
};

// ---------------------------------------------------------------------------
// Zod → JSON Schema (public API)
// ---------------------------------------------------------------------------

/**
 * Sentinel indicating a dynamic default that should be omitted from schema
 * exports. Zod v4 wraps all defaults in getters; dynamic ones (functions)
 * produce new values on each access. We detect this by reading the getter
 * twice and comparing with `Object.is`. If values differ, the default is
 * dynamic and we cache this sentinel to skip it in future calls.
 */
const DYNAMIC_DEFAULT = Symbol('DYNAMIC_DEFAULT');
const defaultValueCache = new WeakMap<object, unknown>();

const defaultsMatch = (left: unknown, right: unknown): boolean => {
  if (Object.is(left, right)) {
    return true;
  }
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
};

const readDefaultWithClockOffset = (def: Record<string, unknown>): unknown => {
  const originalDate = Date;
  const offsetNow = (): number => originalDate.now() + 86_400_000;
  try {
    globalThis.Date = new Proxy(originalDate, {
      apply: () => new originalDate(offsetNow()).toString(),
      construct: (target, args, newTarget) =>
        Reflect.construct(
          target,
          args.length === 0 ? [offsetNow()] : args,
          newTarget
        ),
      get: (target, property, receiver) =>
        property === 'now'
          ? offsetNow
          : Reflect.get(target, property, receiver),
    });
    return def['defaultValue'];
  } finally {
    globalThis.Date = originalDate;
  }
};

/**
 * Read a Zod v4 default getter and decide if it is stable.
 *
 * A clock-offset probe catches Date-based factories that return identical
 * values on consecutive reads. Workers clocks can remain frozen during
 * synchronous work, so inspection must never wait for time to advance.
 */
const resolveDefault = (def: Record<string, unknown>): unknown => {
  try {
    const a = def['defaultValue'];
    const b = def['defaultValue'];
    if (!defaultsMatch(a, b)) {
      return DYNAMIC_DEFAULT;
    }
    const probed = readDefaultWithClockOffset(def);
    return defaultsMatch(a, probed) ? a : DYNAMIC_DEFAULT;
  } catch {
    // BigInt, circular refs, or other non-serializable defaults
    return DYNAMIC_DEFAULT;
  }
};

export const zodDefaultValueIsDynamic = (
  def: Record<string, unknown>
): boolean => {
  if (!defaultValueCache.has(def)) {
    defaultValueCache.set(def, resolveDefault(def));
  }
  return defaultValueCache.get(def) === DYNAMIC_DEFAULT;
};

// Delegate representable checks to Zod so chained bounds and patterns retain
// their conjunction. Metadata remains owned by Trails' converter below.
const constraintMetadata = z.registry<Record<string, unknown>>();
const preservedStringKeywords = new Set([
  'type',
  'minLength',
  'maxLength',
  'pattern',
  'allOf',
]);
// Prove each installed length-check constructor's Unicode counting behavior.
// Foreign checks can count UTF-16 units instead of JSON Schema code points.
const codePointLengthConstructors = new Set<unknown>();
for (const schema of [z.string().min(2), z.string().length(2)]) {
  const check = schema.def.checks?.[0];
  const constructor =
    check && 'constr' in check._zod ? check._zod.constr : undefined;
  if (
    typeof constructor === 'function' &&
    !schema.safeParse('\u{1F600}').success
  ) {
    codePointLengthConstructors.add(constructor);
  }
}

const checksBeforeOverwrite = <T>(checks: z.core.$ZodCheck<T>[]) => {
  const overwrite = checks.findIndex(
    (check) => check._zod.def.check === 'overwrite'
  );
  return overwrite === -1 ? checks : checks.slice(0, overwrite);
};

const deriveCheckedSchema = (schema: z.ZodType): JsonSchema => {
  // Later checks validate the overwritten value and may reject valid raw input
  // if exported as input constraints. Retain only checks before that boundary.
  const checks = schema.def.checks ?? [];
  const rawChecks = checksBeforeOverwrite(checks);
  const rawSchema =
    rawChecks === checks
      ? schema
      : schema.clone({ ...schema.def, checks: rawChecks });
  const result: JsonSchema = {
    ...z.toJSONSchema(rawSchema, {
      io: 'input',
      metadata: constraintMetadata,
      unrepresentable: 'any',
    }),
  };
  delete result['$schema'];
  return result;
};

/**
 * Convert common Zod types to a JSON Schema object.
 *
 * Uses Zod v4's `_zod.def` and `_zod.traits` for introspection.
 * Covers: string, number, boolean, object, array, enum, optional,
 * default, union, literal, null, nullable, and describe.
 *
 * Set preserveConstraints to include representable runtime checks such as
 * bounds, lengths, and patterns. The default preserves the existing schema
 * rendering used by saved graphs and version markers.
 */
export const zodToJsonSchema: JsonSchemaConverter = (
  schema: z.ZodType,
  options
): JsonSchema => {
  const jsonSchemaOverride = getSchemaJsonSchemaOverride(schema);
  if (jsonSchemaOverride !== undefined) {
    return jsonSchemaOverride;
  }

  const s = schema as unknown as ZodInternals;

  const collectObjectFields = (shape: Record<string, ZodInternals>) => {
    const properties: JsonSchema = {};
    const required: string[] = [];
    for (const [key, value] of Object.entries(shape)) {
      properties[key] = zodToJsonSchema(value as unknown as z.ZodType, options);
      if (!isOptionalLike(value)) {
        required.push(key);
      }
    }
    return { properties, required };
  };

  const convertObject = (value: ZodInternals): JsonSchema => {
    const shape = value._zod.def['shape'] as
      | Record<string, ZodInternals>
      | undefined;
    if (!shape) {
      return { type: 'object' };
    }
    const { properties, required } = collectObjectFields(shape);
    const result: JsonSchema = { properties, type: 'object' };
    if (required.length > 0) {
      result['required'] = required;
    }
    return result;
  };

  const zodConverters: Record<string, (value: ZodInternals) => JsonSchema> = {
    array: (value) => {
      const element = value._zod.def['element'] as unknown as z.ZodType;
      if (!options?.preserveConstraints) {
        return { items: zodToJsonSchema(element, options), type: 'array' };
      }
      const array = value as unknown as z.ZodArray;
      // Only derive the array's own checks here. Recursion must retain Trails'
      // custom descriptors and default handling for the authored element.
      const result = deriveCheckedSchema(
        array.clone({ ...array.def, element: z.unknown() })
      );
      result['items'] = zodToJsonSchema(element, options);
      return result;
    },
    boolean: () => ({ type: 'boolean' }),
    default: (value) => {
      const inner = value._zod.def['innerType'] as unknown as z.ZodType;
      const innerSchema = zodToJsonSchema(inner, options);
      zodDefaultValueIsDynamic(value._zod.def);
      const cached = defaultValueCache.get(value._zod.def);
      if (cached !== DYNAMIC_DEFAULT) {
        innerSchema['default'] = cached;
      }
      return innerSchema;
    },
    enum: (value) => {
      const entries = value._zod.def['entries'] as Record<
        string,
        number | string
      >;
      return enumJsonSchema(enumValues(entries));
    },
    literal: (value) => {
      const values = value._zod.def['values'] as unknown[];
      return values.length > 1 ? enumJsonSchema(values) : { const: values[0] };
    },
    null: () => ({ type: 'null' }),
    nullable: (value) => {
      const inner = value._zod.def['innerType'] as unknown as z.ZodType;
      return { anyOf: [zodToJsonSchema(inner, options), { type: 'null' }] };
    },
    number: (value) =>
      options?.preserveConstraints
        ? deriveCheckedSchema(value as unknown as z.ZodType)
        : { type: 'number' },
    object: convertObject,
    optional: (value) => {
      const inner = value._zod.def['innerType'] as unknown as z.ZodType;
      return zodToJsonSchema(inner, options);
    },
    readonly: (value) => {
      const inner = value._zod.def['innerType'] as unknown as z.ZodType;
      return zodToJsonSchema(inner, options);
    },
    string: (value) => {
      if (!options?.preserveConstraints) {
        return { type: 'string' };
      }
      const string = value as unknown as z.ZodString;
      // JSON Schema patterns have no flags. Zod exports only RegExp.source,
      // which would narrow a case-insensitive check to a case-sensitive one.
      const checks = checksBeforeOverwrite(string.def.checks ?? []).filter(
        (check) => {
          const def = check._zod.def as unknown as Readonly<
            Record<string, unknown>
          >;
          const { pattern } = def;
          return !(pattern instanceof RegExp && pattern.flags.length > 0);
        }
      );
      const rootPattern = (
        string.def as unknown as Readonly<Record<string, unknown>>
      )['pattern'];
      const checked =
        rootPattern instanceof RegExp && rootPattern.flags.length > 0
          ? z.string().clone({ ...string.def, checks })
          : string.clone({ ...string.def, checks });
      const result = Object.fromEntries(
        Object.entries(deriveCheckedSchema(checked)).filter(([keyword]) =>
          preservedStringKeywords.has(keyword)
        )
      );
      const minimumChecks = checks.filter(
        (check) =>
          check._zod.def.check === 'min_length' ||
          check._zod.def.check === 'length_equals'
      );
      const exactMinimum =
        minimumChecks.length > 0 &&
        minimumChecks.every(
          (check) =>
            'constr' in check._zod &&
            codePointLengthConstructors.has(check._zod.constr)
        );
      const minimum = result['minLength'];
      if (typeof minimum === 'number' && !exactMinimum) {
        result['minLength'] = Math.ceil(minimum / 2);
      }
      return result;
    },
    union: (value) => {
      const members = value._zod.def['options'] as unknown as z.ZodType[];
      return {
        anyOf: members.map((member) => zodToJsonSchema(member, options)),
      };
    },
  };

  const converter = zodConverters[s._zod.def['type'] as string];
  const base = converter ? converter(s) : {};

  if (s.description) {
    base['description'] = s.description;
  }
  return base;
};
