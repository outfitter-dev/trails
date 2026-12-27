import { describe, expect, test } from 'bun:test';

import {
  findTrailDefinitions,
  findTrailDefinitionsWithForks,
  parse,
} from '../index.js';
import type { AstNode } from '../index.js';

const parseSource = (source: string): AstNode => {
  const ast = parse('example.ts', source);
  if (!ast) {
    throw new Error('Expected the example to parse');
  }
  return ast;
};

const source = `
trail('invite.create', {
  implementation: () => Result.ok({}),
  version: 5,
  versions: {
    1: { implementation: () => Result.ok({}), status: { state: 'archived' } },
    2: { implementation: () => Result.ok({}), status: { state: 'deprecated' } },
    3: { transpose: { input: (value) => value, output: (value) => value } },
    '4': { implementation: run },
  },
});
signal('invite.created', { payload: z.object({}) });
`;

describe('fork versions of a trail', () => {
  test('are listed after the trail, without revisions and archived versions', () => {
    const definitions = findTrailDefinitionsWithForks(parseSource(source));
    expect(definitions.map(({ id }) => id)).toEqual([
      'invite.create',
      'invite.create@2',
      'invite.create@4',
      'invite.created',
    ]);
  });

  test('name the trail they belong to and start at their own entry', () => {
    const [trail, fork] = findTrailDefinitionsWithForks(parseSource(source));
    expect(trail?.forkOf).toBeUndefined();
    expect(fork?.forkOf).toBe(trail);
    expect(source.slice(fork?.start)).toStartWith(
      "{ implementation: () => Result.ok({}), status: { state: 'deprecated' } }"
    );
  });

  test('are left out of findTrailDefinitions', () => {
    expect(
      findTrailDefinitions(parseSource(source)).map(({ id }) => id)
    ).toEqual(['invite.create', 'invite.created']);
  });

  test('may be written with forkVersion(), but not with another function', () => {
    const definitions = findTrailDefinitionsWithForks(
      parseSource(`
trail('invite.create', {
  versions: {
    1: forkVersion({ implementation: run }),
    2: core.forkVersion({ implementation: run }),
    3: buildVersion({ implementation: run }),
  },
});
`)
    );
    expect(definitions.map(({ id }) => id)).toEqual([
      'invite.create',
      'invite.create@1',
      'invite.create@2',
    ]);
  });
});
