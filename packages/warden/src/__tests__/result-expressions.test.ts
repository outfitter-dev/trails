import { describe, expect, test } from 'bun:test';

import { implementationReturnsResult } from '../rules/implementation-returns-result.js';

const check = (returned: string, before = '') =>
  implementationReturnsResult.check(
    `import { Result } from '@ontrails/core';
import * as core from '@ontrails/core';
import * as other from 'other-package';
trail('note.show', {
  implementation: async (input, ctx) => {
    ${before}
    return ${returned};
  },
});`,
    'note.ts'
  );

describe('returned Result expressions', () => {
  test.each([
    'Result.ok(1)',
    'Result.err(new NotFoundError("no"))',
    'Result.combine([Result.ok(1)])',
    'Result.fromFetch(url)',
    'await Result.fromFetch(url)',
    'Result.fromJson(input.text)',
    'Result.toJson(input)',
    'Result.ok(1) as Result<number, Error>',
    'Result.ok(1) satisfies Result<number, Error>',
    'Result.ok(1)!',
    '(await ctx.compose("note.read", input)) as Result<Note, Error>',
    'core.Result.ok(1)',
    'core.Result.fromJson(input.text)',
  ])('%s is accepted', (returned) => {
    expect(check(returned)).toEqual([]);
  });

  test.each([
    ['{ raw: 1 } as Result<unknown, Error>', ''],
    ['{ raw: 1 } satisfies Raw', ''],
    ['input!', ''],
    ['Result.unwrap(input)', ''],
    ['other.Result.ok(1)', ''],
    ['core.Result.unwrap(input)', ''],
    ['core.Other.ok(1)', ''],
    ['core.Result.ok(1)', 'const core = input.library;'],
  ])('%s is reported', (returned, before) => {
    expect(check(returned, before)).toHaveLength(1);
  });
});
