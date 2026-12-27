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

  test('brings dates back inside records, tuples and unions', () => {
    const at = '2026-01-02T00:00:00.000Z';
    const parsedDate = z.string().transform((value) => new Date(value));
    const schema = z.object({
      either: z.union([z.object({ at: parsedDate }), z.string()]),
      plainRecord: z.record(z.string(), z.date()),
      plainUnion: z.union([z.date(), z.null()]),
      record: z.record(z.string(), parsedDate),
      returned: z.string().transform((value) => ({ at: value })),
      text: z.union([z.string(), z.date()]),
      tuple: z.tuple([z.number(), parsedDate], parsedDate),
    });
    const result = roundTrip(schema, {
      either: { at },
      plainRecord: { start: new Date(at) },
      plainUnion: new Date(at),
      record: { start: at },
      returned: at,
      text: at,
      tuple: [1, at, at],
    });
    expect(result.read).toEqual(result.saved);
    expect(result.saved['record']).toEqual({ start: new Date(at) });
    expect(result.saved['text']).toBe(at);
  });

  test('reads a value that fits several branches of a union', () => {
    const schema = z.object({
      exclusive: z.xor([z.string().transform(Number), z.number()]),
      tagged: z.discriminatedUnion('kind', [
        z.object({
          kind: z.enum(['raw', 'clean']).transform(() => 'clean'),
          size: z.number(),
        }),
        z.object({ kind: z.literal('other'), label: z.string() }),
      ]),
    });
    for (const input of [
      { exclusive: '5', tagged: { kind: 'raw', size: 1 } },
      { exclusive: 5, tagged: { kind: 'other', label: 'a' } },
    ]) {
      const result = roundTrip(schema, input);
      expect(result.read).toEqual(result.saved);
    }
    expect(
      read(schema, { exclusive: 5, tagged: { kind: 'clean' } })
    ).toHaveLength(1);
  });

  test('keeps transformed keys and fields the schema does not name', () => {
    const schema = z.object({
      keyed: z.record(tagged, z.number()),
      open: z.object({ id: z.string() }).catchall(tagged),
    });
    const result = roundTrip(schema, {
      keyed: { trail: 1 },
      open: { extra: 'a', id: 'x' },
    });
    expect(result.read).toEqual(result.saved);
    expect(result.saved).toEqual({
      keyed: { '#trail': 1 },
      open: { extra: '#a', id: 'x' },
    });
  });

  test('keeps a value that a check changes in place', () => {
    const schema = z.object({
      note: z.object({ tags: z.array(z.string()) }).check(({ value }) => {
        value.tags.push('checked');
      }),
    });
    const result = roundTrip(schema, { note: { tags: [] } });
    expect(result.read).toEqual({ note: { tags: ['checked'] } });
  });

  test('checks what a transform returned', () => {
    const schema = z.object({
      piped: tagged.pipe(z.string()).refine((tag) => tag.length < 4, 'long'),
      trimmed: z
        .string()
        .transform((value) => value.trim())
        .refine((value) => value.length > 0, 'empty'),
    });
    expect(read(schema, { piped: '#a', trimmed: 'a' })).toEqual({
      piped: '#a',
      trimmed: 'a',
    });
    expect(read(schema, { piped: '#abcd', trimmed: '' })).toEqual([
      'long',
      'empty',
    ]);
  });

  test('does not hold a rewritten value to what came before the rewrite', () => {
    const mark = (value: string) => `<${value}>`;
    const schema = z.object({
      email: z.email().overwrite(mark),
      piped: z.string().pipe(z.string().max(1)).overwrite(mark),
    });
    const result = roundTrip(schema, { email: 'a@example.com', piped: 'a' });
    expect(result.read).toEqual(result.saved);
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

  test('reads an object that reaches itself through a getter', () => {
    const node = z.object({
      get children() {
        return z.array(node);
      },
      get parent() {
        return node.optional();
      },
      tag: tagged,
    });
    const schema = z.object({ root: node });
    const result = roundTrip(schema, {
      root: {
        children: [{ children: [], tag: 'b' }],
        parent: { children: [], tag: 'c' },
        tag: 'a',
      },
    });
    expect(result.read).toEqual(result.saved);
    expect(
      read(schema, { root: { children: [{ children: [] }], tag: '#a' } })
    ).toHaveLength(1);
  });

  test('fills in the items a tuple lacks at its end', () => {
    const schema = z.object({
      list: z.tuple([
        z.string(),
        tagged.prefault('new'),
        z.string().optional(),
      ]),
    });
    expect(read(schema, { list: ['a'] })).toEqual({ list: ['a', '#new'] });
    expect(read(schema, { list: ['a', '#b'] })).toEqual({ list: ['a', '#b'] });
    expect(read(schema, { list: [] })).toHaveLength(1);
  });

  test('fills in a field from the input side of a pipe', () => {
    const tag = z.object({ tag: z.string() });
    const schema = z.object({
      codec: z.codec(z.object({ old: z.string().default('b') }), tag.strict(), {
        decode: ({ old }) => ({ tag: old }),
        encode: (value) => ({ old: value.tag }),
      }),
      plain: z.object({ tag: tagged.prefault('new') }).pipe(tag),
    });
    expect(read(schema, { codec: { tag: 'b' }, plain: {} })).toEqual({
      codec: { tag: 'b' },
      plain: { tag: '#new' },
    });
    expect(read(schema, { codec: { tag: 'b' }, plain: { tag: '#a' } })).toEqual(
      { codec: { tag: 'b' }, plain: { tag: '#a' } }
    );
  });

  test('fills in a field in front of a transform', () => {
    const tag = z.string().default('new');
    const schema = z.object({
      derived: z
        .object({ tag })
        .transform((value) => ({ ...value, label: `<${value.tag}>` })),
      kept: z
        .object({ inner: z.object({ tag }), list: z.array(z.object({ tag })) })
        .transform((value) => value),
      renamed: z.object({ tag }).transform((value) => ({ name: value.tag })),
    });
    expect(
      read(schema, {
        derived: { tag: 'a' },
        kept: { inner: {}, list: [{}, { tag: 'a' }] },
        renamed: { name: 'a' },
      })
    ).toEqual({
      derived: { tag: 'a' },
      kept: { inner: { tag: 'new' }, list: [{ tag: 'new' }, { tag: 'a' }] },
      renamed: { name: 'a' },
    });
  });

  test('brings back dates that a transform received', () => {
    const at = '2026-01-02T03:04:05.000Z';
    const schema = z.object({
      // The length of a length is not a number, so this cannot be parsed twice.
      beside: z
        .object({ at: z.date(), size: z.string().transform((v) => v.length) })
        .transform((value) => value),
      choice: z.discriminatedUnion('kind', [
        z.object({
          at: z.date(),
          kind: z.literal('a'),
          size: z.string().transform((value) => value.length),
        }),
        z.object({ kind: z.literal('b') }),
      ]),
      same: z.date().transform((value) => value),
      text: z.date().transform((value) => value.toISOString()),
    });
    const { read: result, saved } = roundTrip(schema, {
      beside: { at: new Date(at), size: 'abc' },
      choice: { at: new Date(at), kind: 'a', size: 'abc' },
      same: new Date(at),
      text: new Date(at),
    });
    expect(result).toEqual(saved);
    expect(saved).toMatchObject({ same: new Date(at), text: at });
  });

  test('prefers a union branch that fits over one with a transform', () => {
    const first = z
      .object({ kind: z.literal('a') })
      .transform((value) => value);
    const at = new Date('2026-01-02T03:04:05.000Z');
    const plain = roundTrip(
      z.object({
        item: z.union([
          first,
          z.object({ at: z.date(), kind: z.literal('b') }),
        ]),
      }),
      { item: { at, kind: 'b' } }
    );
    expect(plain.read).toEqual(plain.saved);
    const transformed = roundTrip(
      z.object({
        item: z.union([
          first,
          z.object({
            at: z.date(),
            kind: z.literal('b'),
            length: z.string().transform((value) => value.length),
          }),
        ]),
      }),
      { item: { at, kind: 'b', length: 'abc' } }
    );
    expect(transformed.read).toEqual(transformed.saved);
  });

  test('keeps text that a pipe made from a date', () => {
    const schema = z.object({
      at: z.coerce.date().pipe(z.coerce.string()).pipe(z.string()),
    });
    const result = roundTrip(schema, { at: '2026-01-02T03:04:05.000Z' });
    expect(result.read).toEqual(result.saved);
  });

  test('does not add a field that an overwrite removed', () => {
    const schema = z.object({
      nested: z
        .object({ note: z.string().default('x').optional() })
        .overwrite(() => ({})),
    });
    const result = roundTrip(schema, { nested: {} });
    expect(result.read).toEqual({ nested: {} });
  });

  test('accepts a value that a custom check rewrote', () => {
    const schema = z.object({
      name: z
        .string()
        .min(3)
        .check((payload) => {
          payload.value = payload.value.trim();
        }),
    });
    const result = roundTrip(schema, { name: ' a ' });
    expect(result.saved).toEqual({ name: 'a' });
    expect(result.read).toEqual(result.saved);
  });

  test('fills in a field that the only fitting union branch lacks', () => {
    const tag = tagged.prefault('new');
    const kinds = z.object({
      shape: z.union([
        z.object({ kind: z.literal('a'), tag }),
        z.object({ kind: z.literal('b') }),
      ]),
    });
    expect(read(kinds, { shape: { kind: 'a' } })).toEqual({
      shape: { kind: 'a', tag: '#new' },
    });
    expect(read(kinds, { shape: { kind: 'a', tag: '#a' } })).toEqual({
      shape: { kind: 'a', tag: '#a' },
    });

    const overlapping = z.object({
      shape: z.union([z.object({ tag }), z.object({ size: z.number() })]),
    });
    expect(read(overlapping, { shape: { size: 1 } })).toEqual({
      shape: { size: 1 },
    });
  });

  test('fills in the keys a record with fixed keys lacks', () => {
    const keys = z.enum(['en', 'fr']);
    const value = tagged.prefault('new');
    const schema = z.object({
      all: z.record(keys, value),
      loose: z.looseRecord(keys, value),
      some: z.partialRecord(keys, value),
    });
    expect(
      read(schema, {
        all: { en: '#a' },
        loose: { en: '#a', other: 'b' },
        some: { en: '#a' },
      })
    ).toEqual({
      all: { en: '#a', fr: '#new' },
      loose: { en: '#a', fr: '#new', other: 'b' },
      some: { en: '#a' },
    });
  });
});

describe('mergeStoredEntity', () => {
  const schema = z.object({ other: tagged, tag: tagged });

  test('transforms only the supplied fields', () => {
    expect(
      mergeStoredEntity(schema, { other: '#a', tag: '#b' }, { tag: 'c' })
    ).toEqual({ data: { other: '#a', tag: '#c' }, success: true });
  });

  test('transforms a supplied field that the schema does not name', () => {
    expect(
      mergeStoredEntity(
        z.object({ id: z.string() }).catchall(tagged),
        { id: 'a', old: '#b' },
        { extra: 'c' }
      )
    ).toEqual({ data: { extra: '#c', id: 'a', old: '#b' }, success: true });
  });

  test('does not run a transform on its own result', () => {
    const nextDay = z.date().transform((date) => {
      date.setUTCDate(date.getUTCDate() + 1);
      return date;
    });
    const dayOrTime = z
      .string()
      .transform((text) =>
        text.includes('T') ? new Date(text) : `${text}T00:00:00.000Z`
      );
    expect(
      mergeStoredEntity(
        z.object({ at: nextDay, day: dayOrTime }),
        {},
        { at: new Date('2026-01-02T00:00:00.000Z'), day: '2026-02-01' }
      )
    ).toEqual({
      data: {
        at: new Date('2026-01-03T00:00:00.000Z'),
        day: '2026-02-01T00:00:00.000Z',
      },
      success: true,
    });
  });

  test('fills in, leaves out and checks fields like a parse', () => {
    const checked = z
      .object({ max: z.number(), min: z.number().default(1) })
      .refine(({ max, min }) => min <= max, 'min is above max');
    expect(mergeStoredEntity(checked, {}, { extra: 1, max: 2 })).toEqual({
      data: { max: 2, min: 1 },
      success: true,
    });
    expect(mergeStoredEntity(checked, { max: 2, min: 1 }, { max: 0 })).toEqual({
      issues: [expect.objectContaining({ message: 'min is above max' })],
      success: false,
    });
    expect(mergeStoredEntity(checked, {}, {})).toEqual({
      issues: [expect.objectContaining({ path: ['max'] })],
      success: false,
    });
  });

  test('reports a supplied field that does not fit', () => {
    expect(
      mergeStoredEntity(schema, { other: '#a', tag: '#b' }, { tag: 1 }).success
    ).toBe(false);
  });
});
