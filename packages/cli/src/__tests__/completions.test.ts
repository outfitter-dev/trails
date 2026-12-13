import { describe, expect, test } from 'bun:test';
import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';
import {
  deriveCliCommands,
  deriveCliCompletions,
  outputModePreset,
  renderCompletionScript,
} from '../index.js';

const list = trail('work.list', {
  cli: { aliases: [['w', 'ls']] },
  implementation: (input) => Result.ok(input),
  input: z.object({
    all: z.boolean().optional(),
    format: z.enum(['brief', 'wide']).optional(),
    limit: z.number().optional(),
    targets: z.array(z.enum(['cli', 'http', 'mcp'])).optional(),
  }),
  intent: 'read',
});
const commands = deriveCliCommands(topo('acme', { list }), {
  presets: [outputModePreset()],
}).unwrap();

// Feed the fixture literal words, including unbalanced quotes and dollar signs.
const bashLiteral = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

const runBashCompletion = async (
  words: readonly string[],
  cword: number,
  expectedArgs: readonly string[],
  suggestions: readonly string[],
  wordBreaks = ' =',
  line = ''
): Promise<readonly string[]> => {
  const script = renderCompletionScript('bash', 'acme-kit').unwrap();
  const bash = Bun.spawn(['bash', '--noprofile', '--norc'], {
    stderr: 'pipe',
    stdin: 'pipe',
    stdout: 'pipe',
  });
  const expected = ['completions', '__complete', ...expectedArgs];
  bash.stdin.write(`${script}
acme-kit() {
  local -a expected=(${expected.map(bashLiteral).join(' ')})
  if [[ "$#" -ne "\${#expected[@]}" ]]; then
    return 1
  fi
  local index=1
  local value
  for value in "\${expected[@]}"; do
    if [[ "\${!index}" != "\${value}" ]]; then
      return 1
    fi
    (( index += 1 ))
  done
  printf '%s\\n' ${suggestions.map(bashLiteral).join(' ')}
}
COMP_WORDBREAKS=${bashLiteral(wordBreaks)}
COMP_WORDS=(${words.map(bashLiteral).join(' ')})
COMP_CWORD=${cword}
COMP_LINE=${bashLiteral(line)}
_acme-kit_complete
printf '%s\\n' "\${COMPREPLY[@]}"
`);
  bash.stdin.end();
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(bash.stdout).text(),
    new Response(bash.stderr).text(),
    bash.exited,
  ]);
  expect(stderr).toBe('');
  expect(exitCode).toBe(0);
  return stdout.trimEnd().split('\n').filter(Boolean);
};

describe('derived shell completions', () => {
  test('completes canonical and alias paths, flags and enum values without executing a trail', () => {
    const { suggest } = deriveCliCompletions(commands, 'acme');
    expect(suggest([])).toEqual(['w', 'work']);
    expect(suggest(['work', 'l'])).toEqual(['list']);
    expect(suggest(['w', 'l'])).toEqual(['ls']);
    expect(suggest(['w', 'ls', '--fo'])).toEqual(['--format']);
    expect(suggest(['work', 'list', '--no-a'])).toEqual(['--no-all']);
    expect(suggest(['work', 'list', '--format', 'b'])).toEqual(['brief']);
    expect(suggest(['work', 'list', '--format=w'])).toEqual(['--format=wide']);
    expect(suggest(['work', 'list', '-o', 'j'])).toEqual(['json', 'jsonl']);
    expect(suggest(['work', 'list', '--limit', '-1', '--a'])).toEqual([
      '--all',
    ]);
    expect(suggest(['work', 'list', '--', '--a'])).toEqual([]);
    expect(suggest(['unknown', ''])).toEqual([]);
  });

  test('completes bounded selections in contiguous, inline and repeated forms', () => {
    const { suggest } = deriveCliCompletions(commands, 'acme');
    const prefix = ['w', 'ls', '--targets'];
    expect(suggest([...prefix, 'cli', 'http', 'm'])).toEqual(['mcp']);
    expect(suggest([...prefix, 'cli', '--targets', 'h'])).toEqual(['http']);
    expect(suggest(['work', 'list', '--targets=cli', 'h'])).toEqual(['http']);
    expect(suggest([...prefix, 'cli', '--format', ''])).toEqual([
      'brief',
      'wide',
    ]);
    expect(suggest([...prefix, 'cli', '--a'])).toEqual(['--all']);
  });

  test('treats option values as values even when they name a child', () => {
    const [command] = commands;
    if (!command) {
      throw new Error('missing command fixture');
    }
    const parent = {
      ...command,
      args: [],
      flags: [
        {
          name: 'scope',
          required: true,
          type: 'string' as const,
          variadic: false,
        },
      ],
      path: ['work'],
      routes: undefined,
    };
    const { suggest } = deriveCliCompletions([parent, command], 'acme');
    expect(suggest(['work', '--scope', 'list', 'l'])).toEqual(['list']);
    expect(suggest(['work', 'list', '--sc'])).toEqual(['--scope']);
  });

  test('renders shell delegates with a validated executable name', () => {
    const { render } = deriveCliCompletions(commands, 'acme-kit');
    for (const shell of ['bash', 'fish', 'zsh'] as const) {
      expect(render(shell).unwrap()).toContain(
        'acme-kit completions __complete'
      );
    }
    for (const bin of ['../acme', 'a b', 'a;echo', '-arg', 'foo\nbar', '']) {
      expect(renderCompletionScript('zsh', bin).isErr()).toBe(true);
    }
  });

  test('reassembles Bash inline values split by default word breaks', async () => {
    expect(
      await runBashCompletion(
        ['acme-kit', 'work', 'list', '--format', '=', 'w'],
        5,
        ['--args=work', '--args=list', '--args=--format=w'],
        ['--format=wide']
      )
    ).toEqual(['wide']);
    for (const suffix of [[], ['']]) {
      const words = ['acme-kit', 'work', 'list', '--format', '=', ...suffix];
      expect(
        await runBashCompletion(
          words,
          words.length - 1,
          ['--args=work', '--args=list', '--args=--format='],
          ['--format=brief', '--format=wide']
        )
      ).toEqual(['brief', 'wide']);
    }
  });

  test('keeps previous Bash assignments together when values name a child', async () => {
    expect(
      await runBashCompletion(
        ['acme-kit', 'work', '--scope', '=', 'list', 'l'],
        5,
        ['--args=work', '--args=--scope=list', '--args=l'],
        ['list']
      )
    ).toEqual(['list']);
    expect(
      await runBashCompletion(
        ['acme-kit', 'work', '--scope', '=', 'list', '--format', '=', 'w'],
        7,
        ['--args=work', '--args=--scope=list', '--args=--format=w'],
        ['--format=wide']
      )
    ).toEqual(['wide']);
  });

  test('uses the command line to keep successive split assignments distinct', async () => {
    const words = [
      'acme-kit',
      'work',
      '--scope',
      '=',
      'org',
      ':',
      'list',
      '--scope',
      '=',
      'list',
      'l',
    ];
    expect(
      await runBashCompletion(
        words,
        words.length - 1,
        [
          '--args=work',
          '--args=--scope=org:list',
          '--args=--scope=list',
          '--args=l',
        ],
        ['list'],
        ' =:',
        'acme-kit work --scope=org:list --scope=list l'
      )
    ).toEqual(['list']);
  });

  test('preserves the word after an empty Bash assignment', async () => {
    expect(
      await runBashCompletion(
        ['acme-kit', 'work', '--scope', '=', 'list', '--fo'],
        5,
        ['--args=work', '--args=--scope=', '--args=list', '--args=--fo'],
        ['--format'],
        ' =',
        'acme-kit work --scope= list --fo'
      )
    ).toEqual(['--format']);
  });

  test('matches quoted and escaped Bash words without expanding their contents', async () => {
    for (const prefix of ['"bl', "'bl", '\\bl']) {
      expect(
        await runBashCompletion(
          ['acme-kit', '"work"', 'list', '--color', prefix],
          4,
          ['--args=work', '--args=list', '--args=--color', '--args=bl'],
          ['black', 'blue']
        )
      ).toEqual(['black', 'blue']);
    }

    const literal = '$(printf substituted) $HOME';
    expect(
      await runBashCompletion(
        [
          'acme-kit',
          'work',
          '--scope',
          '=',
          'foo\\ bar',
          '--other',
          `"${literal}"`,
          'l',
        ],
        7,
        [
          '--args=work',
          '--args=--scope=foo bar',
          '--args=--other',
          `--args=${literal}`,
          '--args=l',
        ],
        ['list'],
        ' =',
        `acme-kit work --scope=foo\\ bar --other "${literal}" l`
      )
    ).toEqual(['list']);
  });

  test('replaces only the part inside an open Bash quote', async () => {
    for (const breaks of [' =', ' ']) {
      for (const [word, replacement] of [
        ['--format="w', 'wide'],
        ["--format='w", 'wide'],
        ['"--format=w', '--format=wide'],
      ] as const) {
        expect(
          await runBashCompletion(
            ['acme-kit', 'work', 'list', word],
            3,
            ['--args=work', '--args=list', '--args=--format=w'],
            ['--format=wide'],
            breaks
          )
        ).toEqual([replacement]);
      }
    }
  });

  test('uses Readline word breaks to replace an intact Bash inline value', async () => {
    const complete = (wordBreaks: string) =>
      runBashCompletion(
        ['acme-kit', 'work', 'list', '--format=w'],
        3,
        ['--args=work', '--args=list', '--args=--format=w'],
        ['--format=wide'],
        wordBreaks
      );
    expect(await complete(' =')).toEqual(['wide']);
    expect(await complete(' ')).toEqual(['--format=wide']);
  });
});
