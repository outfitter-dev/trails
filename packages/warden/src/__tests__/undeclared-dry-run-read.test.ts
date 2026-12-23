import { describe, expect, test } from 'bun:test';

import { undeclaredDryRunRead } from '../rules/undeclared-dry-run-read.js';
import type { TrailDryRunSupport } from '../rules/types.js';

const UNSUPPORTED: TrailDryRunSupport = {
  reason: 'resource "db.main" has no dry run',
  source: 'unsupported',
};

const check = (sourceCode: string, support: TrailDryRunSupport = UNSUPPORTED) =>
  undeclaredDryRunRead.checkWithContext(sourceCode, 'src/trails/note.ts', {
    dryRunSupportByTrailId: new Map([['note.add', support]]),
    knownTrailIds: new Set(['note.add']),
  });

describe('undeclared-dry-run-read', () => {
  test.each([
    ['a member read', '(input, ctx) => ctx.dryRun ? a : b'],
    ['a differently named context', '(_input, context) => use(context.dryRun)'],
    ['a destructured parameter', '(input, { dryRun }) => dryRun'],
    ['a destructured local', '(input, ctx) => { const { dryRun } = ctx; }'],
    ['a read in a nested function', '(input, ctx) => run(() => ctx.dryRun)'],
  ])('reports %s', (_name, implementation) => {
    const diagnostics = check(
      `trail('note.add', { implementation: ${implementation} });`
    );

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      line: 1,
      rule: 'undeclared-dry-run-read',
      severity: 'error',
    });
    expect(diagnostics[0]?.message).toContain(
      'because resource "db.main" has no dry run'
    );
    expect(diagnostics[0]?.message).toContain('Set dryRun: true on the trail');
  });

  test('reports a read in a named implementation and in a helper that takes the context', () => {
    expect(
      check(`const add = async (input, ctx) => ctx.dryRun;
trail('note.add', { implementation: add });`)
    ).toMatchObject([{ line: 1 }]);
    expect(
      check(`const save = (ctx: TrailContext) => ctx.dryRun;

trail('note.add', { implementation: (input, ctx) => save(ctx) });`)
    ).toMatchObject([{ line: 1 }]);
  });

  test.each([
    ['input.dryRun', '(input, ctx) => input.dryRun'],
    ['another context field', '(input, ctx) => ctx.logger'],
    ['a shadowed name', '(input, ctx) => rows.map((ctx) => ctx.dryRun)'],
    [
      'a compose option',
      "(input, ctx) => ctx.compose('x', {}, { dryRun: true })",
    ],
  ])('leaves %s alone', (_name, implementation) => {
    expect(
      check(`trail('note.add', { implementation: ${implementation} });`)
    ).toEqual([]);
  });

  test.each(['declared', 'derived'] as const)(
    'leaves a trail alone when its support is %s',
    (source) => {
      expect(
        check(
          "trail('note.add', { implementation: (input, ctx) => ctx.dryRun });",
          { source }
        )
      ).toEqual([]);
    }
  );
});
