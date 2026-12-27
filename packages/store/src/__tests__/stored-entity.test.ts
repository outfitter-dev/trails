import { describe, expect, test } from 'bun:test';
import { z } from 'zod';

import { mergeStoredEntity, readStoredEntity } from '../stored-entity.js';

const tagged = z.string().transform((value) => `#${value}`);

const read = (schema: z.ZodObject, stored: unknown) => {
  const result = readStoredEntity(schema, stored);
  return result.success
    ? result.data
    : result.issues.map((issue) => issue.message);
};

/** What a backend that stores JSON reads back for a parsed input. */
const roundTrip = (schema: z.ZodObject, input: unknown) => {
  const saved = schema.parse(input);
  const text = JSON.stringify(saved);
  return { read: read(schema, JSON.parse(text)), saved };
};

describe('readStoredEntity', () => {
  test('returns transformed values as they were saved', () => {
    const schema = z.object({
      codec: z.codec(z.string(), z.number(), {
        decode: Number,
        encode: String,
      }),
      length: z.string().transform((value) => value.length),
      list: z.array(tagged),
      maybe: tagged.optional(),
      nested: z.object({ tag: tagged }),
      none: tagged.nullable(),
      optionalInput: z
        .string()
        .optional()
        .transform((value) => value?.trim()),
      pair: z.tuple([tagged, z.number()]),
      piped: tagged.pipe(z.string().min(3)),
      preprocessed: z.preprocess((value) => `#${String(value)}`, z.string()),
      record: z.record(z.string(), tagged),
      short: z
        .string()
        .max(3)
        .overwrite((value) => `#${value}`),
      union: z.union([tagged, z.number()]),
      written: z.string().check((payload) => {
        payload.value = `#${payload.value}`;
      }),
    });
    const result = roundTrip(schema, {
      codec: '5',
      length: 'four',
      list: ['a'],
      nested: { tag: 'a' },
      none: null,
      pair: ['a', 1],
      piped: 'ab',
      preprocessed: 'a',
      record: { key: 'a' },
      short: 'abc',
      union: 'a',
      written: 'a',
    });
    expect(result.read).toEqual(result.saved);
    expect(result.saved).toMatchObject({ length: 4, short: '#abc' });
  });

  test('brings dates back, also from a transform', () => {
    const day = 86_400_000;
    const schema = z.object({
      coerced: z.coerce.date(),
      dates: z.array(z.date()).default([]),
      isoText: z.coerce.date().transform((date) => date.toISOString()),
      nextDay: z
        .string()
        .transform((value) => new Date(Date.parse(value) + day)),
      parsed: z.string().pipe(z.coerce.date()),
      plain: z.date().optional(),
    });
    const at = '2026-01-02T00:00:00.000Z';
    const result = roundTrip(schema, {
      coerced: at,
      dates: [new Date(at)],
      isoText: at,
      nextDay: at,
      parsed: at,
      plain: new Date(at),
    });
    expect(result.read).toEqual(result.saved);
    expect(result.saved['nextDay']).toEqual(new Date('2026-01-03'));
    expect(result.saved['isoText']).toBe(at);
  });

  test('fills the defaults of fields added later', () => {
    const schema = z.object({
      id: z.string(),
      nested: z.object({ size: z.number().default(3), tag: tagged }),
      prefaulted: tagged.prefault('new'),
      state: z.string().default('open'),
      tag: tagged.default('none'),
    });
    expect(read(schema, { id: 'a', nested: { tag: '#a' } })).toEqual({
      id: 'a',
      nested: { size: 3, tag: '#a' },
      prefaulted: '#new',
      state: 'open',
      tag: 'none',
    });
  });

  test('drops a field the schema no longer has', () => {
    expect(
      read(z.object({ id: z.string(), tag: tagged }), {
        id: 'a',
        old: 1,
        tag: '#a',
      })
    ).toEqual({ id: 'a', tag: '#a' });
  });

  test('still refuses a row that does not fit the schema', () => {
    const schema = z
      .object({
        count: z.number(),
        name: z.string().trim().min(2, 'too short'),
        tag: tagged,
      })
      .refine(({ count }) => count < 10, 'too many');
    expect(read(schema, { count: 1, name: 'ab', tag: '#a' })).toEqual({
      count: 1,
      name: 'ab',
      tag: '#a',
    });
    expect(read(schema, { count: 'x', name: 'ab', tag: '#a' })).toHaveLength(1);
    expect(read(schema, { count: 1, name: 'ab' })).toHaveLength(1);
    expect(read(schema, { count: 1, name: 'a', tag: '#a' })).toEqual([
      'too short',
    ]);
    expect(read(schema, { count: 10, name: 'ab', tag: '#a' })).toEqual([
      'too many',
    ]);
    expect(read(schema, 'text')).toHaveLength(1);
  });

  test('reads recursive and discriminated schemas', () => {
    const node: z.ZodType = z.lazy(() =>
      z.object({ children: z.array(node), tag: tagged })
    );
    const schema = z.object({
      root: node,
      shape: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('tag'), tag: tagged }),
        z.object({ kind: z.literal('size'), size: z.number() }),
      ]),
    });
    const result = roundTrip(schema, {
      root: { children: [{ children: [], tag: 'b' }], tag: 'a' },
      shape: { kind: 'tag', tag: 'a' },
    });
    expect(result.read).toEqual(result.saved);
  });
});

describe('mergeStoredEntity', () => {
  const schema = z.object({ other: tagged, tag: tagged });

  test('transforms only the supplied fields', () => {
    expect(
      mergeStoredEntity(schema, { other: '#a', tag: '#b' }, { tag: 'c' })
    ).toEqual({ data: { other: '#a', tag: '#c' }, success: true });
  });

  test('reports a supplied field that does not fit', () => {
    expect(
      mergeStoredEntity(schema, { other: '#a', tag: '#b' }, { tag: 1 }).success
    ).toBe(false);
  });
});
