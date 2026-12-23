import { describe, expect, test } from 'bun:test';

import { z } from 'zod';

import { declaresInputField } from '../input-field.js';

const owner = z.object({ dryRun: z.string() });
const other = z.object({ query: z.string() });

interface Tree {
  readonly child?: Tree | undefined;
}
const tree: z.ZodType<Tree> = z.lazy(() => z.union([tree, z.object({})]));

describe('declaresInputField', () => {
  test.each([
    ['object', owner],
    ['optional object', owner.optional()],
    ['refined object', owner.refine(() => true)],
    ['union branch', z.union([other, owner])],
    [
      'discriminated union branch',
      z.discriminatedUnion('kind', [
        other.extend({ kind: z.literal('a') }),
        owner.extend({ kind: z.literal('b') }),
      ]),
    ],
    ['nested union', z.union([other, z.union([other, owner])])],
    ['intersection', z.intersection(other, owner)],
    ['transformed object', owner.transform((value) => value.dryRun)],
    ['preprocessed object', z.preprocess((value) => value, owner)],
    ['lazy object', z.lazy(() => owner)],
  ])('finds the field on a %s', (_name, schema) => {
    expect(declaresInputField(schema, 'dryRun')).toBe(true);
  });

  test.each([
    ['object without it', other],
    ['union without it', z.union([other, z.object({})])],
    ['field below the top level', z.object({ nested: owner })],
    ['array of objects', z.array(owner)],
    ['recursive schema', tree],
  ])('does not find it on a %s', (_name, schema) => {
    expect(declaresInputField(schema, 'dryRun')).toBe(false);
  });
});
