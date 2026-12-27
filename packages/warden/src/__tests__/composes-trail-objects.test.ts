import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { composesDeclarations } from '../rules/composes-declarations.js';

let root = '';

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'warden-composes-'));
  writeFileSync(
    join(root, 'children.ts'),
    `export const show = trail('entity.show', { implementation: async () => Result.ok({}) });
export const purge = trail('entity.purge', { implementation: async () => Result.ok({}) });
export const PURGE_ID = 'entity.purge';`
  );
});

afterAll(() => {
  rmSync(root, { force: true, recursive: true });
});

const check = (config: string, call: string, prelude = '') =>
  composesDeclarations.check(
    `import { PURGE_ID, purge, show } from './children.js';
import { remote } from '@other/app';
${prelude}
trail('entity.run', {
  ${config}
  implementation: async (input, ctx) => {
    ${call};
    return Result.ok({});
  },
});`,
    join(root, 'run.ts')
  );

describe('ctx.compose() with a trail object', () => {
  test.each([
    ['no composes', '', 'ctx.compose(purge, input)', 'purge'],
    ['empty composes', 'composes: [],', 'ctx.compose(purge, input)', 'purge'],
    ['a package import', '', 'ctx.compose(remote, input)', 'remote'],
    [
      'another trail object declared',
      'composes: [show],',
      'ctx.compose(purge, input)',
      'purge',
    ],
    [
      'another trail ID declared',
      "composes: ['entity.show'],",
      'ctx.compose(purge, input)',
      'purge',
    ],
    [
      'an undeclared ID constant',
      '',
      'ctx.compose(PURGE_ID, input)',
      'PURGE_ID',
    ],
    [
      'a batch with one undeclared target',
      'composes: [show],',
      'ctx.compose([[show, input], [purge, input]])',
      'purge',
    ],
  ])('reports %s', (_name, config, call, name) => {
    const diagnostics = check(config, call);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.severity).toBe('error');
    expect(diagnostics[0]?.message).toContain(
      `ctx.compose(${name}, ...) called but ${name} is not declared in composes`
    );
  });

  test('reports a computed target when nothing is declared', () => {
    const diagnostics = check('', 'ctx.compose(input.target, input)');
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.message).toContain('declares no composes');
  });

  test('reports a trail object defined in the same file', () => {
    const diagnostics = check(
      'composes: [show],',
      'ctx.compose(local, input)',
      "const local = trail('entity.local', { implementation: async () => Result.ok({}) });"
    );
    expect(diagnostics.map((d) => d.message)).toEqual([
      expect.stringContaining('local is not declared in composes'),
    ]);
  });

  test.each([
    ['the same object', 'composes: [purge],', 'ctx.compose(purge, input)'],
    [
      'its ID as a string',
      "composes: ['entity.purge'],",
      'ctx.compose(purge, input)',
    ],
    [
      'the object while the call uses the ID',
      'composes: [purge],',
      "ctx.compose('entity.purge', input)",
    ],
    [
      'the object while the call uses an ID constant',
      'composes: [purge],',
      'ctx.compose(PURGE_ID, input)',
    ],
    [
      'something Warden cannot read',
      'composes: [remote],',
      'ctx.compose(purge, input)',
    ],
    [
      'something and calls a package import',
      'composes: [show],',
      'ctx.compose(remote, input); ctx.compose(show, input)',
    ],
    [
      'something and calls a local variable',
      'composes: [show],',
      'const purge = input.target; ctx.compose(purge, input)',
    ],
  ])('accepts a trail that declares %s', (_name, config, call) => {
    expect(check(config, call)).toEqual([]);
  });
});
