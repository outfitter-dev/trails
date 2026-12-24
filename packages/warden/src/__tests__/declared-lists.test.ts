import { describe, expect, test } from 'bun:test';

import { composesDeclarations } from '../rules/composes-declarations.js';
import { deadInternalTrail } from '../rules/dead-internal-trail.js';
import { firesDeclarations } from '../rules/fires-declarations.js';
import { resourceDeclarations } from '../rules/resource-declarations.js';
import type { WardenRule } from '../rules/types.js';

const messages = (rule: WardenRule, source: string): readonly string[] =>
  rule.check(source, 'entity.ts').map((diagnostic) => diagnostic.message);

const cases = [
  {
    call: "ctx.compose('a.child', input)",
    element: "'a.child'",
    prelude: '',
    property: 'composes',
    rule: composesDeclarations,
    unused: "'a.other'",
  },
  {
    call: 'db.from(ctx)',
    element: 'db',
    prelude:
      "const db = resource('db.main', {});\nconst cache = resource('cache.main', {});",
    property: 'resources',
    rule: resourceDeclarations,
    unused: 'cache',
  },
  {
    call: 'ctx.fire(placed, input)',
    element: 'placed',
    prelude:
      "const placed = signal('order.placed', {});\nconst sent = signal('order.sent', {});",
    property: 'fires',
    rule: firesDeclarations,
    unused: 'sent',
  },
];

describe.each(cases)(
  'a $property list',
  ({ call, element, prelude, property, rule, unused }) => {
    const source = (list: string, before = ''): string => `${prelude}
${before}
trail('entity.show', {
  ${list}
  implementation: async (input, ctx) => {
    ${call};
    return Result.ok({});
  },
});`;

    test.each([
      ['const assertion', `${property}: [${element}] as const,`, ''],
      ['satisfies', `${property}: [${element}] satisfies readonly X[],`, ''],
      ['cast element', `${property}: [${element} as X],`, ''],
      ['shared list', `${property}: shared,`, `const shared = [${element}];`],
      [
        'shared const list',
        `${property}: shared,`,
        `export const shared = [${element}] as const;`,
      ],
      ['shorthand', `${property},`, `const ${property} = [${element}];`],
      [
        'spread',
        `${property}: [...shared],`,
        `const shared = [${element}, ${unused}];`,
      ],
      ['imported', `${property}: shared,`, "import { shared } from './s.js';"],
      [
        'imported spread',
        `${property}: [...shared],`,
        "import { shared } from './s.js';",
      ],
      ['spread config', '...base,', "import { base } from './s.js';"],
    ])('accepts a declared %s', (_name, list, before) => {
      expect(messages(rule, source(list, before))).toEqual([]);
    });

    test.each([
      ['no list', '', ''],
      ['an empty const assertion', `${property}: [] as const,`, ''],
      ['a shared list', `${property}: shared,`, `const shared = [${unused}];`],
      ['an empty spread', `${property}: [...shared],`, 'const shared = [];'],
    ])('reports use that %s leaves out', (_name, list, before) => {
      const found = messages(rule, source(list, before));
      expect(found).toHaveLength(1);
      expect(found[0]).toContain(`is not declared in ${property}`);
    });

    test('still reports an unused entry the trail lists itself', () => {
      const found = messages(
        rule,
        source(`${property}: [${element}, ${unused}] as const,`)
      );
      expect(found).toHaveLength(1);
      expect(found[0]).toContain(`declared in ${property}`);
    });
  }
);

test('a trail composed through a shared list is not dead', () => {
  const source = `const shared = ['a.child'] as const;
export const child = trail('a.child', { visibility: 'internal', implementation: async () => Result.ok({}) });
export const parent = trail('a.parent', { composes: shared, implementation: async (input, ctx) => ctx.compose('a.child', input) });`;
  expect(messages(deadInternalTrail, source)).toEqual([]);
});

test('a parameter that hides a shared list is not read as that list', () => {
  const source = `const shared = [];
const build = (shared) => trail('a.parent', { composes: shared, implementation: async (input, ctx) => ctx.compose('a.child', input) });`;
  expect(messages(composesDeclarations, source)).toEqual([]);
});
