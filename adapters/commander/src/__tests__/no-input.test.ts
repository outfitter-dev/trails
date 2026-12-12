import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';
import { createProgram } from '../index.js';

const accept = trail('accept', {
  implementation: (input) => Result.ok(input),
  input: z.object({ name: z.string() }).strict(),
  intent: 'read',
});
const graph = topo('form', { accept });

test('no-input keeps its own boolean and preserves structured input in either order', async () => {
  for (const args of [
    ['--no-input', '--input-json', '{"name":"Ada"}'],
    ['--input-json', '{"name":"Ada"}', '--no-input'],
  ]) {
    const results: unknown[] = [];
    const options: unknown[] = [];
    const program = createProgram(graph, {
      onResult: (ctx) => {
        results.push(ctx.result.unwrap());
        return Promise.resolve();
      },
      resolveInput: async (_fields, values, opts) => {
        options.push(opts);
        return values;
      },
    });
    const help = program.commands[0]?.helpInformation();
    expect(help).toContain('--no-input');
    expect(help).not.toContain('--no-no-input');
    await program.parseAsync(['accept', ...args], { from: 'user' });
    expect(options).toEqual([expect.objectContaining({ noInput: true })]);
    expect(results).toEqual([{ name: 'Ada' }]);
  }
  expect(createProgram(graph).commands[0]?.helpInformation()).not.toContain(
    '--no-input'
  );
});

test('reserves the prompt control while preserving a schema noInput field in structured files', async () => {
  const root = mkdtempSync(join(tmpdir(), 'trails-prompt-'));
  const path = join(root, 'input.json');
  const config = trail('config', {
    implementation: (input) => Result.ok(input),
    input: z.object({ name: z.string(), noInput: z.boolean() }).strict(),
    intent: 'read',
  });
  const app = topo('form', { config });
  try {
    writeFileSync(path, JSON.stringify({ name: 'Ada', noInput: false }));
    for (const args of [
      ['--no-input', '--input', path],
      ['--input', path, '--no-input'],
    ]) {
      const results: unknown[] = [];
      const promptModes: unknown[] = [];
      const program = createProgram(app, {
        onResult: (ctx) => {
          results.push(ctx.result.unwrap());
          return Promise.resolve();
        },
        resolveInput: async (_fields, values, options) => {
          promptModes.push(options?.noInput);
          return values;
        },
      });
      const help = program.commands[0]?.helpInformation();
      expect(help).toContain('--no-input');
      expect(help).not.toContain('--no-no-input');
      await program.parseAsync(['config', ...args], { from: 'user' });
      expect(promptModes).toEqual([true]);
      expect(results).toEqual([{ name: 'Ada', noInput: false }]);
    }
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
