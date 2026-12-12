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
});
