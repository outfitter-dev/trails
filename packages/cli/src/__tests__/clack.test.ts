import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';

import * as clack from '@clack/prompts';
import {
  CancelledError,
  deriveFields,
  Result,
  topo,
  trail,
  ValidationError,
} from '@ontrails/core';
import { z } from 'zod';

import { deriveCliCommands, outputModePreset } from '../index.js';
import { resolveInputWithClack } from '../clack.js';

const present = { isTTY: true };
const missing = deriveFields(
  z.object({
    count: z.number(),
    name: z.string(),
    optional: z.string().optional(),
  })
);

describe('Clack input resolution', () => {
  afterEach(() => mock.restore());

  test('resolves typed fields and masks write-only strings, preserving defaults and explicit values', async () => {
    const fields = deriveFields(
      z.object({
        accessKey: z.string().meta({ writeOnly: true }),
        active: z.boolean(),
        channels: z.array(z.enum(['one', 'two'])),
        count: z.number(),
        kind: z.enum(['one', 'two']),
        name: z.string(),
        optional: z.string().optional(),
        preset: z.string().default('server'),
        supplied: z.string(),
      })
    );
    const password = spyOn(clack, 'password').mockResolvedValue('masked-value');
    const text = spyOn(clack, 'text')
      .mockRejectedValue(new Error('unexpected prompt'))
      .mockResolvedValueOnce('23')
      .mockResolvedValueOnce('demo');
    const confirm = spyOn(clack, 'confirm').mockResolvedValue(false);
    spyOn(clack, 'select').mockResolvedValue('two');
    spyOn(clack, 'multiselect').mockResolvedValue(['one', 'two']);
    const input = { supplied: 'provided' };
    const result = await resolveInputWithClack(fields, input, present);
    expect(result).toEqual({
      accessKey: 'masked-value',
      active: false,
      channels: ['one', 'two'],
      count: 23,
      kind: 'two',
      name: 'demo',
      supplied: 'provided',
    });
    expect(password).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Access Key' })
    );
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ initialValue: false, message: 'Active' })
    );
    expect(text).toHaveBeenCalledTimes(2);
    expect(input).toEqual({ supplied: 'provided' });
  });

  test('a cancelled first prompt stops all further collection', async () => {
    const text = spyOn(clack, 'text').mockResolvedValue(Symbol('cancel'));
    await expect(
      resolveInputWithClack(missing, {}, present)
    ).rejects.toBeInstanceOf(CancelledError);
    expect(text).toHaveBeenCalledTimes(1);
  });

  test('non-interactive input reports every missing field and never reads stdin', async () => {
    const text = spyOn(clack, 'text').mockRejectedValue(
      new Error('unexpected prompt')
    );
    for (const opts of [{ isTTY: false }, { isTTY: true, noInput: true }]) {
      await expect(
        resolveInputWithClack(missing, {}, opts)
      ).rejects.toMatchObject({
        category: 'validation',
        context: { missing: ['count', 'name'] },
      });
      const provided = { count: 0, name: 'request' };
      expect(await resolveInputWithClack(missing, provided, opts)).toEqual(
        provided
      );
    }
    expect(text).not.toHaveBeenCalled();
  });

  test('JSON, quiet and no-input modes stay non-interactive on a terminal', async () => {
    const text = spyOn(clack, 'text').mockRejectedValue(
      new Error('unexpected prompt')
    );
    const add = trail('team.add', {
      implementation: (input) => Result.ok(input),
      input: z.object({ name: z.string() }),
      intent: 'write',
    });
    const [cmd] = deriveCliCommands(topo('teams', { add }), {
      presets: [outputModePreset()],
      resolveInput: (fields, provided, options) =>
        resolveInputWithClack(fields, provided, { ...options, isTTY: true }),
    }).unwrap();
    if (!cmd) {
      throw new Error('Expected team.add');
    }
    for (const flags of [
      { json: true },
      { jsonl: true },
      { output: 'json' },
      { quiet: true },
      { 'no-input': true },
      { noInput: true },
    ]) {
      const result = await cmd.execute({}, flags);
      expect(result.isErr() && result.error).toBeInstanceOf(ValidationError);
      expect(result.isErr() && result.error).toMatchObject({
        context: { missing: ['name'] },
      });
    }
    expect(text).not.toHaveBeenCalled();
  });

  test('historical input resolution uses the selected version schema', async () => {
    const versioned = trail('versioned.greet', {
      implementation: (input: { name: string }) =>
        Result.ok({ message: `Hello, ${input.name}!` }),
      input: z.object({ name: z.string() }),
      output: z.object({ message: z.string() }),
      version: 3,
      versions: {
        2: {
          input: z.object({ firstName: z.string() }),
          output: z.object({ message: z.string() }),
          transpose: {
            input: ({ input }) => ({ name: input.firstName }),
            output: ({ output }) => output,
          },
        },
      },
    });
    const [cmd] = deriveCliCommands(topo('versioned', { versioned }), {
      resolveInput: (fields, provided, options) =>
        resolveInputWithClack(fields, provided, { ...options, isTTY: true }),
    }).unwrap();
    if (cmd === undefined) {
      throw new Error('Expected versioned.greet command');
    }

    const result = await cmd.execute(
      {},
      {
        inputJson: '{"firstName":"Ada"}',
        noInput: true,
        trailVersion: '2',
      }
    );

    expect(result.isOk()).toBe(true);
    expect(result.isOk() && result.value).toEqual({ message: 'Hello, Ada!' });

    const text = spyOn(clack, 'text').mockResolvedValue('Grace');
    const prompted = await cmd.execute(
      {},
      { inputJson: '{}', trailVersion: '2' }
    );

    expect(prompted.isOk()).toBe(true);
    expect(prompted.isOk() && prompted.value).toEqual({
      message: 'Hello, Grace!',
    });
    expect(text).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'First Name' })
    );
  });
});
