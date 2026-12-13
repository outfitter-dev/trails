import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deriveCliCommands, renderCompletionScript } from '@ontrails/cli';
import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';
import { createProgram, toCommander } from '../index.js';

const list = trail('work.list', {
  cli: { aliases: [['w', 'ls']] },
  implementation: () => {
    throw new Error('introspection invoked a trail');
  },
  input: z.object({ color: z.enum(['red', 'blue']).optional() }),
  intent: 'read',
});
const app = topo('acme', { list });
const invoke = async (args: string[]) => {
  const out: string[] = [];
  const err: string[] = [];
  const program = createProgram(app, {
    completions: true,
    configureProgram: (root) => {
      root.configureOutput({
        writeErr: (s) => {
          err.push(s);
        },
        writeOut: (s) => {
          out.push(s);
        },
      });
    },
    name: 'acme-kit',
    schema: true,
  });
  const original = process.exitCode;
  try {
    process.exitCode = 0;
    await program.parseAsync(args, { from: 'user' });
    return { code: process.exitCode, err: err.join(''), out: out.join('') };
  } finally {
    process.exitCode = original;
  }
};

const names = (program: ReturnType<typeof createProgram>) =>
  program.commands.map((c) => c.name());
test('schema and completions are independently opt-in', () => {
  const original = names(createProgram(app));
  expect(original).not.toContain('schema');
  expect(original).not.toContain('completions');
  expect(names(createProgram(app, { schema: true }))).toEqual([
    ...original,
    'schema',
  ]);
  expect(
    names(
      toCommander(deriveCliCommands(app).unwrap(), {
        completions: true,
        name: 'acme',
      })
    )
  ).toEqual([...original, 'completions']);
});

test('schema handles alias namespaces, command aliases and misses without exiting', async () => {
  const prefix = await invoke(['schema', 'w']);
  expect(JSON.parse(prefix.out).namespace.commands).toMatchObject([
    { trailId: 'work.list' },
  ]);
  const leaf = await invoke(['schema', 'w ls']);
  expect(JSON.parse(leaf.out).command.commandPath).toEqual(['work', 'list']);
  expect(await invoke(['schema', 'missing'])).toEqual({
    code: 1,
    err: 'Unknown CLI command: missing\n',
    out: '',
  });
  const aliasChild = await invoke([
    'completions',
    '__complete',
    '--args=schema',
    '--args=w',
    '--args=l',
  ]);
  expect(aliasChild.out).toBe('ls\n');
  const invalidFlag = await invoke([
    'completions',
    '__complete',
    '--args=schema',
    '--args=work',
    '--args=list',
    '--args=--co',
  ]);
  expect(invalidFlag.out).toBe('');
});

test('completes typed routes via a hidden delegate and renders the selected binary', async () => {
  const result = await invoke(['completions', '--shell', 'bash']);
  expect(result.out).toBe(renderCompletionScript('bash', 'acme-kit').unwrap());
  const zsh = await invoke(['completions', 'zsh']);
  expect(zsh.out).toBe(renderCompletionScript('zsh', 'acme-kit').unwrap());
  const color = await invoke([
    'completions',
    '__complete',
    '--args=w',
    '--args=ls',
    '--args=--color',
    '--args=b',
  ]);
  expect(color.out).toBe('blue\n');
  for (const [args, expected] of [
    [['completions', '--shell=zs'], '--shell=zsh\n'],
    [['completions', 'install', '--shell=fi'], '--shell=fish\n'],
  ] as const) {
    const inlineShell = await invoke([
      'completions',
      '__complete',
      ...args.map((arg) => `--args=${arg}`),
    ]);
    expect(inlineShell.out).toBe(expected);
  }
  const root = await invoke(['completions', '__complete', '--args=']);
  expect(root.out).toBe('completions\nschema\nw\nwork\n');
  const parent = createProgram(app, { completions: true }).commands.find(
    (c) => c.name() === 'completions'
  );
  expect(parent?.helpInformation()).toContain('install');
  expect(parent?.helpInformation()).not.toContain('__complete');
});

test('rendering resolves a Commander-inferred executable name at invocation time', async () => {
  const out: string[] = [];
  const program = toCommander(deriveCliCommands(app).unwrap(), {
    completions: true,
  });
  program.configureOutput({ writeOut: (value) => out.push(value) });

  await program.parseAsync([
    '/usr/bin/node',
    '/opt/tools/acme-inferred',
    'completions',
    'bash',
  ]);

  expect(program.name()).toBe('acme-inferred');
  expect(out.join('')).toBe(
    renderCompletionScript('bash', 'acme-inferred').unwrap()
  );
});

test('installation resolves an inferred name into configured shell directories', () => {
  const home = mkdtempSync(join(tmpdir(), 'commander-builtins-'));
  const config = join(home, 'config');
  const data = join(home, 'data');
  try {
    // Bun can cache the user's home before the test starts.
    const child = Bun.spawnSync(
      [
        process.execPath,
        '-e',
        `import { toCommander } from '../index.ts';
        for (const shell of ['bash', 'fish']) {
          const program = toCommander([], { completions: true });
          await program.parseAsync(['node', '/opt/tools/acme-inferred', 'completions', 'install', '--shell', shell]);
        }`,
      ],
      {
        cwd: import.meta.dir,
        env: {
          HOME: home,
          USERPROFILE: home,
          XDG_CONFIG_HOME: config,
          XDG_DATA_HOME: data,
        },
      }
    );
    expect(child.exitCode, child.stderr.toString()).toBe(0);
    for (const [shell, path] of [
      ['bash', join(data, 'bash-completion', 'completions', 'acme-inferred')],
      ['fish', join(config, 'fish', 'completions', 'acme-inferred.fish')],
    ] as const) {
      expect(readFileSync(path, 'utf8')).toBe(
        renderCompletionScript(shell, 'acme-inferred').unwrap()
      );
    }
  } finally {
    rmSync(home, { force: true, recursive: true });
  }
});

test('unsupported shells report a validation error without writing a script', async () => {
  const result = await invoke(['completions', 'unknown']);
  expect(result.code).toBe(1);
  expect(result.err).toContain('bash, zsh, fish');
  expect(result.out).toBe('');
});

test('reserved commands fail clearly on incompatible derived or custom routes', () => {
  const partial = trail('completions', {
    implementation: () => Result.ok(null),
    input: z.object({}),
  });
  expect(() =>
    createProgram(topo('partial', { partial }), { completions: true })
  ).toThrow(/completions/);
  const reserved = trail('schema', {
    implementation: () => Result.ok(null),
    input: z.object({}),
  });
  expect(() =>
    createProgram(topo('conflict', { reserved }), { schema: true })
  ).toThrow(/schema/);
  expect(() =>
    createProgram(app, {
      commands: [{ action: () => {}, aliases: ['completions'], name: 'other' }],
      completions: true,
    })
  ).toThrow(/completions/);
});
