import { describe, expect, test } from 'bun:test';

import { noRetiredCrossVocabulary } from '../rules/no-retired-cross-vocabulary.js';
import { requireGovernedVocabularyTransition } from '../rules/retired-vocabulary.js';

const RULE_NAME = 'no-retired-cross-vocabulary';

const check = (
  sourceCode: string,
  filePath = '/repo/apps/radio/src/trails/play.ts'
) => noRetiredCrossVocabulary.check(sourceCode, filePath);

describe('no-retired-cross-vocabulary', () => {
  test('carries safe term-rewrite metadata for exact beta.19 replacements', () => {
    const source = [
      'export const play = trail("play", {',
      '  crosses: [loadTrack],',
      '  input: ((crossInput) => crossInput)(schema),',
      '  implementation: (input, ctx) => ctx.cross(loadTrack, input),',
      '});',
    ].join('\n');

    const diagnostics = check(source);

    expect(diagnostics).toHaveLength(4);
    expect(diagnostics.map((diagnostic) => diagnostic.line)).toEqual([
      2, 3, 3, 4,
    ]);
    expect(diagnostics.map((diagnostic) => diagnostic.rule)).toEqual([
      RULE_NAME,
      RULE_NAME,
      RULE_NAME,
      RULE_NAME,
    ]);
    expect(diagnostics.map((diagnostic) => diagnostic.fix?.safety)).toEqual([
      'safe',
      'safe',
      'safe',
      'safe',
    ]);
    expect(diagnostics.map((diagnostic) => diagnostic.fix?.edits?.[0])).toEqual(
      [
        {
          end: source.indexOf('crosses') + 'crosses'.length,
          replacement: 'composes',
          start: source.indexOf('crosses'),
        },
        {
          end: source.indexOf('crossInput') + 'crossInput'.length,
          replacement: 'composeInput',
          start: source.indexOf('crossInput'),
        },
        {
          end: source.lastIndexOf('crossInput') + 'crossInput'.length,
          replacement: 'composeInput',
          start: source.lastIndexOf('crossInput'),
        },
        {
          end: source.indexOf('ctx.cross') + 'ctx.cross'.length,
          replacement: 'ctx.compose',
          start: source.indexOf('ctx.cross'),
        },
      ]
    );
  });

  test('safe rewrites come from the governed vocabulary registry', () => {
    const transition = requireGovernedVocabularyTransition('cross-compose');
    const source = [
      'import { trail, type TrailContext } from "@ontrails/core";',
      'const crossInput = { id: "track" };',
      'const load = (ctx: TrailContext) => ctx.cross(loadTrack, crossInput);',
      'trail("play", { crosses: [loadTrack] });',
    ].join('\n');

    const diagnostics = check(source);

    const replacementsBySourceForm = Object.fromEntries(
      diagnostics.map((diagnostic) => {
        const edit = diagnostic.fix?.edits?.[0];
        if (edit === undefined) {
          throw new Error('Expected safe rewrite edit.');
        }
        return [source.slice(edit.start, edit.end), edit.replacement];
      })
    );

    expect(replacementsBySourceForm).toEqual(transition.safeRewriteForms);
  });

  test.each([
    ['a data key', 'const row = { crosses: 3 };'],
    [
      'a typed member read',
      'const n = (JSON.parse(json) as { crosses: number }).crosses;',
    ],
    ['a query string', 'fetch("https://x.test/api?crosses=1");'],
    ['a template', 'const url = `https://x.test/path?crosses=1`;'],
    ['prose in a string', 'const label = "A line crosses here";'],
    ['prose in a comment', '// The path crosses the river.'],
    ['a local binding', 'const composes = 1; const crosses = 2;'],
    [
      'a nested key under trail meta',
      'trail("play", { meta: { crosses: 2 }, implementation });',
    ],
    [
      'a member of a data row that shares a name with a trail',
      'const play = trail("play", {}); plays.map((play) => play.crosses);',
    ],
    [
      'a local object that shares a name with an imported spread',
      'import { shared } from "./shared.js"; const log = () => { const shared = { crosses: 1 }; }; trail("play", { ...shared });',
    ],
    ['a retired call quoted in a string', 'const s = "ctx.cross(crossInput)";'],
    ['a URL in a comment', '// See https://x.test/docs?q=crossInput'],
  ])('leaves %s alone', (_label, source) => {
    expect(check(source)).toEqual([]);
  });

  test.each([
    ['a quoted trail config key', 'trail("play", { "crosses": [a] });', 1],
    ['a shorthand trail config key', 'trail("play", { crosses });', 1],
    [
      'a config that already declares composes',
      'trail("play", { composes: [a], crosses: [b] });',
      1,
    ],
    ['an uncalled ctx.cross', 'const run = ctx.cross;', 1],
    ['a crossInput member', 'const x = scenario.crossInput;', 1],
    [
      'crossInput beside an existing composeInput',
      'const composeInput = 1; const crossInput = 2;',
      1,
    ],
    ['an exported crossInput', 'export const crossInput = 2;', 1],
    [
      'crossInput used as a shorthand property',
      'const crossInput = 2; run({ crossInput });',
      2,
    ],
    ['a crossInput the file does not declare', 'const b = crossInput;', 1],
    [
      'a ctx.cross call in a file without Trails',
      'const add = (ctx: Calculator) => ctx.cross(1);',
      1,
    ],
    [
      'a ctx.cross call beside a cross member the file declares',
      'import { trail } from "@ontrails/core"; const add = (ctx: { cross(a: number): number }) => ctx.cross(1);',
      1,
    ],
    [
      'a ctx.cross call on another ctx in a file that uses Trails',
      'import { trail } from "@ontrails/core"; const draw = (ctx: Canvas) => ctx.cross(1);',
      1,
    ],
    [
      'a ctx.cross call on a TrailContext from another module',
      'import type { TrailContext } from "./canvas.js"; const draw = (ctx: TrailContext) => ctx.cross(1);',
      1,
    ],
    [
      'a ctx.cross call on another ctx inside an implementation',
      'trail("play", { implementation: (input, ctx) => input.map((ctx: Canvas) => ctx.cross(1)) });',
      1,
    ],
    [
      'a ctx.cross call on a ctx the implementation redeclares',
      'trail("play", { implementation: (input) => { const ctx = canvas(); return ctx.cross(1); } });',
      1,
    ],
    [
      'a key spread into a trail config from a const',
      'const shared = { crosses: [a] }; trail("play", { ...shared });',
      1,
    ],
    [
      'a key spread through two consts',
      'const base = { crosses: [a] }; const shared = { ...base }; trail("play", { ...shared });',
      1,
    ],
    [
      'a key spread behind a condition',
      'const shared = { crosses: [a] }; trail("play", { ...(on ? shared : {}), ...(on && { crosses: [b] }) });',
      2,
    ],
    [
      'a ctx.cross call on a destructured ctx parameter',
      'trail("play", { implementation: (input, ctx) => input.map(({ ctx }) => ctx.cross(1)) });',
      1,
    ],
    [
      'a ctx.cross call on a ctx the implementation destructures',
      'trail("play", { implementation: (input) => { const { ctx } = canvas(); return ctx.cross(1); } });',
      1,
    ],
    [
      'a type-asserted trail config',
      'trail("play", { crosses: [a] } as never);',
      1,
    ],
    [
      'a trail config behind satisfies',
      'trail("play", { crosses: [a] } satisfies Config);',
      1,
    ],
    [
      'a trail config named by a const',
      'const config = { crosses: [a] }; trail("play", config);',
      1,
    ],
    [
      'a trail function from another module',
      'import { trail } from "./hiking.js"; trail("play", { crosses: [a] });',
      1,
    ],
    [
      'a trail function declared in the file',
      'const trail = (id, row) => row.crosses; trail("play", { crosses: 3 });',
      1,
    ],
  ])('routes %s to review', (_label, source, count) => {
    const fixes = check(source).map((diagnostic) => diagnostic.fix);

    expect(fixes.map((fix) => fix?.safety)).toEqual(
      Array.from({ length: count }, () => 'review')
    );
    expect(fixes.every((fix) => fix?.edits === undefined)).toBe(true);
  });

  test.each([
    [
      'a named implementation',
      'const run = async (input, ctx) => ctx.cross(a, input); trail("play", { implementation: run });',
    ],
    [
      'a method implementation',
      'trail("play", { async implementation(input, ctx) { return ctx.cross(a, input); } });',
    ],
    [
      'a helper that takes a namespaced TrailContext',
      'import * as core from "@ontrails/core"; const load = (ctx: core.TrailContext) => ctx.cross(a, 1);',
    ],
  ])('rewrites ctx.cross in %s', (_label, source) => {
    expect(check(source).map(({ fix }) => fix?.safety)).toEqual(['safe']);
  });

  test.each([
    'console.log(play.crosses);',
    'console.log(play["crosses"]);',
    'const { crosses: ids } = play;',
    'const ids = ({ crosses }) => crosses;',
    'type Ids = (typeof play)["crosses"];',
    'for (const item of [play]) { console.log(item.crosses); }',
  ])('sends a config key to review when the file reads it: %s', (read) => {
    const diagnostics = check(
      `const play = trail("play", { crosses: [a] }); ${read}`
    );
    expect(diagnostics.map(({ fix }) => fix?.edits)).toEqual([undefined]);
  });

  test('rewrites version entries and namespaced trail configs', () => {
    const fixes = check(
      'core.trail("play", { versions: { 1: { crosses: [a] } }, crosses: [b] });'
    ).map((diagnostic) => diagnostic.fix);

    expect(fixes.map((fix) => fix?.safety)).toEqual(['safe', 'safe']);
  });

  test('routes Cross type prefixes and partial identifiers to review', () => {
    const diagnostics = check(
      [
        'type CrossTrailInput = { id: string };',
        'const crossOrigin = "*";',
        'const crossfade = true;',
      ].join('\n')
    );

    expect(diagnostics).toHaveLength(3);
    expect(diagnostics.map((diagnostic) => diagnostic.line)).toEqual([1, 2, 3]);
    expect(diagnostics.map((diagnostic) => diagnostic.fix?.safety)).toEqual([
      'review',
      'review',
      'review',
    ]);
    expect(
      diagnostics.every((diagnostic) => diagnostic.fix?.edits === undefined)
    ).toBe(true);
  });

  test.each([
    [
      'the crossOrigin attribute',
      'export const view = <img crossOrigin="anonymous" />;',
    ],
    [
      'an icon component',
      'import { CrossIcon } from "icons";\nexport const view = <CrossIcon />;',
    ],
    [
      'a crossOrigin member in a file that uses Trails',
      'import { run } from "@ontrails/core";\nexport const load = (image) => { image.crossOrigin = "anonymous"; return { crossOrigin: 1 }; };',
    ],
    ['an unused component', 'export const CrossIcon = () => null;'],
    [
      'JSX names and class strings in a file that uses Trails',
      'import { run } from "@ontrails/core";\nimport { CrossIcon } from "icons";\nconst crossOrigin = "anonymous";\nexport const view = <CrossIcon className="crossfade" crossOrigin={crossOrigin} />;',
    ],
  ])('leaves %s alone in a .tsx file', (_label, source) => {
    expect(check(source, '/repo/src/view.tsx')).toEqual([]);
  });

  test('still reviews retired type prefixes in a .tsx file that uses Trails', () => {
    const diagnostics = check(
      'import { run } from "@ontrails/core";\ntype CrossTrailInput = { id: string };',
      '/repo/src/view.tsx'
    );

    expect(diagnostics.map(({ fix, line }) => [line, fix?.safety])).toEqual([
      [2, 'review'],
    ]);
  });

  test('does not flag unrelated prose or non-identifier substrings', () => {
    const diagnostics = check(
      [
        'const message = "searches across packages";',
        'const note = "cross-package imports";',
        'const url = "cross-to-compose";',
        'const crossesPackageBoundary = true;',
      ].join('\n')
    );

    expect(diagnostics).toHaveLength(0);
  });

  test('does not produce safe edits when a file also needs review', () => {
    const diagnostics = check(
      [
        'import type { TrailContext } from "@ontrails/core"; const crossOrigin = "*";',
        'const load = (ctx: TrailContext) => ctx.cross(loadTrack, input);',
      ].join('\n')
    );

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.line).toBe(1);
    expect(diagnostics[0]?.fix?.safety).toBe('review');
    expect(diagnostics[0]?.fix?.edits).toBeUndefined();
  });

  test.each([
    ['a template literal', 'const links = play[`crosses`];'],
    ['a constant', 'const key = "crosses"; const links = play[key];'],
    ['a template literal type', 'type Links = Config[`crosses`];'],
  ])('leaves a config key for review when %s reads it', (_label, read) => {
    const [diagnostic, ...rest] = check(
      `const play = trail("play", { crosses: [loadTrack] });\n${read}`
    );

    expect(rest).toEqual([]);
    expect(diagnostic?.fix?.safety).toBe('review');
    expect(diagnostic?.fix?.edits).toBeUndefined();
  });

  test('reads a config passed to an aliased trail import', () => {
    const config = '("play", { crosses: [loadTrack] });';
    const aliased = check(
      `import { trail as defineTrail } from "@ontrails/core"; defineTrail${config}`
    );
    const unrelated = check(
      `import { trail as defineTrail } from "./paths"; defineTrail${config}`
    );

    expect(aliased).toHaveLength(1);
    expect(aliased[0]?.fix?.safety).toBe('safe');
    expect(unrelated).toHaveLength(0);
  });

  test('clean compose vocabulary produces no diagnostics', () => {
    const diagnostics = check(
      [
        'export const play = trail("play", {',
        '  composes: [loadTrack],',
        '  input: composeInput,',
        '  implementation: (input, ctx) => ctx.compose(loadTrack, input),',
        '});',
      ].join('\n')
    );

    expect(diagnostics).toHaveLength(0);
  });

  test('does not fire on migration documentation and rule-owned files', () => {
    for (const filePath of [
      '/repo/docs/migration/cross-to-compose.md',
      '/repo/docs/releases/beta15-to-beta19.md',
      '/repo/docs/adr/0049-composition-is-compose-not-cross.md',
      '/repo/packages/warden/src/rules/no-retired-cross-vocabulary.ts',
      '/repo/packages/warden/src/rules/metadata.ts',
      '/repo/packages/warden/src/rules/retired-vocabulary.ts',
      '/repo/packages/warden/src/trails/no-retired-cross-vocabulary.trail.ts',
    ]) {
      const diagnostics = noRetiredCrossVocabulary.check(
        'cross crosses ctx.cross crossInput CrossTrail crossOrigin crossfade',
        filePath
      );
      expect(diagnostics).toHaveLength(0);
    }
  });
});
