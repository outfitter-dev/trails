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

describe('a composes list whose contents are not certain', () => {
  const source = (prelude: string, config: string, target = 'child') => `
const child = trail('a.child', {});
const other = trail('a.other', {});
${prelude}
trail('a.parent', { ${config}, implementation: async (input, ctx) => ctx.compose(${target}, input) });`;

  test.each([
    [
      'a later spread replaces it',
      'const overrides = { composes: [child] };',
      'composes: [], ...overrides',
    ],
    [
      'a later spread cannot be read',
      '',
      "composes: ['a.unused'], ...overrides()",
    ],
    [
      'a method fills it',
      'const children = []; children.push(child);',
      'composes: children',
    ],
    [
      'an assignment fills it',
      'const children = []; children[0] = child;',
      'composes: children',
    ],
    [
      'another variable names it',
      'const children = []; const alias = children; alias.push(child);',
      'composes: children',
    ],
    [
      'a function receives it',
      'const children = []; addChildren(children);',
      'composes: children',
    ],
  ])('reports nothing when %s', (_label, prelude, config) => {
    expect(messages(composesDeclarations, source(prelude, config))).toEqual([]);
  });

  test.each([
    ['', 'composes: [other], ...{ meta: {} }'],
    [
      'const shared = { meta: {} };',
      'composes: [other], ...(flag ? shared : undefined)',
    ],
    ['', 'composes: [other], ...(flag && { meta: {} })'],
    ['', '...overrides(), composes: [other]'],
    ['const children = [other]; children.map(String);', 'composes: children'],
  ])('still reports a missing entry for %s %s', (prelude, config) => {
    expect(messages(composesDeclarations, source(prelude, config))).toEqual([
      expect.stringContaining('child is not declared in composes'),
    ]);
  });

  test('does not read a factory parameter as the module value it shadows', () => {
    const factory = `
const target = trail('a.target', {});
const child = trail('a.child', {});
const build = (target) => trail('a.parent', { composes: [target], implementation: async (input, ctx) => ctx.compose(child, input) });`;
    expect(messages(composesDeclarations, factory)).toEqual([]);
  });
});

describe('a compose call on a name that shadows the context', () => {
  const run = (config: string, body: string) =>
    messages(
      composesDeclarations,
      `const child = trail('a.child', {});
trail('a.parent', { ${config}implementation: async (input, ctx) => { ${body} } });`
    );

  test.each([
    'return input.items.map((ctx) => ctx.compose(input.value));',
    'return input.items.map((ctx) => ctx.compose(child));',
    'const { compose } = ctx; return input.items.map((compose) => compose(input.value));',
    'for (const ctx of input.items) { ctx.compose(input.value); }',
  ])('is not a composition: %s', (body) => {
    expect(run('', body)).toEqual([]);
  });

  test.each([
    'return input.items.map((item) => ctx.compose(child, item));',
    'const { compose } = ctx; return input.items.map((item) => compose(child, item));',
    'const compose = 1; return ctx.compose(child, input);',
  ])('is a composition on the closed-over context: %s', (body) => {
    expect(run('', body)).toEqual([
      expect.stringContaining('child is not declared in composes'),
    ]);
  });

  test('does not claim a declared entry is unused', () => {
    expect(
      run(
        "composes: ['a.child'], ",
        'const step = (ctx) => ctx.compose(child, input); return step(ctx);'
      )
    ).toEqual([]);
  });
});
