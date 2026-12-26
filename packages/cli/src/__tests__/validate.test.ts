import { describe, expect, test } from 'bun:test';
import { Result, topo, trail, ValidationError } from '@ontrails/core';
import { z } from 'zod';

import { deriveCliCommands } from '../build.js';
import type { CliCommand, CliFlag } from '../command.js';
import { validateCliCommands } from '../validate.js';

const command = (
  path: readonly string[],
  flags: readonly CliFlag[]
): CliCommand => ({
  args: [],
  execute: async () => await Result.ok(),
  flags: [...flags],
  intent: 'read',
  path,
  trail: trail(path.join('.'), {
    implementation: () => Result.ok(),
  }),
});

const modes = (choices: string[], short?: string): CliFlag => ({
  choices,
  name: 'modes',
  required: false,
  short,
  type: 'string[]',
  variadic: false,
});

describe('validateCliCommands inherited flags', () => {
  test('accepts equivalent parsing semantics on nested commands', () => {
    expect(() =>
      validateCliCommands([
        command(['parent'], [modes(['one', 'two'], 'm')]),
        command(['parent', 'child'], [modes(['one', 'two'], 'm')]),
      ])
    ).not.toThrow();
  });

  test('rejects divergent parsing semantics on nested commands', () => {
    expect(() =>
      validateCliCommands([
        command(['parent'], [modes(['one', 'two'])]),
        command(['parent', 'child'], [modes(['three', 'four'])]),
      ])
    ).toThrow(
      'CLI flag --modes on command parent child conflicts with inherited parsing semantics from command parent'
    );
  });

  test('rejects divergent short aliases on inherited bounded flags', () => {
    expect(() =>
      validateCliCommands([
        command(['parent'], [modes(['one', 'two'], 'm')]),
        command(['parent', 'child'], [modes(['one', 'two'], 'x')]),
      ])
    ).toThrow(
      'CLI flag --modes on command parent child conflicts with inherited parsing semantics from command parent'
    );
  });
});

describe('validateCliCommands flag names', () => {
  test('names the trail and field when a field cannot be a flag', () => {
    const show = trail('report.show', {
      implementation: () => Result.ok({}),
      input: z.object({ 'my field': z.string().optional() }),
    });
    const derived = deriveCliCommands(topo('names', { show }));
    expect(derived.isErr()).toBe(true);
    if (derived.isErr()) {
      expect(derived.error).toBeInstanceOf(ValidationError);
      expect(derived.error.message).toContain('Trail "report.show"');
      expect(derived.error.message).toContain('"--my field"');
      expect(derived.error.message).toContain('Rename the field');
    }
  });
});
