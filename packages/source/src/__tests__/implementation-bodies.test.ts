import { describe, expect, test } from 'bun:test';

import {
  findImplementationBodies,
  findTrailDefinitions,
  parse,
} from '@ontrails/source';
import type { AstNode } from '@ontrails/source';

const parseSource = (source: string): AstNode => {
  const ast = parse('src/trails/play.ts', source);
  if (!ast) {
    throw new Error('Expected fixture source to parse.');
  }
  return ast;
};

const bodySources = (source: string): readonly string[] =>
  findImplementationBodies(parseSource(source)).map((body) =>
    source.slice(body.start, body.end)
  );

describe('findImplementationBodies', () => {
  test.each([
    [
      'a const arrow',
      "const run = async () => 1;\ntrail('play', { implementation: run });",
      'async () => 1',
    ],
    [
      'a function declared after the trail',
      "trail('play', { implementation: run });\nfunction run() {}",
      'function run() {}',
    ],
    [
      'an exported function',
      "export function run() {}\ntrail('play', { implementation: run });",
      'function run() {}',
    ],
    [
      'shorthand implementation',
      "const implementation = () => 1;\ntrail('play', { implementation });",
      '() => 1',
    ],
    [
      'a wrapped inline function',
      "trail('play', { implementation: (() => 1) satisfies Run });",
      '() => 1',
    ],
    [
      'the nearest binding of a shadowed name',
      "const run = () => 1;\nconst make = () => { const run = () => 2; return trail('play', { implementation: run }); };",
      '() => 2',
    ],
  ])('resolves %s', (_label, source, expected) => {
    expect(bodySources(source)).toEqual([expected]);
  });

  test.each([
    [
      'an imported function',
      "import { run } from './run.js';\ntrail('play', { implementation: run });",
    ],
    [
      'a parameter that shadows a module function',
      "const run = () => 1;\nconst make = (run) => trail('play', { implementation: run });",
    ],
    [
      'a reassignable binding',
      "let run = () => 1;\ntrail('play', { implementation: run });",
    ],
  ])('leaves %s as an identifier', (_label, source) => {
    expect(bodySources(source)).toEqual(['run']);
  });

  test('yields a function shared by several trails once', () => {
    expect(
      bodySources(
        "const run = () => 1;\ntrail('a', { implementation: run });\ntrail('b', { implementation: run });"
      )
    ).toEqual(['() => 1']);
  });

  test('resolves a config only when given its program', () => {
    const ast = parseSource(
      "const run = () => 1;\ntrail('play', { implementation: run });"
    );
    const [definition] = findTrailDefinitions(ast);
    if (!definition) {
      throw new Error('Expected one trail definition.');
    }

    expect(findImplementationBodies(definition.config)[0]?.type).toBe(
      'Identifier'
    );
    expect(findImplementationBodies(definition.config, ast)[0]?.type).toBe(
      'ArrowFunctionExpression'
    );
  });
});
