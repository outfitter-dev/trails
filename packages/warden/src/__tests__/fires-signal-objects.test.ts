import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { firesDeclarations } from '../rules/fires-declarations.js';

let root = '';

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'warden-fires-'));
  writeFileSync(
    join(root, 'signals.ts'),
    `export const added = signal('entity.added', { payload: z.object({}) });
export const removed = signal('entity.removed', { payload: z.object({}) });`
  );
});

afterAll(() => {
  rmSync(root, { force: true, recursive: true });
});

const check = (config: string, call: string) =>
  firesDeclarations.check(
    `import { added, removed } from './signals.js';
import { remote } from '@other/app';
trail('entity.run', {
  ${config}
  implementation: async (input, ctx) => {
    ${call};
    return Result.ok({});
  },
});`,
    join(root, 'run.ts')
  );

describe('ctx.fire() with an imported signal', () => {
  test.each([
    ['no fires', '', 'await ctx.fire(removed, {})', 'removed'],
    ['empty fires', 'fires: [],', 'await ctx.fire(removed, {})', 'removed'],
    ['a package import', '', 'await ctx.fire(remote, {})', 'remote'],
    [
      'another signal declared',
      'fires: [added],',
      'await ctx.fire(added, {}); await ctx.fire(removed, {})',
      'removed',
    ],
  ])('reports %s', (_name, config, call, name) => {
    expect(check(config, call)).toEqual([
      expect.objectContaining({
        message: expect.stringContaining(
          `ctx.fire(${name}, ...) called but ${name} is not declared in fires`
        ),
        severity: 'error',
      }),
    ]);
  });

  test.each([
    ['the same object', 'fires: [removed],', 'await ctx.fire(removed, {})'],
    [
      'its ID as a string',
      "fires: ['entity.removed'],",
      'await ctx.fire(removed, {})',
    ],
    [
      'something Warden cannot read',
      'fires: [remote],',
      'await ctx.fire(removed, {})',
    ],
    [
      'something and fires a package import',
      'fires: [added],',
      'await ctx.fire(remote, {}); await ctx.fire(added, {})',
    ],
    [
      'nothing and fires a parameter of the same name',
      '',
      'const removed = input.signal; await ctx.fire(removed, {})',
    ],
  ])('accepts a trail that declares %s', (_name, config, call) => {
    expect(check(config, call)).toEqual([]);
  });
});
