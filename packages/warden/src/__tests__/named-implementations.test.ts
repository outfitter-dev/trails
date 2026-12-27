import { describe, expect, test } from 'bun:test';

import { composesDeclarations } from '../rules/composes-declarations.js';
import { firesDeclarations } from '../rules/fires-declarations.js';
import { implementationReturnsResult } from '../rules/implementation-returns-result.js';
import { noRedundantResultErrorWrap } from '../rules/no-redundant-result-error-wrap.js';
import { noThrowInImplementation } from '../rules/no-throw-in-implementation.js';
import { resourceDeclarations } from '../rules/resource-declarations.js';
import type { WardenRule } from '../rules/types.js';

const messages = (rule: WardenRule, source: string): readonly string[] =>
  rule
    .check(source, 'src/trails/play.ts')
    .map((diagnostic) => diagnostic.message);

const composingTrail = (composes: string): string =>
  `const run = async (input, ctx) => ctx.compose('a.child', input);
trail('play', { composes: ${composes}, implementation: run });`;

describe('implementations passed by name', () => {
  test('are checked for thrown errors once when trails share them', () => {
    expect(
      messages(
        noThrowInImplementation,
        `const run = async () => { throw new Error('x'); };
trail('a', { implementation: run });
trail('b', { implementation: run });`
      )
    ).toHaveLength(1);
  });

  test.each([
    'const run = async (input): Promise<Result<number, Error>> => load(input);',
    'async function run(input): Promise<Result<number, Error>> { return load(input); }',
  ])('are trusted when they declare a Result return type: %s', (run) => {
    expect(
      messages(
        implementationReturnsResult,
        `import { load } from 'other';
${run}
trail('play', { implementation: run });`
      )
    ).toEqual([]);
  });

  test('are checked for raw return values', () => {
    expect(
      messages(
        implementationReturnsResult,
        `async function run() { return { raw: 1 }; }
trail('play', { implementation: run });`
      )
    ).toHaveLength(1);
  });

  test('have their compose calls compared with composes', () => {
    expect(
      messages(composesDeclarations, composingTrail("['a.child']"))
    ).toEqual([]);
    expect(messages(composesDeclarations, composingTrail('[]'))).toEqual([
      expect.stringContaining("'a.child' is not declared"),
    ]);
  });

  test('have their resource and fire calls compared with declarations', () => {
    expect(
      messages(
        resourceDeclarations,
        `const run = async (input, ctx) => Result.ok(db.from(ctx));
trail('play', { implementation: run });`
      )
    ).toEqual([expect.stringContaining("'db' is not declared")]);
    expect(
      messages(
        firesDeclarations,
        `const played = signal('played', {});
const run = async (input, ctx) => ctx.fire(played, input);
trail('play', { implementation: run });`
      )
    ).toEqual([expect.stringContaining("'played' is not declared")]);
  });

  test('report a redundant wrap once when trails share them', () => {
    expect(
      messages(
        noRedundantResultErrorWrap,
        `import { Result } from '@ontrails/core';
const run = async (input, ctx) => {
  const child: Result<string, Error> = await ctx.compose('a', input);
  if (child.isErr()) {
    return Result.err(child.error);
  }
  return Result.ok(child.value);
};
trail('a', { implementation: run });
trail('b', { implementation: run });`
      )
    ).toHaveLength(1);
  });

  test.each([
    ['composes', composesDeclarations, "composes: ['a.child']"],
    ['fires', firesDeclarations, "fires: ['played']"],
    ['resources', resourceDeclarations, "resources: ['db.main']"],
  ])(
    'imported from another file do not make %s look unused',
    (_label, rule, declaration) => {
      expect(
        messages(
          rule,
          `import { run } from './run.js';
trail('play', { ${declaration}, implementation: run });`
        )
      ).toEqual([]);
    }
  );
});
