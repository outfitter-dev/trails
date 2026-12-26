import { describe, test, expect, spyOn } from 'bun:test';

import { z } from 'zod';

import { ValidationError } from '../errors.js';
import {
  validateInput,
  validateOutput,
  formatZodIssues,
  zodToJsonSchema,
} from '../validation.js';

// ---------------------------------------------------------------------------
// validateInput
// ---------------------------------------------------------------------------

describe('validateInput', () => {
  const schema = z.object({
    age: z.number().min(0),
    name: z.string(),
  });

  test('returns Ok for valid data', () => {
    const result = validateInput(schema, { age: 30, name: 'Alice' });
    expect(result.isOk()).toBe(true);
    expect(result.unwrap()).toEqual({ age: 30, name: 'Alice' });
  });

  test('returns Err with ValidationError for invalid data', () => {
    const result = validateInput(schema, { name: 123 });
    expect(result.isErr()).toBe(true);
    const err = result as unknown as { error: ValidationError };
    expect(err.error).toBeInstanceOf(ValidationError);
    expect(err.error.category).toBe('validation');
  });

  test('includes formatted issues in error message', () => {
    const result = validateInput(schema, {});
    expect(result.isErr()).toBe(true);
    const err = result as unknown as { error: ValidationError };
    expect(err.error.message).toContain('name');
  });

  test('attaches ZodError as cause', () => {
    const result = validateInput(schema, {});
    expect(result.isErr()).toBe(true);
    const err = result as unknown as { error: ValidationError };
    expect(err.error.cause).toBeInstanceOf(z.ZodError);
  });

  test('attaches issues in context', () => {
    const result = validateInput(schema, {});
    expect(result.isErr()).toBe(true);
    const err = result as unknown as { error: ValidationError };
    expect(err.error.context).toBeDefined();
    expect(Array.isArray(err.error.context?.['issues'])).toBe(true);
  });

  test('works with simple string schema', () => {
    const str = z.string().min(1);
    expect(validateInput(str, 'hello').isOk()).toBe(true);
    expect(validateInput(str, '').isErr()).toBe(true);
    expect(validateInput(str, 42).isErr()).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// validateOutput
// ---------------------------------------------------------------------------

describe('validateOutput', () => {
  const schema = z.object({
    id: z.string(),
    score: z.number(),
  });

  test('returns Ok for valid data', () => {
    const result = validateOutput(schema, { id: 'abc', score: 42 });
    expect(result.isOk()).toBe(true);
    expect(result.unwrap()).toEqual({ id: 'abc', score: 42 });
  });

  test('returns Err with ValidationError for invalid data', () => {
    const result = validateOutput(schema, { id: 123 });
    expect(result.isErr()).toBe(true);
    const err = result as unknown as { error: ValidationError };
    expect(err.error).toBeInstanceOf(ValidationError);
    expect(err.error.category).toBe('validation');
  });

  test('error message includes "Output validation failed" prefix', () => {
    const result = validateOutput(schema, {});
    expect(result.isErr()).toBe(true);
    const err = result as unknown as { error: ValidationError };
    expect(err.error.message).toContain('Output validation failed');
  });

  test('attaches ZodError as cause', () => {
    const result = validateOutput(schema, {});
    expect(result.isErr()).toBe(true);
    const err = result as unknown as { error: ValidationError };
    expect(err.error.cause).toBeInstanceOf(z.ZodError);
  });

  test('attaches issues in context', () => {
    const result = validateOutput(schema, {});
    expect(result.isErr()).toBe(true);
    const err = result as unknown as { error: ValidationError };
    expect(err.error.context).toBeDefined();
    expect(Array.isArray(err.error.context?.['issues'])).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// formatZodIssues
// ---------------------------------------------------------------------------

describe('formatZodIssues', () => {
  test('formats issues with paths', () => {
    const schema = z.object({ email: z.string().email() });
    const parsed = schema.safeParse({ email: 'not-email' });
    expect(parsed.success).toBe(false);
    const failed1 = parsed as unknown as { error: z.ZodError };
    const messages1 = formatZodIssues(failed1.error.issues);
    expect(messages1.length).toBeGreaterThan(0);
    expect(messages1[0]).toMatch(/^email: /);
  });

  test('formats root-level issues without path prefix', () => {
    const schema = z.string();
    const parsed = schema.safeParse(42);
    expect(parsed.success).toBe(false);
    const failed = parsed as unknown as { error: z.ZodError };
    const messages = formatZodIssues(failed.error.issues);
    expect(messages.length).toBeGreaterThan(0);
    // Root issues have no "path: " prefix — message starts directly
    // (the message itself may contain colons, but won't start with "path: ")
    expect(messages[0]).not.toMatch(/^\w+: /);
  });

  test('formats nested paths with dot notation', () => {
    const schema = z.object({
      user: z.object({ name: z.string() }),
    });
    const parsed = schema.safeParse({ user: { name: 123 } });
    expect(parsed.success).toBe(false);
    const failed = parsed as unknown as { error: z.ZodError };
    const messages = formatZodIssues(failed.error.issues);
    expect(messages[0]).toMatch(/^user\.name: /);
  });
});

// ---------------------------------------------------------------------------
// zodToJsonSchema
// ---------------------------------------------------------------------------

describe('zodToJsonSchema', () => {
  describe('primitives', () => {
    test('converts z.string()', () => {
      expect(zodToJsonSchema(z.string())).toEqual({ type: 'string' });
    });

    test('converts z.number()', () => {
      expect(zodToJsonSchema(z.number())).toEqual({ type: 'number' });
    });

    test('preserves conjunctions of repeated checks', () => {
      expect(
        zodToJsonSchema(z.number().min(5).min(1).max(10).max(20), {
          preserveConstraints: true,
        })
      ).toEqual({
        maximum: 10,
        minimum: 5,
        type: 'number',
      });
      expect(
        zodToJsonSchema(z.string().regex(/^a/).regex(/z$/), {
          preserveConstraints: true,
        })
      ).toEqual({
        allOf: [{ pattern: '^a' }, { pattern: 'z$' }],
        type: 'string',
      });
      expect(
        zodToJsonSchema(z.array(z.string()).min(2).min(1).max(3), {
          preserveConstraints: true,
        })
      ).toEqual({
        items: { type: 'string' },
        maxItems: 3,
        minItems: 2,
        type: 'array',
      });
    });

    test('omits unrepresentable pattern flags while preserving other checks', () => {
      for (const schema of [
        z.string().regex(/foo/i),
        z.stringFormat('custom', /foo/i),
      ]) {
        const checked = schema.min(3).regex(/O$/);
        expect(checked.safeParse('FOO').success).toBe(true);
        expect(zodToJsonSchema(checked, { preserveConstraints: true })).toEqual(
          {
            minLength: 3,
            pattern: 'O$',
            type: 'string',
          }
        );
      }
    });

    test('preserves raw numeric checks before overwrites', () => {
      const rounded = z.number().overwrite(Math.floor).int();
      expect(rounded.safeParse(1.5).success).toBe(true);
      expect(zodToJsonSchema(rounded, { preserveConstraints: true })).toEqual({
        type: 'number',
      });
      expect(
        zodToJsonSchema(z.number().int().overwrite(Math.abs).min(0), {
          preserveConstraints: true,
        })
      ).toEqual({
        maximum: Number.MAX_SAFE_INTEGER,
        minimum: Number.MIN_SAFE_INTEGER,
        type: 'integer',
      });
    });

    test('preserves exact minima for proven code-point checks', () => {
      for (const schema of [z.string().min(2), z.string().length(2)]) {
        expect(schema.safeParse('😀').success).toBe(false);
        expect(
          zodToJsonSchema(schema, { preserveConstraints: true })
        ).toMatchObject({
          minLength: 2,
          type: 'string',
        });
      }
    });

    test('limits preserved string checks to bounds and patterns', () => {
      const schema = z.url().min(4);
      expect(schema.safeParse('https://例え.テスト/路径').success).toBe(true);
      expect(zodToJsonSchema(schema, { preserveConstraints: true })).toEqual({
        minLength: 4,
        type: 'string',
      });
      expect(
        zodToJsonSchema(z.base64(), { preserveConstraints: true })
      ).not.toHaveProperty('contentEncoding');
    });

    test('keeps metadata handling independent of constraint derivation', () => {
      const schema = z
        .string()
        .min(2)
        .meta({ title: 'Unused title' })
        .describe('Name');
      expect(zodToJsonSchema(schema, { preserveConstraints: true })).toEqual({
        description: 'Name',
        minLength: 2,
        type: 'string',
      });
    });

    test('retains the existing rendering unless constraints are requested', () => {
      const schema = z.object({
        count: z.number().int().min(1),
        names: z.array(z.string().min(2)).min(1),
      });
      expect(zodToJsonSchema(schema)).toEqual({
        properties: {
          count: { type: 'number' },
          names: { items: { type: 'string' }, type: 'array' },
        },
        required: ['count', 'names'],
        type: 'object',
      });
    });

    test('converts z.boolean()', () => {
      expect(zodToJsonSchema(z.boolean())).toEqual({ type: 'boolean' });
    });

    test('converts z.null() without widening its contract', () => {
      expect(zodToJsonSchema(z.null())).toEqual({ type: 'null' });
      expect(zodToJsonSchema(z.object({ value: z.null() }))).toEqual({
        properties: { value: { type: 'null' } },
        required: ['value'],
        type: 'object',
      });
      expect(zodToJsonSchema(z.union([z.string(), z.null()]))).toEqual({
        anyOf: [{ type: 'string' }, { type: 'null' }],
      });
    });

    test('converts z.literal()', () => {
      expect(zodToJsonSchema(z.literal('hello'))).toEqual({ const: 'hello' });
      expect(zodToJsonSchema(z.literal(42))).toEqual({ const: 42 });
    });

    test('converts z.enum()', () => {
      expect(zodToJsonSchema(z.enum(['a', 'b', 'c']))).toEqual({
        enum: ['a', 'b', 'c'],
        type: 'string',
      });
    });

    test('converts z.array()', () => {
      expect(zodToJsonSchema(z.array(z.string()))).toEqual({
        items: { type: 'string' },
        type: 'array',
      });
    });

    test('converts z.readonly() wrappers', () => {
      expect(zodToJsonSchema(z.array(z.string()).readonly())).toEqual({
        items: { type: 'string' },
        type: 'array',
      });
    });
  });

  describe('objects', () => {
    test('converts z.object() with required fields', () => {
      const schema = z.object({ age: z.number(), name: z.string() });
      const result = zodToJsonSchema(schema);
      expect(result).toEqual({
        properties: {
          age: { type: 'number' },
          name: { type: 'string' },
        },
        required: ['age', 'name'],
        type: 'object',
      });
    });

    test('converts z.object() with optional fields', () => {
      const schema = z.object({
        name: z.string(),
        nickname: z.string().optional(),
      });
      const result = zodToJsonSchema(schema);
      expect(result).toEqual({
        properties: {
          name: { type: 'string' },
          nickname: { type: 'string' },
        },
        required: ['name'],
        type: 'object',
      });
    });

    test('treats readonly optional fields as optional', () => {
      const schema = z.object({
        name: z.string(),
        tags: z.array(z.string()).optional().readonly(),
      });
      const result = zodToJsonSchema(schema);
      expect(result).toEqual({
        properties: {
          name: { type: 'string' },
          tags: { items: { type: 'string' }, type: 'array' },
        },
        required: ['name'],
        type: 'object',
      });
    });

    test('treats readonly default fields as optional', () => {
      const schema = z.object({
        name: z.string(),
        tags: z.array(z.string()).default([]).readonly(),
      });
      const result = zodToJsonSchema(schema);
      expect(result).toEqual({
        properties: {
          name: { type: 'string' },
          tags: { default: [], items: { type: 'string' }, type: 'array' },
        },
        required: ['name'],
        type: 'object',
      });
    });

    test('converts z.object() with default fields', () => {
      const schema = z.object({
        name: z.string(),
        role: z.string().default('user'),
      });
      const result = zodToJsonSchema(schema);
      expect(result).toEqual({
        properties: {
          name: { type: 'string' },
          role: { default: 'user', type: 'string' },
        },
        required: ['name'],
        type: 'object',
      });
    });

    test('handles nested objects', () => {
      const schema = z.object({
        user: z.object({ name: z.string() }),
      });
      expect(zodToJsonSchema(schema)).toEqual({
        properties: {
          user: {
            properties: { name: { type: 'string' } },
            required: ['name'],
            type: 'object',
          },
        },
        required: ['user'],
        type: 'object',
      });
    });
  });

  describe('modifiers and combinators', () => {
    test('converts z.union()', () => {
      const schema = z.union([z.string(), z.number()]);
      expect(zodToJsonSchema(schema)).toEqual({
        anyOf: [{ type: 'string' }, { type: 'number' }],
      });
    });

    test('converts z.discriminatedUnion()', () => {
      const schema = z.discriminatedUnion('mode', [
        z.object({ mode: z.literal('list'), value: z.string() }),
        z.object({ count: z.number(), mode: z.literal('count') }),
      ]);

      expect(zodToJsonSchema(schema)).toEqual({
        anyOf: [
          {
            properties: {
              mode: { const: 'list' },
              value: { type: 'string' },
            },
            required: ['mode', 'value'],
            type: 'object',
          },
          {
            properties: {
              count: { type: 'number' },
              mode: { const: 'count' },
            },
            required: ['count', 'mode'],
            type: 'object',
          },
        ],
      });
    });

    test('preserves z.describe()', () => {
      const schema = z.string().describe('A user name');
      expect(zodToJsonSchema(schema)).toEqual({
        description: 'A user name',
        type: 'string',
      });
    });

    test('handles z.nullable()', () => {
      const schema = z.string().nullable();
      expect(zodToJsonSchema(schema)).toEqual({
        anyOf: [{ type: 'string' }, { type: 'null' }],
      });
    });

    test('returns empty object for unknown types', () => {
      // z.any() is not in our coverage list
      expect(zodToJsonSchema(z.any())).toEqual({});
    });
  });

  describe('default values', () => {
    test('preserves static defaults as-is', () => {
      const schema = z.string().default('hello');
      expect(zodToJsonSchema(schema)).toEqual({
        default: 'hello',
        type: 'string',
      });
    });

    test('preserves defaults without waiting for the runtime clock', () => {
      const wallClock = spyOn(Date, 'now').mockReturnValue(1000);
      const monotonicClock = spyOn(performance, 'now').mockImplementation(
        () => {
          throw new Error('Schema inspection must not wait on the clock');
        }
      );
      try {
        const staticSchema = z.string().default('hello');
        const dynamicSchema = z.number().default(() => Date.now());

        expect(zodToJsonSchema(staticSchema)).toEqual({
          default: 'hello',
          type: 'string',
        });
        expect(zodToJsonSchema(dynamicSchema)).toEqual({ type: 'number' });
        expect(dynamicSchema.parse()).toBe(1000);
        expect(monotonicClock).not.toHaveBeenCalled();
      } finally {
        monotonicClock.mockRestore();
        wallClock.mockRestore();
      }
    });

    test('omits clock-based default factories using the Date constructor', () => {
      const originalDate = Date;
      const schema = z.string().default(() => new Date().toISOString());
      expect(zodToJsonSchema(schema)).toEqual({ type: 'string' });
      expect(Date).toBe(originalDate);
    });

    test('preserves factories constructing a date from a fixed input', () => {
      const schema = z.string().default(() => new Date(0).toISOString());
      expect(zodToJsonSchema(schema)).toEqual({
        default: '1970-01-01T00:00:00.000Z',
        type: 'string',
      });
    });

    test('omits dynamic defaults that produce different values', () => {
      let counter = 0;
      const schema = z.string().default(() => {
        counter += 1;
        return `id-${counter}`;
      });
      const result = zodToJsonSchema(schema);
      expect(result).toEqual({ type: 'string' });
      expect(result['default']).toBeUndefined();
    });

    test('preserves stable functional defaults that return constant values', () => {
      const schema = z.string().default(() => 'constant');
      const result = zodToJsonSchema(schema);
      expect(result).toEqual({ default: 'constant', type: 'string' });
    });

    test('preserves stable functional defaults that return equivalent objects', () => {
      const schema = z
        .object({ key: z.string() })
        .default(() => ({ key: 'val' }));
      const result = zodToJsonSchema(schema);
      expect(result['default']).toEqual({ key: 'val' });
    });

    test('preserves stable functional defaults that return equivalent arrays', () => {
      const schema = z.array(z.string()).default(() => ['a', 'b']);
      const result = zodToJsonSchema(schema);
      expect(result['default']).toEqual(['a', 'b']);
    });

    test('produces identical output across repeated calls', () => {
      let counter = 0;
      const schema = z.string().default(() => {
        counter += 1;
        return `id-${counter}`;
      });
      const first = zodToJsonSchema(schema);
      const second = zodToJsonSchema(schema);
      // Key invariant: repeated calls always produce the same schema
      expect(first).toEqual(second);
    });
  });
});

describe('zodToJsonSchema closed value sets', () => {
  enum Level {
    Low = 1,
    High = 2,
  }
  enum Mixed {
    Off = 0,
    Auto = 'auto',
  }

  test('a literal with several values lists every value', () => {
    expect(zodToJsonSchema(z.literal(['a', 'b']))).toEqual({
      enum: ['a', 'b'],
      type: 'string',
    });
    expect(zodToJsonSchema(z.literal([1, 2]))).toEqual({
      enum: [1, 2],
      type: 'number',
    });
    expect(zodToJsonSchema(z.literal(['a', 1, null]))).toEqual({
      enum: ['a', 1, null],
    });
  });

  test('a literal with one value stays a const', () => {
    expect(zodToJsonSchema(z.literal('a'))).toEqual({ const: 'a' });
  });

  test('a numeric enum lists its numbers, not its member names', () => {
    expect(zodToJsonSchema(z.enum(Level))).toEqual({
      enum: [1, 2],
      type: 'number',
    });
  });

  test('a mixed enum lists the values it accepts without one type', () => {
    expect(zodToJsonSchema(z.enum(Mixed))).toEqual({ enum: [0, 'auto'] });
  });
});
