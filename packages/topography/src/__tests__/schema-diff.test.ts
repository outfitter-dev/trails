import { describe, expect, test } from 'bun:test';

import { zodToJsonSchema } from '@ontrails/core';
import { z } from 'zod';

import {
  deriveSchemaDiff,
  deriveSchemaDiffDetailSeverity,
} from '../schema-diff.js';
import type { SchemaDiffSubject } from '../schema-diff.js';
import type { DiffEntry, JsonSchema } from '../types.js';

type Severity = DiffEntry['severity'];

const INPUT: SchemaDiffSubject = { label: 'input', variance: 'input' };
const OUTPUT: SchemaDiffSubject = { label: 'output', variance: 'output' };
const ENTITY: SchemaDiffSubject = { label: 'entity', variance: 'invariant' };

const rank: Record<Severity, number> = { breaking: 2, info: 0, warning: 1 };

/** Highest severity of a diff, or `none` when the schemas compare equal. */
const worst = (
  subject: SchemaDiffSubject,
  prev: JsonSchema | undefined,
  curr: JsonSchema | undefined
): Severity | 'none' => {
  const details = deriveSchemaDiff(subject, prev, curr);
  let severity: Severity | 'none' = 'none';
  for (const detail of details) {
    if (severity === 'none' || rank[detail.severity] > rank[severity]) {
      ({ severity } = detail);
    }
  }
  return severity;
};

const messages = (
  subject: SchemaDiffSubject,
  prev: JsonSchema | undefined,
  curr: JsonSchema | undefined
): readonly string[] =>
  deriveSchemaDiff(subject, prev, curr).map((detail) => detail.message);

const schema = (value: z.ZodType): JsonSchema => zodToJsonSchema(value);

interface VarianceCase {
  readonly name: string;
  readonly prev: JsonSchema;
  readonly curr: JsonSchema;
  /** Severity when the schema accepts less than before. */
  readonly input: Severity;
  readonly output: Severity;
  readonly message: string;
}

const object = (shape: Record<string, z.ZodType>): JsonSchema =>
  schema(z.object(shape));

/**
 * Each case narrows the schema from `prev` to `curr`. Read backwards it widens,
 * so every case is asserted in both directions and for both variances.
 */
const narrowingCases: readonly VarianceCase[] = [
  {
    curr: object({ a: z.string() }),
    input: 'breaking',
    message: 'Input field "a" changed from optional to required',
    name: 'optional field made required',
    output: 'info',
    prev: object({ a: z.string().optional() }),
  },
  {
    curr: object({ status: z.enum(['open']) }),
    input: 'breaking',
    message: 'Input field "status" enum values removed: "closed"',
    name: 'enum value removed',
    output: 'info',
    prev: object({ status: z.enum(['open', 'closed']) }),
  },
  {
    curr: object({ status: z.enum(['open', 'closed']) }),
    input: 'breaking',
    message: 'Input field "status" enum constraint added: "closed", "open"',
    name: 'string limited to an enum',
    output: 'info',
    prev: object({ status: z.string() }),
  },
  {
    curr: object({ id: z.string() }),
    input: 'breaking',
    message: 'Input field "id" union member removed: number',
    name: 'union member removed',
    output: 'info',
    prev: object({ id: z.union([z.string(), z.number()]) }),
  },
  {
    curr: object({ note: z.string() }),
    input: 'breaking',
    message: 'Input field "note" union member removed: null',
    name: 'nullable made non-null',
    output: 'info',
    prev: object({ note: z.string().nullable() }),
  },
  {
    curr: object({ tags: z.array(z.enum(['a'])) }),
    input: 'breaking',
    message: 'Input field "tags[]" enum values removed: "b"',
    name: 'array item enum value removed',
    output: 'info',
    prev: object({ tags: z.array(z.enum(['a', 'b'])) }),
  },
  {
    curr: { type: 'integer' },
    input: 'breaking',
    message: 'Input schema type narrowed: number -> integer',
    name: 'number limited to integer',
    output: 'info',
    prev: { type: 'number' },
  },
  {
    curr: {
      additionalProperties: { maxLength: 3, type: 'string' },
      type: 'object',
    },
    input: 'breaking',
    message: 'Input field "*" constraint tightened: maxLength none -> 3',
    name: 'record values limited',
    output: 'info',
    prev: { additionalProperties: { type: 'string' }, type: 'object' },
  },
  {
    curr: { additionalProperties: false, type: 'object' },
    input: 'breaking',
    message: 'Input field "*" type narrowed: unknown -> never',
    name: 'record closed to additional properties',
    output: 'info',
    prev: { type: 'object' },
  },
  {
    curr: { minLength: 3, type: 'string' },
    input: 'breaking',
    message: 'Input schema constraint tightened: minLength 1 -> 3',
    name: 'lower bound raised',
    output: 'info',
    prev: { minLength: 1, type: 'string' },
  },
  {
    curr: { maxItems: 2, type: 'array' },
    input: 'breaking',
    message: 'Input schema constraint tightened: maxItems none -> 2',
    name: 'upper bound added',
    output: 'info',
    prev: { type: 'array' },
  },
  {
    curr: { pattern: '^a', type: 'string' },
    input: 'breaking',
    message: 'Input schema constraint tightened: pattern added',
    name: 'pattern added',
    output: 'info',
    prev: { type: 'string' },
  },
];

const flip = (severity: Severity): Severity =>
  severity === 'breaking' ? 'info' : 'breaking';

describe('deriveSchemaDiff', () => {
  describe('variance', () => {
    for (const row of narrowingCases) {
      test(`${row.name}: narrowing breaks input, not output`, () => {
        expect(worst(INPUT, row.prev, row.curr)).toBe(row.input);
        expect(worst(OUTPUT, row.prev, row.curr)).toBe(row.output);
        expect(messages(INPUT, row.prev, row.curr)).toContain(row.message);
      });

      test(`${row.name}: the reverse widens and breaks output, not input`, () => {
        expect(worst(INPUT, row.curr, row.prev)).toBe(flip(row.input));
        expect(worst(OUTPUT, row.curr, row.prev)).toBe(flip(row.output));
      });

      test(`${row.name}: either direction breaks an invariant schema`, () => {
        expect(worst(ENTITY, row.prev, row.curr)).toBe('breaking');
        expect(worst(ENTITY, row.curr, row.prev)).toBe('breaking');
      });
    }
  });

  describe('fields', () => {
    test('a removed field is breaking in every position and at any depth', () => {
      const prev = object({
        items: z.array(z.object({ id: z.string(), total: z.number() })),
      });
      const curr = object({ items: z.array(z.object({ id: z.string() })) });
      for (const subject of [INPUT, OUTPUT, ENTITY]) {
        expect(worst(subject, prev, curr)).toBe('breaking');
      }
      expect(messages(OUTPUT, prev, curr)).toEqual([
        'Output field "items[].total" removed',
      ]);
    });

    test('a required field added inside a nested object breaks input only', () => {
      const prev = object({ filter: z.object({}) });
      const curr = object({ filter: z.object({ tenant: z.string() }) });
      expect(deriveSchemaDiff(INPUT, prev, curr)).toEqual([
        {
          message: 'Required input field "filter.tenant" added',
          severity: 'breaking',
        },
      ]);
      expect(worst(OUTPUT, prev, curr)).toBe('info');
      expect(worst(ENTITY, prev, curr)).toBe('breaking');
    });

    test('an added optional field is informational everywhere', () => {
      const prev = object({ a: z.string() });
      const curr = object({ a: z.string(), b: z.string().optional() });
      for (const subject of [INPUT, OUTPUT, ENTITY]) {
        expect(worst(subject, prev, curr)).toBe('info');
      }
      expect(messages(INPUT, prev, curr)).toEqual([
        'Optional input field "b" added',
      ]);
      expect(messages(OUTPUT, prev, curr)).toEqual(['Output field "b" added']);
    });

    test('an added required output field is informational', () => {
      const prev = object({ a: z.string() });
      const curr = object({ a: z.string(), b: z.string() });
      expect(deriveSchemaDiff(OUTPUT, prev, curr)).toEqual([
        { message: 'Output field "b" added', severity: 'info' },
      ]);
      expect(worst(ENTITY, prev, curr)).toBe('breaking');
    });

    test('an output field that may now be missing is breaking', () => {
      const prev = object({ a: z.string() });
      const curr = object({ a: z.string().optional() });
      expect(deriveSchemaDiff(OUTPUT, prev, curr)).toEqual([
        {
          message: 'Output field "a" changed from required to optional',
          severity: 'breaking',
        },
      ]);
      expect(worst(INPUT, prev, curr)).toBe('info');
    });

    test('a default keeps an output field present, but lets an input omit it', () => {
      const plain = object({ s: z.string() });
      const defaulted = object({ s: z.string().default('open') });
      const optional = object({ s: z.string().optional() });

      expect(worst(OUTPUT, plain, defaulted)).toBe('info');
      expect(worst(OUTPUT, defaulted, plain)).toBe('warning');
      expect(worst(OUTPUT, defaulted, optional)).toBe('breaking');
      expect(worst(OUTPUT, optional, defaulted)).toBe('warning');

      expect(worst(INPUT, defaulted, plain)).toBe('breaking');
      expect(worst(INPUT, defaulted, optional)).toBe('warning');
    });

    describe('fields named like built-in object members', () => {
      const named = (schemas: string): JsonSchema =>
        JSON.parse(`{"properties":{${schemas}},"type":"object"}`) as JsonSchema;
      const without = named('');
      const withThree = named(
        '"constructor":{"type":"string"},"toString":{"type":"string"},"__proto__":{"type":"string"}'
      );

      test('a changed field is compared as its own schema', () => {
        expect(
          deriveSchemaDiff(
            INPUT,
            named('"constructor":{"type":"string"}'),
            named('"constructor":{"type":"number"}')
          )
        ).toEqual([
          {
            message: 'Input field "constructor" type changed: string -> number',
            severity: 'breaking',
          },
        ]);
        expect(deriveSchemaDiff(INPUT, withThree, withThree)).toEqual([]);
      });

      test('a removed field is reported as removed', () => {
        expect(messages(INPUT, withThree, without)).toEqual([
          'Input field "__proto__" removed',
          'Input field "constructor" removed',
          'Input field "toString" removed',
        ]);
      });

      // Every object inherits these members, so one without the field stops
      // validating once the field is declared, optional or not.
      test('an added field is breaking in every position, even when optional', () => {
        for (const subject of [INPUT, OUTPUT, ENTITY]) {
          const label = `${subject.label.charAt(0).toUpperCase()}${subject.label.slice(1)}`;
          expect(deriveSchemaDiff(subject, without, withThree)).toEqual(
            ['__proto__', 'constructor', 'toString'].map((name) => ({
              message: `${label} field "${name}" added under a built-in object member name`,
              severity: 'breaking',
            }))
          );
        }
      });

      test('the validator rejects an object that lacks such an optional field', () => {
        const declared = z.object({ toString: z.string().optional() });
        expect(declared.safeParse({}).success).toBe(false);
      });
    });
  });

  describe('types', () => {
    test('an incomparable type change is breaking in every position', () => {
      const prev = schema(z.array(z.string()));
      const curr = schema(z.array(z.number()));
      for (const subject of [INPUT, OUTPUT, ENTITY]) {
        expect(worst(subject, prev, curr)).toBe('breaking');
      }
      expect(messages(OUTPUT, prev, curr)).toEqual([
        'Output field "[]" type changed: string -> number',
      ]);
    });

    test('a root schema that is not an object is compared', () => {
      expect(
        deriveSchemaDiff(OUTPUT, schema(z.string()), schema(z.number()))
      ).toEqual([
        {
          message: 'Output schema type changed: string -> number',
          severity: 'breaking',
        },
      ]);
    });

    test('an enum replaced by an unrelated type is breaking both ways', () => {
      const prev = schema(z.enum(['a', 'b']));
      const curr = schema(z.number());
      expect(worst(INPUT, prev, curr)).toBe('breaking');
      expect(worst(OUTPUT, prev, curr)).toBe('breaking');
    });

    test('a changed literal is breaking both ways', () => {
      const prev = object({ kind: z.literal('a') });
      const curr = object({ kind: z.literal('b') });
      expect(worst(INPUT, prev, curr)).toBe('breaking');
      expect(worst(OUTPUT, prev, curr)).toBe('breaking');
    });
  });

  describe('unions', () => {
    test('member order alone is not a change', () => {
      const prev = schema(z.union([z.string(), z.number()]));
      const curr = schema(z.union([z.number(), z.string()]));
      expect(deriveSchemaDiff(OUTPUT, prev, curr)).toEqual([]);
    });

    test('a changed variant is compared in place by its discriminator', () => {
      const variant = (kind: string, shape: Record<string, z.ZodType>) =>
        z.object({ kind: z.literal(kind), ...shape });
      const prev = schema(
        z.union([
          variant('card', { last4: z.string() }),
          variant('bank', { iban: z.string() }),
        ])
      );
      const curr = schema(
        z.union([
          variant('bank', { iban: z.string() }),
          variant('card', { brand: z.string(), last4: z.string() }),
        ])
      );
      expect(deriveSchemaDiff(INPUT, prev, curr)).toEqual([
        { message: 'Required input field "brand" added', severity: 'breaking' },
      ]);
      expect(worst(OUTPUT, prev, curr)).toBe('info');
    });

    test('a new variant widens the union', () => {
      const prev = schema(z.union([z.object({ kind: z.literal('a') })]));
      const curr = schema(
        z.union([
          z.object({ kind: z.literal('a') }),
          z.object({ kind: z.literal('b') }),
        ])
      );
      expect(worst(INPUT, prev, curr)).toBe('info');
      expect(worst(OUTPUT, prev, curr)).toBe('breaking');
    });

    test('a member already accepted by a wider member is not reported twice', () => {
      const prev: JsonSchema = {
        anyOf: [{ type: 'string' }, { type: 'integer' }],
      };
      const curr: JsonSchema = {
        anyOf: [{ type: 'string' }, { type: 'number' }],
      };
      expect(messages(INPUT, prev, curr)).toEqual([
        'Input schema union member added: number',
      ]);
    });

    test('a member that states no type does not stand in for a removed member', () => {
      const prev: JsonSchema = { anyOf: [{ type: 'string' }, {}] };
      const curr: JsonSchema = { anyOf: [{ type: 'number' }, {}] };
      expect(deriveSchemaDiff(INPUT, prev, curr)).toEqual([
        {
          message: 'Input schema union member removed: string',
          severity: 'breaking',
        },
        {
          message: 'Input schema union member added: number',
          severity: 'info',
        },
      ]);
      expect(worst(OUTPUT, prev, curr)).toBe('breaking');
    });

    test('a catch-all member added beside a narrower one widens the union', () => {
      const narrow: JsonSchema = {
        properties: { a: { type: 'string' } },
        type: 'object',
      };
      const prev: JsonSchema = { anyOf: [narrow, { type: 'null' }] };
      const curr: JsonSchema = {
        anyOf: [narrow, { type: 'null' }, { type: 'object' }],
      };
      expect(deriveSchemaDiff(OUTPUT, prev, curr)).toEqual([
        {
          message: 'Output schema union member added: object',
          severity: 'breaking',
        },
      ]);
    });

    test('a member the saved schema cannot describe never covers another', () => {
      const both = object({
        when: z.union([z.string(), z.date(), z.record(z.string(), z.number())]),
      });
      const one = object({ when: z.union([z.string(), z.date()]) });
      expect(worst(INPUT, both, one)).toBe('breaking');
      expect(worst(OUTPUT, one, both)).toBe('breaking');

      const nested = object({
        at: z.union([
          z.object({ value: z.date() }),
          z.object({ value: z.map(z.string(), z.string()) }),
        ]),
      });
      const single = object({
        at: z.union([z.object({ value: z.date() }), z.null()]),
      });
      expect(worst(INPUT, nested, single)).toBe('breaking');
    });

    test('a BigInt literal can be compared', () => {
      expect(
        worst(INPUT, object({ id: z.string() }), object({ id: z.literal(1n) }))
      ).toBe('breaking');
    });

    test('a union spelled differently with the same values is informational', () => {
      const prev: JsonSchema = {
        anyOf: [{ type: 'string' }, { type: 'number' }],
      };
      const curr: JsonSchema = {
        anyOf: [
          { type: 'string' },
          { type: 'number' },
          { maxLength: 3, type: 'string' },
        ],
      };
      for (const subject of [INPUT, OUTPUT, ENTITY]) {
        expect(deriveSchemaDiff(subject, prev, curr)).toEqual([
          {
            message: `${subject.label.charAt(0).toUpperCase()}${subject.label.slice(1)} schema union members restated`,
            severity: 'info',
          },
        ]);
      }
    });

    test('values are compared across the whole union, not one member at a time', () => {
      const prev = object({ s: z.enum(['open', 'closed']) });
      const curr = object({
        s: z.union([z.literal('open'), z.literal('closed'), z.literal(0)]),
      });
      expect(messages(INPUT, prev, curr)).toEqual([
        'Input field "s" enum values added: 0',
      ]);
      expect(worst(INPUT, prev, curr)).toBe('info');
      expect(worst(OUTPUT, prev, curr)).toBe('breaking');
      expect(messages(INPUT, curr, prev)).toEqual([
        'Input field "s" enum values removed: 0',
      ]);
    });

    test('a value another member accepts is not reported as removed', () => {
      const prev = object({ s: z.enum(['a', 'b']).nullable() });
      const curr = object({
        s: z.union([z.literal('a'), z.string(), z.null()]),
      });
      expect(messages(INPUT, prev, curr)).toEqual([
        'Input field "s" union member added: string',
      ]);
    });

    test('a boolean and its two literals are the same type', () => {
      const pair = z.union([z.literal(true), z.literal(false)]);
      const either: JsonSchema = { enum: [true, false] };
      for (const subject of [INPUT, OUTPUT, ENTITY]) {
        const plain = object({
          on: z.boolean(),
          other: z.boolean().nullable(),
        });
        const listed = object({ on: pair, other: pair.nullable() });
        expect(worst(subject, plain, listed)).toBe('info');
        expect(worst(subject, listed, plain)).toBe('info');
        expect(worst(subject, { type: 'boolean' }, either)).toBe('none');
        expect(worst(subject, either, { type: 'boolean' })).toBe('none');
      }
    });

    test('an object that only restates a boolean field is unchanged', () => {
      const listed = object({ on: z.literal([true, false]) });
      const plain = object({ on: z.boolean() });
      const nested = (field: JsonSchema): JsonSchema => ({
        items: { anyOf: [field, { type: 'null' }] },
        type: 'array',
      });
      for (const subject of [INPUT, OUTPUT, ENTITY]) {
        expect(worst(subject, listed, plain)).toBe('none');
        expect(worst(subject, plain, listed)).toBe('none');
        expect(worst(subject, nested(listed), nested(plain))).toBe('none');
      }
    });

    test('one new member may cover several old ones', () => {
      const prev = object({
        s: z.union([
          z.array(z.literal('a')),
          z.array(z.literal('b')),
          z.string(),
        ]),
      });
      const curr = object({
        s: z.union([
          z.array(z.enum(['a', 'b'])),
          z.array(z.number()),
          z.string(),
        ]),
      });
      expect(messages(INPUT, prev, curr)).toEqual([
        'Input field "s[]" enum values added: "b"',
        'Input field "s" union member added: array<number>',
      ]);
      expect(worst(INPUT, prev, curr)).toBe('info');
      expect(messages(OUTPUT, curr, prev)).toContain(
        'Output field "s" union member removed: array<number>'
      );
      expect(worst(OUTPUT, curr, prev)).toBe('info');
    });

    test('a boolean that loses one of its values narrows', () => {
      const prev = object({ on: z.union([z.boolean(), z.literal('auto')]) });
      const curr = object({
        on: z.union([z.literal(true), z.literal('auto')]),
      });
      expect(messages(INPUT, prev, curr)).toEqual([
        'Input field "on" enum values removed: false',
      ]);
      expect(worst(INPUT, prev, curr)).toBe('breaking');
      expect(worst(OUTPUT, prev, curr)).toBe('info');
    });

    test('an array member another member already accepts changes nothing', () => {
      const all = z.array(z.string());
      const prev = object({ s: all });
      const curr = object({
        s: z.union([z.array(z.enum(['a', 'b'])), all.describe('Names')]),
      });
      for (const subject of [INPUT, OUTPUT, ENTITY]) {
        expect(worst(subject, prev, curr)).toBe('info');
        expect(worst(subject, curr, prev)).toBe('info');
      }
    });

    test('a widened member is compared with itself, not with a new narrow one', () => {
      const prev = object({ s: z.array(z.string()) });
      const curr = object({
        s: z.union([
          z.array(z.enum(['a', 'b'])),
          z.array(z.union([z.string(), z.number()])),
        ]),
      });
      expect(messages(INPUT, prev, curr)).toEqual([
        'Input field "s[]" union member added: number',
      ]);
      expect(worst(INPUT, prev, curr)).toBe('info');
      expect(worst(OUTPUT, prev, curr)).toBe('breaking');
      expect(worst(INPUT, curr, prev)).toBe('breaking');
      expect(worst(OUTPUT, curr, prev)).toBe('info');
    });

    test('a member is paired with the one it matches, whatever the order', () => {
      const strings = z.array(z.string());
      const numbers = z.array(z.number());
      const prev = object({ s: z.union([strings, numbers]) });
      const curr = object({ s: numbers.describe('Counts') });
      expect(messages(OUTPUT, prev, curr)).toContain(
        'Output field "s" union member removed: array<string>'
      );
      expect(worst(OUTPUT, prev, curr)).toBe('info');
      expect(worst(INPUT, prev, curr)).toBe('breaking');
    });

    test('a default on a member another member accepts is compared', () => {
      const without: JsonSchema = { type: 'string' };
      const withDefault: JsonSchema = {
        anyOf: [{ const: 'a', default: 'a' }, { type: 'string' }],
      };
      for (const subject of [INPUT, OUTPUT, ENTITY]) {
        const label = `${subject.label.charAt(0).toUpperCase()}${subject.label.slice(1)}`;
        expect(deriveSchemaDiff(subject, withDefault, without)).toEqual([
          {
            message: `${label} schema default changed: "a" -> (none)`,
            severity: 'warning',
          },
        ]);
        expect(deriveSchemaDiff(subject, without, withDefault)).toEqual([
          {
            message: `${label} schema default changed: (none) -> "a"`,
            severity: 'warning',
          },
        ]);
      }
    });

    test('a default inside a member another member accepts is compared', () => {
      const broad: JsonSchema = {
        properties: { x: { type: 'string' }, y: { type: 'string' } },
        required: ['x'],
        type: 'object',
      };
      const union = (value: string): JsonSchema => ({
        anyOf: [
          {
            properties: {
              x: { const: 'a' },
              y: { default: value, type: 'string' },
            },
            required: ['x'],
            type: 'object',
          },
          broad,
        ],
      });
      for (const subject of [INPUT, OUTPUT, ENTITY]) {
        const label = `${subject.label.charAt(0).toUpperCase()}${subject.label.slice(1)}`;
        expect(messages(subject, union('old'), union('new'))).toEqual([
          `${label} field "y" default changed: "old" -> "new"`,
        ]);
        expect(worst(subject, union('old'), union('new'))).toBe('warning');
      }
    });

    test('two members that swap defaults are both reported', () => {
      const branch = (x: string, y: string): JsonSchema => ({
        properties: { x: { const: x }, y: { default: y, type: 'string' } },
        required: ['x'],
        type: 'object',
      });
      const union = (first: string, second: string): JsonSchema => ({
        anyOf: [
          branch('a', first),
          branch('b', second),
          {
            properties: { x: { type: 'string' }, y: { type: 'string' } },
            required: ['x'],
            type: 'object',
          },
        ],
      });
      expect(messages(INPUT, union('A', 'B'), union('B', 'A'))).toEqual([
        'Input field "y" default changed: "A" -> "B"',
        'Input field "y" default changed: "B" -> "A"',
      ]);
      expect(worst(OUTPUT, union('A', 'B'), union('B', 'A'))).toBe('warning');
    });

    test('a default on a new member is reported beside the member', () => {
      const prev = object({ s: z.string() });
      const curr: JsonSchema = {
        properties: {
          s: { anyOf: [{ type: 'string' }, { default: 5, type: 'number' }] },
        },
        required: ['s'],
        type: 'object',
      };
      expect(messages(INPUT, prev, curr)).toEqual([
        'Input field "s" default changed: (none) -> 5',
        'Input field "s" union member added: number',
      ]);
    });

    test('deeply nested unions are compared in reasonable time', () => {
      const nest = (depth: number, leaf: JsonSchema): JsonSchema => {
        if (depth === 0) {
          return leaf;
        }
        const inner = nest(depth - 1, leaf);
        return {
          anyOf: [
            { items: inner, type: 'array' },
            {
              items: { anyOf: [inner, { type: 'null' }] },
              type: 'array',
            },
            { properties: { inner }, type: 'object' },
          ],
        };
      };
      expect(
        worst(INPUT, nest(6, { type: 'string' }), nest(6, { type: 'number' }))
      ).toBe('breaking');
    });

    test('a default on a nested union is compared', () => {
      const nested = (value: string): JsonSchema =>
        object({
          s: z.union([
            z.union([z.string(), z.number()]).default(value),
            z.null(),
          ]),
        });
      expect(deriveSchemaDiff(INPUT, nested('a'), nested('b'))).toEqual([
        {
          message: 'Input field "s" default changed: "a" -> "b"',
          severity: 'warning',
        },
      ]);
    });

    test('a description on a nested union, or its grouping, is informational', () => {
      const flat = object({ s: z.union([z.string(), z.number(), z.null()]) });
      const grouped = object({
        s: z.union([z.union([z.string(), z.number()]), z.null()]),
      });
      const described = object({
        s: z.union([
          z.union([z.string(), z.number()]).describe('An id'),
          z.null(),
        ]),
      });
      expect(messages(INPUT, flat, grouped)).toEqual([
        'Input field "s" union members restated',
      ]);
      expect(messages(INPUT, grouped, described)).toEqual([
        'Input field "s" annotation updated: description',
      ]);
      expect(worst(ENTITY, flat, described)).toBe('info');
    });

    test('a union beside other keywords cannot be classified', () => {
      const prev: JsonSchema = { anyOf: [{ type: 'string' }], type: 'string' };
      const curr: JsonSchema = { anyOf: [{ type: 'number' }], type: 'string' };
      expect(worst(INPUT, prev, curr)).toBe('breaking');
      expect(worst(OUTPUT, prev, curr)).toBe('breaking');
    });
  });

  describe('defaults and annotations', () => {
    test('a changed default is a warning, not a contract break', () => {
      const prev = object({ limit: z.number().default(10) });
      const curr = object({ limit: z.number().default(50) });
      expect(deriveSchemaDiff(INPUT, prev, curr)).toEqual([
        {
          message: 'Input field "limit" default changed: 10 -> 50',
          severity: 'warning',
        },
      ]);
    });

    test('a default on a field that was required is informational', () => {
      const prev = object({ limit: z.number() });
      const curr = object({ limit: z.number().default(10) });
      expect(deriveSchemaDiff(INPUT, prev, curr)).toEqual([
        { message: 'Input field "limit" default added: 10', severity: 'info' },
        {
          message: 'Input field "limit" changed from required to optional',
          severity: 'info',
        },
      ]);
    });

    test('a removed default that leaves the field required is breaking for input', () => {
      const prev = object({ limit: z.number().default(10) });
      const curr = object({ limit: z.number() });
      expect(worst(INPUT, prev, curr)).toBe('breaking');
    });

    test('array order in a default is significant', () => {
      const prev: JsonSchema = { default: ['a', 'b'], type: 'array' };
      const curr: JsonSchema = { default: ['b', 'a'], type: 'array' };
      expect(worst(INPUT, prev, curr)).toBe('warning');
    });

    test('a description change at any depth is informational', () => {
      const prev = object({ a: z.object({ b: z.string().describe('old') }) });
      const curr = object({ a: z.object({ b: z.string().describe('new') }) });
      expect(deriveSchemaDiff(OUTPUT, prev, curr)).toEqual([
        {
          message: 'Output field "a.b" annotation updated: description',
          severity: 'info',
        },
      ]);
    });

    test('key order and required order are not changes', () => {
      const prev: JsonSchema = {
        properties: { a: { type: 'string' }, b: { type: 'string' } },
        required: ['a', 'b'],
        type: 'object',
      };
      const curr = JSON.parse(
        '{"required":["b","a"],"type":"object","properties":{"b":{"type":"string"},"a":{"type":"string"}}}'
      ) as JsonSchema;
      expect(deriveSchemaDiff(INPUT, prev, curr)).toEqual([]);
    });
  });

  describe('additional properties', () => {
    test('a field declared on a closed object is compared with what the key allowed', () => {
      const prev: JsonSchema = {
        additionalProperties: false,
        properties: {},
        type: 'object',
      };
      const curr: JsonSchema = {
        additionalProperties: false,
        properties: { a: { type: 'string' } },
        type: 'object',
      };
      expect(deriveSchemaDiff(OUTPUT, prev, curr)).toEqual([
        {
          message: 'Output field "a" type widened: never -> string',
          severity: 'breaking',
        },
      ]);
      expect(worst(INPUT, prev, curr)).toBe('info');
    });

    test('a field declared on a typed record narrows or widens by its type', () => {
      const prev: JsonSchema = {
        additionalProperties: { type: 'number' },
        type: 'object',
      };
      const curr: JsonSchema = {
        additionalProperties: { type: 'number' },
        properties: { a: { type: 'string' } },
        type: 'object',
      };
      expect(messages(INPUT, prev, curr)).toEqual([
        'Input field "a" type changed: number -> string',
      ]);
      expect(worst(INPUT, prev, curr)).toBe('breaking');
    });

    test('spelling out a default is not a change', () => {
      const prev: JsonSchema = { type: 'object' };
      const curr: JsonSchema = {
        additionalProperties: {},
        minProperties: 0,
        properties: {},
        required: [],
        type: 'object',
      };
      expect(deriveSchemaDiff(INPUT, prev, curr)).toEqual([]);
      expect(
        deriveSchemaDiff(
          INPUT,
          { type: 'array' },
          { items: true, minItems: 0, type: 'array', uniqueItems: false }
        )
      ).toEqual([]);
    });
  });

  describe('what it cannot classify', () => {
    const cases: readonly (readonly [string, JsonSchema, JsonSchema])[] = [
      [
        'an unknown keyword',
        { type: 'string' },
        { contentEncoding: 'base64', type: 'string' },
      ],
      ['a reference', { $ref: '#/a' }, { $ref: '#/b' }],
      [
        'tuple items',
        { items: [{ type: 'string' }], type: 'array' },
        { items: [{ type: 'number' }], type: 'array' },
      ],
      [
        'a malformed required list',
        { required: 'a', type: 'object' },
        { required: 'b', type: 'object' },
      ],
      [
        'a changed pattern',
        { pattern: '^a', type: 'string' },
        { pattern: '^b', type: 'string' },
      ],
      [
        'a keyword for a type the schema does not allow',
        { properties: { a: {} }, type: 'string' },
        { properties: { b: {} }, type: 'string' },
      ],
    ];

    for (const [name, prev, curr] of cases) {
      test(`${name} is breaking in every position`, () => {
        for (const subject of [INPUT, OUTPUT, ENTITY]) {
          expect(worst(subject, prev, curr)).toBe('breaking');
          expect(worst(subject, curr, prev)).toBe('breaking');
        }
      });
    }

    test('names the keyword it could not classify', () => {
      expect(
        messages(INPUT, { type: 'string' }, { format: 'x', not: {} })
      ).toContain('Input schema keyword changed: not');
    });
  });

  describe('nodes that state no type', () => {
    const typed: readonly (readonly [string, JsonSchema])[] = [
      ['a type', { type: 'string' }],
      ['a list of types', { type: ['string', 'null'] }],
      ['a constant', { const: 'a' }],
      ['an enum', { enum: ['a', 'b'] }],
      ['a union', { anyOf: [{ type: 'string' }, { type: 'null' }] }],
      ['an object', { properties: { a: { type: 'string' } }, type: 'object' }],
      ['an array', { items: { type: 'string' }, type: 'array' }],
    ];

    for (const [name, node] of typed) {
      test(`a change between no stated type and ${name} is breaking both ways`, () => {
        const untyped: JsonSchema = { description: 'saved without a type' };
        for (const subject of [INPUT, OUTPUT, ENTITY]) {
          expect(worst(subject, untyped, node)).toBe('breaking');
          expect(worst(subject, node, untyped)).toBe('breaking');
        }
      });
    }

    test('the detail names both sides', () => {
      expect(messages(INPUT, { type: 'string' }, {})).toEqual([
        'Input schema type changed: string -> unknown',
      ]);
      expect(messages(OUTPUT, {}, { const: 'a' })).toEqual([
        'Output schema type changed: unknown -> "a"',
      ]);
    });

    test('two nodes that state no type differ only in their annotations', () => {
      expect(
        deriveSchemaDiff(INPUT, { description: 'a' }, { description: 'b' })
      ).toEqual([
        {
          message: 'Input schema annotation updated: description',
          severity: 'info',
        },
      ]);
    });

    test('array items and record values that state no type are not comparable with typed ones', () => {
      const anyItems: JsonSchema = { items: {}, type: 'array' };
      const stringItems: JsonSchema = {
        items: { type: 'string' },
        type: 'array',
      };
      const anyValues: JsonSchema = { type: 'object' };
      const stringValues: JsonSchema = {
        additionalProperties: { type: 'string' },
        type: 'object',
      };
      for (const subject of [INPUT, OUTPUT]) {
        expect(worst(subject, anyItems, stringItems)).toBe('breaking');
        expect(worst(subject, stringItems, anyItems)).toBe('breaking');
        expect(worst(subject, anyValues, stringValues)).toBe('breaking');
        expect(worst(subject, stringValues, anyValues)).toBe('breaking');
      }
    });

    test('a node with a constraint but no type is not comparable with a typed one', () => {
      expect(messages(INPUT, { type: 'string' }, { minLength: 0 })).toEqual([
        'Input schema type changed: string -> unknown',
      ]);
      expect(worst(INPUT, { const: 'a' }, { maxLength: 3 })).toBe('breaking');
      expect(worst(OUTPUT, { maxLength: 3 }, { const: 'a' })).toBe('breaking');
    });
  });

  describe('listed values', () => {
    test('a value its own type rules out is not counted', () => {
      const prev: JsonSchema = { enum: ['a', 1], type: 'string' };
      const curr: JsonSchema = { enum: ['a', 1], type: ['string', 'number'] };
      expect(deriveSchemaDiff(OUTPUT, prev, curr)).toEqual([
        {
          message: 'Output schema enum values added: 1',
          severity: 'breaking',
        },
      ]);
      expect(worst(INPUT, curr, prev)).toBe('breaking');
    });
  });

  describe('keys governed by additional properties', () => {
    test('a required key is compared with the schema for undeclared keys', () => {
      const prev: JsonSchema = {
        additionalProperties: { type: 'string' },
        required: ['a'],
        type: 'object',
      };
      const curr: JsonSchema = {
        additionalProperties: { type: 'string' },
        properties: { a: { type: 'number' } },
        required: ['a'],
        type: 'object',
      };
      expect(deriveSchemaDiff(OUTPUT, prev, curr)).toEqual([
        {
          message: 'Output field "a" type changed: string -> number',
          severity: 'breaking',
        },
      ]);
    });
  });

  describe('missing schemas', () => {
    const missing: { readonly schema?: JsonSchema } = {};

    test('two missing schemas compare equal', () => {
      expect(deriveSchemaDiff(OUTPUT, missing.schema, missing.schema)).toEqual(
        []
      );
    });

    test('a removed schema is breaking in every position', () => {
      const prev = object({ a: z.string() });
      for (const subject of [INPUT, OUTPUT, ENTITY]) {
        expect(deriveSchemaDiff(subject, prev, missing.schema)).toEqual([
          {
            message: `${subject.label.charAt(0).toUpperCase()}${subject.label.slice(1)} schema removed`,
            severity: 'breaking',
          },
        ]);
      }
    });

    test('a schema declared where none was saved limits input, not output', () => {
      const curr = object({ a: z.string() });
      expect(deriveSchemaDiff(OUTPUT, missing.schema, curr)).toEqual([
        { message: 'Output schema declared', severity: 'info' },
      ]);
      expect(deriveSchemaDiff(INPUT, missing.schema, curr)).toEqual([
        { message: 'Input schema declared', severity: 'breaking' },
      ]);
      expect(worst(ENTITY, missing.schema, curr)).toBe('breaking');
    });

    test('a missing schema equals one that states no type', () => {
      expect(deriveSchemaDiff(OUTPUT, missing.schema, {})).toEqual([]);
      expect(deriveSchemaDiff(OUTPUT, {}, missing.schema)).toEqual([]);
    });
  });
});

describe('deriveSchemaDiffDetailSeverity', () => {
  const corpus: readonly (readonly [JsonSchema, JsonSchema])[] = [
    ...narrowingCases.map((row) => [row.prev, row.curr] as const),
    [
      object({ a: z.string(), gone: z.string() }),
      object({ a: z.number().default(1), b: z.string().describe('x') }),
    ],
    [
      { pattern: '^a', type: 'string' },
      { format: 'x', pattern: '^b' },
    ],
    [{ items: [{}] }, { $ref: '#/a' }],
  ];
  const subjects: readonly SchemaDiffSubject[] = [
    INPUT,
    OUTPUT,
    ENTITY,
    { label: 'layer "ten\\"ant" input', variance: 'input' },
  ];

  test('recovers the severity of every detail the diff can produce', () => {
    let checked = 0;
    for (const subject of subjects) {
      for (const [prev, curr] of corpus) {
        for (const detail of [
          ...deriveSchemaDiff(subject, prev, curr),
          ...deriveSchemaDiff(subject, curr, prev),
        ]) {
          expect([
            detail.message,
            deriveSchemaDiffDetailSeverity(detail.message),
          ]).toEqual([detail.message, detail.severity]);
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  test('is not misled by wording inside a field name or a value', () => {
    const curr = JSON.parse(
      '{"properties":{"a\\" removed":{"type":"string"}},"type":"object"}'
    ) as JsonSchema;
    const [detail] = deriveSchemaDiff(OUTPUT, object({}), curr);
    expect(detail?.severity).toBe('info');
    expect(deriveSchemaDiffDetailSeverity(detail?.message ?? '')).toBe('info');
    expect(
      deriveSchemaDiffDetailSeverity(
        'Input field "a" enum values added: "x\\" removed"'
      )
    ).toBe('info');
  });

  test('ignores details that do not describe a schema', () => {
    expect(deriveSchemaDiffDetailSeverity('CLI path changed: a -> b')).toBe(
      undefined
    );
    expect(deriveSchemaDiffDetailSeverity('Surface "http" removed')).toBe(
      undefined
    );
  });
});
