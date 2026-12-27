import { describe, expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';

import { deriveCliCommands } from '@ontrails/cli';
import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { toCommander } from '../to-commander.js';

/** Parse argv through Commander and return the input the trail received. */
const parseInput = async (
  shape: z.ZodRawShape,
  argv: readonly string[]
): Promise<unknown> => {
  let received: unknown;
  const show = trail('show', {
    implementation: (input: Record<string, unknown>) => {
      received = input;
      return Result.ok({});
    },
    input: z.strictObject(shape),
  });
  const commands = deriveCliCommands(topo('flags', { show })).unwrap();
  const program = toCommander(commands);
  for (const command of [program, ...program.commands]) {
    command.exitOverride();
    command.configureOutput({ writeErr: () => {} });
  }
  await program.parseAsync(['node', 'app', 'show', ...argv]);
  return received;
};

describe('fields whose name starts with no', () => {
  const shape = { noCache: z.boolean().default(false) };

  test.each([
    [[], false],
    [['--no-cache'], true],
    [['--no-no-cache'], false],
  ])('noCache with %p is %p', async (argv, noCache) => {
    expect(await parseInput(shape, argv)).toEqual({ noCache });
  });

  test('a string field keeps its value', async () => {
    expect(
      await parseInput({ noReply: z.string().optional() }, [
        '--no-reply',
        'me@example.com',
      ])
    ).toEqual({ noReply: 'me@example.com' });
  });
});

describe('array flags', () => {
  const ids = { ids: z.array(z.number()).default([7]) };
  const tags = {
    tags: z.array(z.enum(['red', 'blue', 'green'])).default(['green']),
  };

  test.each([
    [[], [7]],
    [['--ids', '1'], [1]],
    [
      ['--ids', '1', '2', '3'],
      [1, 2, 3],
    ],
    [
      ['--ids', '1', '--ids', '2'],
      [1, 2],
    ],
  ])('number[] with %p is %p', async (argv, expected) => {
    expect(await parseInput(ids, argv)).toEqual({ ids: expected });
  });

  test.each([
    [[], ['green']],
    [['--tags', 'red'], ['red']],
    [
      ['--tags', 'red', 'blue'],
      ['red', 'blue'],
    ],
    [
      ['--tags', 'red', '--tags', 'blue'],
      ['red', 'blue'],
    ],
  ])('multiselect with %p is %p', async (argv, expected) => {
    expect(await parseInput(tags, argv)).toEqual({ tags: expected });
  });
});

describe('number flags', () => {
  test.each(['', ' '])('refuses the blank value %p', async (value) => {
    const count = { count: z.number().optional() };
    await expect(parseInput(count, ['--count', value])).rejects.toThrow(
      'is not a valid number'
    );
    const counts = { counts: z.array(z.number()).optional() };
    await expect(parseInput(counts, ['--counts', value])).rejects.toThrow(
      'is not a valid number'
    );
  });

  test('accepts zero', async () => {
    expect(await parseInput({ count: z.number() }, ['--count', '0'])).toEqual({
      count: 0,
    });
  });
});

describe('field names', () => {
  test('PascalCase and kebab-case fields reach the trail', async () => {
    const shape = {
      URL: z.string().optional(),
      'item-2': z.string().optional(),
      'top-ten': z.boolean().optional(),
    };
    expect(
      await parseInput(shape, ['--u-r-l', 'x', '--item-2', 'y', '--top-ten'])
    ).toEqual({ URL: 'x', 'item-2': 'y', 'top-ten': true });
  });

  test('any character may follow a hyphen in a field name', async () => {
    const shape = { 'x-_y': z.string(), 'x-é': z.string() };
    expect(await parseInput(shape, ['--x-_y', 'a', '--x-é', 'b'])).toEqual({
      'x-_y': 'a',
      'x-é': 'b',
    });
  });

  test('numeric enum choices reach the trail as numbers', async () => {
    enum Level {
      Low = 1,
      High = 2,
    }
    const shape = { level: z.enum(Level) };
    expect(await parseInput(shape, ['--level', '2'])).toEqual({ level: 2 });
    await expect(parseInput(shape, ['--level', 'High'])).rejects.toThrow(
      'Allowed choices are 1, 2'
    );
  });
});

describe('choices that depend on the trail version', () => {
  const run = async (argv: readonly string[]) => {
    let received: unknown;
    const implementation = (input: unknown) => {
      received = input;
      return Result.ok({});
    };
    const output = z.object({});
    const show = trail('show', {
      implementation,
      input: z.object({
        format: z.enum(['json', 'text']).optional(),
        level: z.enum({ One: 1, Two: 2 }).optional(),
        style: z.enum(['plain', 'fancy']).optional(),
        tags: z.array(z.enum(['red', 'blue'])).optional(),
      }),
      output,
      version: 2,
      versions: {
        1: {
          implementation,
          input: z.object({
            format: z.enum(['json', 'text']).optional(),
            level: z.enum(['low', 'high']).optional(),
            style: z.string().optional(),
            tags: z.array(z.enum(['warm', 'cool', 'red'])).optional(),
          }),
          output,
        },
      },
    });
    const errors: string[] = [];
    const commands = deriveCliCommands(topo('versions', { show }), {
      onResult: ({ result }) => {
        if (result.isErr()) {
          errors.push(result.error.message);
        }
      },
    }).unwrap();
    const program = toCommander(commands);
    for (const command of [program, ...program.commands]) {
      command.exitOverride();
      command.configureOutput({ writeErr: () => {} });
    }
    await program.parseAsync(['node', 'app', 'show', ...argv]);
    return {
      errors,
      help: program.commands[0]?.helpInformation(),
      received,
    };
  };

  test.each([
    [['--trail-version', '1', '--level', 'low'], { level: 'low' }],
    [['--level', 'low', '--trail-version=1'], { level: 'low' }],
    [['--level', '2'], { level: 2 }],
    [['--trail-version', '2', '--level', '2'], { level: 2 }],
    [['--trail-version', '1', '--style', 'any text'], { style: 'any text' }],
    [
      ['--trail-version', '1', '--tags', 'warm', 'red'],
      { tags: ['warm', 'red'] },
    ],
    [
      ['--tags', 'warm', '--tags', 'cool', '--trail-version', '1'],
      { tags: ['warm', 'cool'] },
    ],
    [['--tags', 'red', 'blue'], { tags: ['red', 'blue'] }],
    [
      ['--trail-version', '1', '--level', 'low', '--level', 'high'],
      { level: 'high' },
    ],
  ])('%p gives the trail %p', async (argv, expected) => {
    const { errors, received } = await run(argv);
    expect(errors).toEqual([]);
    expect(received).toEqual(expected);
  });

  test.each([
    [['--trail-version', '1', '--level', '2'], '--level', 'low, high'],
    [['--level', 'low'], '--level', '1, 2'],
    [['--trail-version', '2', '--level', 'low'], '--level', '1, 2'],
    [['--trail-version', '1', '--tags', 'blue'], '--tags', 'warm, cool, red'],
    [['--tags', 'red', '--tags', 'warm'], '--tags', 'red, blue'],
    [['--style', 'any'], '--style', 'plain, fancy'],
    [['--level', 'typo', '--level', '2'], '--level', '1, 2'],
    [
      ['--trail-version', '1', '--level', 'typo', '--level', 'low'],
      '--level',
      'low, high',
    ],
  ])('%p is refused for %p, naming %p', async (argv, flag, allowed) => {
    const { errors, received } = await run(argv);
    expect(received).toBeUndefined();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(`option '${flag}' argument`);
    expect(errors[0]).toContain(`Allowed choices are ${allowed}.`);
  });

  test('a repeated flag takes its last value where any text is valid', async () => {
    let received: unknown;
    const implementation = (input: unknown) => {
      received = input;
      return Result.ok({});
    };
    const output = z.object({});
    const inputWith = (style: z.ZodType<string>) => z.object({ style });
    const paint = trail('paint', {
      implementation,
      input: inputWith(z.enum(['plain', 'fancy'])),
      output,
      version: 3,
      versions: {
        1: { implementation, input: inputWith(z.string()), output },
        2: {
          implementation,
          input: inputWith(z.enum(['low', 'high'])),
          output,
        },
      },
    });
    const commands = deriveCliCommands(topo('text', { paint })).unwrap();
    await toCommander(commands).parseAsync(
      'node app paint --trail-version 1 --style custom --style final'.split(' ')
    );
    expect(received).toEqual({ style: 'final' });
  });

  test('a list ends at a value that only another version takes', async () => {
    const received: unknown[] = [];
    const implementation = (input: unknown) => {
      received.push(input);
      return Result.ok({});
    };
    const output = z.object({});
    const inputWith = <T extends readonly [string, ...string[]]>(tags: T) =>
      z.object({ place: z.string(), tags: z.array(z.enum(tags)).optional() });
    const send = trail('send', {
      implementation,
      input: inputWith(['red', 'blue']),
      output,
      version: 2,
      versions: {
        1: { implementation, input: inputWith(['red', 'warm']), output },
      },
    });
    const commands = deriveCliCommands(topo('lists', { send })).unwrap();
    for (const argv of [
      ['--trail-version', '2', '--tags', 'red', 'warm'],
      ['--tags', 'red', 'blue', '--trail-version=1'],
      ['--trail-version', '1', '--tags', 'red', 'warm', 'blue'],
    ]) {
      await toCommander(commands).parseAsync(['node', 'app', 'send', ...argv]);
    }
    expect(received).toEqual([
      { place: 'warm', tags: ['red'] },
      { place: 'blue', tags: ['red'] },
      { place: 'blue', tags: ['red', 'warm'] },
    ]);
  });

  test('a parent and child may share a list that an older version narrows', async () => {
    const implementation = () => Result.ok({});
    const input = z.object({ tags: z.array(z.enum(['red', 'blue'])) });
    const output = z.object({});
    const show = trail('show', { implementation, input, output });
    const detail = (tags: z.ZodType<string>) =>
      trail('show.detail', {
        implementation,
        input,
        output,
        version: 2,
        versions: {
          1: {
            implementation,
            input: z.object({ tags: z.array(tags) }),
            output,
          },
        },
      });
    const derive = (tags: z.ZodType<string>) =>
      deriveCliCommands(topo('shared', { detail: detail(tags), show }));
    expect(derive(z.enum(['red'])).isOk()).toBe(true);
    // The parent's parser would refuse what these versions of the child take.
    expect(derive(z.enum(['red', 'warm'])).isErr()).toBe(true);
    expect(derive(z.string()).isErr()).toBe(true);
  });

  test('an unchanged flag is still checked while parsing', async () => {
    await expect(run(['--format', 'xml'])).rejects.toThrow(
      'Allowed choices are json, text'
    );
  });

  test('help lists the current choices', async () => {
    const { help } = await run([]);
    expect(help).toMatch(/--level .*choices: "1", "2"/);
  });
});

describe('closed output pipe', () => {
  test('a reader that stops early does not fail the command', async () => {
    const fixture = fileURLToPath(
      new URL('fixtures/long-output.ts', import.meta.url)
    );
    const proc = Bun.spawn(
      [
        'sh',
        '-c',
        '{ "$0" "$1" show; echo "exit=$?" >&2; } | head -c 10',
        process.execPath,
        fixture,
      ],
      { stderr: 'pipe', stdout: 'pipe' }
    );
    const stderr = await new Response(proc.stderr).text();
    await proc.exited;
    expect(stderr.trim()).toBe('exit=0');
  }, 30_000);
});

describe('default logger', () => {
  test('stays off stdout so --json output parses', async () => {
    const fixture = fileURLToPath(
      new URL('fixtures/logging-app.ts', import.meta.url)
    );
    const proc = Bun.spawn([process.execPath, fixture, 'greet', '--json'], {
      stderr: 'pipe',
      stdout: 'pipe',
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual({ greeting: 'hello' });
    for (const level of ['trace', 'debug', 'info', 'warn', 'error', 'fatal']) {
      expect(stderr).toContain(`"message":"greet ${level}"`);
    }
  }, 30_000);
});
