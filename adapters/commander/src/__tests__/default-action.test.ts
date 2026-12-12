import { describe, expect, test } from 'bun:test';

import { Result, trail, topo } from '@ontrails/core';
import type { Command, CommanderError } from 'commander';
import { z } from 'zod';

import { createProgram, surface } from '../surface.js';
import type { CreateProgramOptions, DefaultActionContext } from '../index.js';

const makeApp = () => {
  const ping = trail('ping', {
    implementation: () => Result.ok('pong'),
    input: z.object({}),
  });
  return topo('default-action-app', { ping });
};

const configureCapturedOutput = (program: Command, output: string[]): void => {
  program.configureOutput({
    writeErr: (value) => output.push(value),
    writeOut: (value) => output.push(value),
  });
  for (const child of program.commands) {
    configureCapturedOutput(child, output);
  }
};

const overrideExit = (command: Command): void => {
  command.exitOverride();
  for (const child of command.commands) {
    overrideExit(child);
  }
};

const parseError = async (
  program: Command,
  argv: readonly string[]
): Promise<CommanderError> => {
  overrideExit(program);
  try {
    await program.parseAsync(argv, { from: 'user' });
  } catch (error) {
    return error as CommanderError;
  }
  throw new Error('Expected Commander to reject argv');
};

const parseSyncError = (
  program: Command,
  argv: readonly string[]
): CommanderError => {
  overrideExit(program);
  try {
    program.parse(argv, { from: 'user' });
  } catch (error) {
    return error as CommanderError;
  }
  throw new Error('Expected Commander to reject argv synchronously');
};

describe('declarative default action', () => {
  test('createProgram invokes it only for a bare root invocation', async () => {
    const calls: DefaultActionContext[] = [];
    const program = createProgram(makeApp(), {
      defaultAction: {
        action: (context) => {
          calls.push(context);
        },
      },
      onResult: async () => {},
    });

    await program.parseAsync([], { from: 'user' });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.program).toBe(program);
    expect(calls[0]?.isInteractive).toBe(
      process.stdin.isTTY === true && process.stdout.isTTY === true
    );

    await program.parseAsync(['ping'], { from: 'user' });
    expect(calls).toHaveLength(1);
  });

  test('surface forwards the default action through its public bootstrap', async () => {
    const originalArgv = process.argv;
    let calls = 0;
    process.argv = [originalArgv[0] ?? 'bun', 'default-action-app'];
    try {
      const result = await surface(makeApp(), {
        defaultAction: {
          action: () => {
            calls += 1;
          },
        },
      });
      expect(result.exitCode).toBe(0);
    } finally {
      process.argv = originalArgv;
    }
    expect(calls).toBe(1);
  });

  test('TTY-only actions print root help instead of running non-interactively', async () => {
    const output: string[] = [];
    let calls = 0;
    const program = createProgram(makeApp(), {
      defaultAction: {
        action: () => {
          calls += 1;
        },
        ttyOnly: true,
      },
    });
    configureCapturedOutput(program, output);

    await program.parseAsync([], { from: 'user' });

    expect(calls).toBe(0);
    const normalHelp = createProgram(makeApp()).helpInformation();
    expect(output.join('')).toBe(normalHelp);
    expect(program.helpInformation()).toBe(normalHelp);
    expect(process.exitCode).not.toBe(1);
  });

  test('TTY-only actions run when both standard streams are interactive', async () => {
    const stdinDescriptor = Object.getOwnPropertyDescriptor(
      process.stdin,
      'isTTY'
    );
    const stdoutDescriptor = Object.getOwnPropertyDescriptor(
      process.stdout,
      'isTTY'
    );
    let calls = 0;
    Object.defineProperty(process.stdin, 'isTTY', {
      configurable: true,
      value: true,
    });
    Object.defineProperty(process.stdout, 'isTTY', {
      configurable: true,
      value: true,
    });
    try {
      const program = createProgram(makeApp(), {
        defaultAction: {
          action: ({ isInteractive }) => {
            expect(isInteractive).toBe(true);
            calls += 1;
          },
          ttyOnly: true,
        },
      });
      await program.parseAsync([], { from: 'user' });
    } finally {
      if (stdinDescriptor === undefined) {
        delete (process.stdin as NodeJS.ReadStream & { isTTY?: boolean }).isTTY;
      } else {
        Object.defineProperty(process.stdin, 'isTTY', stdinDescriptor);
      }
      if (stdoutDescriptor === undefined) {
        delete (process.stdout as NodeJS.WriteStream & { isTTY?: boolean })
          .isTTY;
      } else {
        Object.defineProperty(process.stdout, 'isTTY', stdoutDescriptor);
      }
    }
    expect(calls).toBe(1);
  });

  test('root options remain available to the default action', async () => {
    let profile: unknown;
    const options = {
      configureProgram: (program) => {
        program.option('--profile <name>', 'Active profile');
      },
      defaultAction: {
        action: ({ program }) => {
          const { profile: parsedProfile } = program.opts();
          profile = parsedProfile;
        },
      },
    } satisfies CreateProgramOptions;
    const program = createProgram(makeApp(), options);

    await program.parseAsync(['--profile', 'dev'], { from: 'user' });

    expect(profile).toBe('dev');
  });

  test('parse throws unknown-command errors synchronously', () => {
    const output: string[] = [];
    const program = createProgram(makeApp(), {
      defaultAction: { action: async () => {} },
    });
    configureCapturedOutput(program, output);

    const error = parseSyncError(program, ['pnig']);

    expect(error.code).toBe('commander.unknownCommand');
  });

  test('preserves unknown-command precedence when a typo is followed by an unknown option', async () => {
    const output: string[] = [];
    const program = createProgram(makeApp(), {
      defaultAction: { action: () => {} },
    });
    configureCapturedOutput(program, output);

    const error = await parseError(program, ['pnig', '--count', '2']);

    expect(error.code).toBe('commander.unknownCommand');
    expect(output.join('')).toContain("unknown command 'pnig'");
    expect(output.join('')).toContain('Did you mean ping?');
  });

  test('preserves help disabled by configureProgram', async () => {
    const output: string[] = [];
    const program = createProgram(makeApp(), {
      configureProgram: (configuredProgram) => {
        configuredProgram.helpCommand(false);
      },
      defaultAction: { action: () => {} },
    });
    configureCapturedOutput(program, output);

    const error = await parseError(program, ['help']);

    expect(error.code).toBe('commander.unknownCommand');
  });

  test('preserves help disabled by extendProgram', async () => {
    const output: string[] = [];
    const program = createProgram(makeApp(), {
      defaultAction: { action: () => {} },
      extendProgram: (extendedProgram) => {
        extendedProgram.helpCommand(false);
      },
    });
    configureCapturedOutput(program, output);

    const error = await parseError(program, ['help']);

    expect(error.code).toBe('commander.unknownCommand');
  });

  test('preserves a custom help command', async () => {
    const output: string[] = [];
    const program = createProgram(makeApp(), {
      configureProgram: (configuredProgram) => {
        configuredProgram.helpCommand('assist [command]');
      },
      defaultAction: { action: () => {} },
    });
    configureCapturedOutput(program, output);
    overrideExit(program);

    await expect(
      program.parseAsync(['assist'], { from: 'user' })
    ).rejects.toMatchObject({ exitCode: 0 });
    expect(output.join('')).toContain('assist [command]');
    expect(output.join('')).toBe(program.helpInformation());
  });

  test('preserves help, version, unknown-command, and invalid-option exits', async () => {
    const cases = [
      ['--help'],
      ['--version'],
      ['help'],
      ['pnig'],
      ['pnig', '--count', '2'],
      ['--wat'],
      ['--', 'pnig'],
      ['ping', 'extra'],
    ] as const;

    for (const argv of cases) {
      const baselineOutput: string[] = [];
      const baseline = createProgram(makeApp(), { version: '1.2.3' });
      configureCapturedOutput(baseline, baselineOutput);
      const baselineError = await parseError(baseline, argv);

      const output: string[] = [];
      let calls = 0;
      const withDefault = createProgram(makeApp(), {
        defaultAction: {
          action: () => {
            calls += 1;
          },
        },
        version: '1.2.3',
      });
      configureCapturedOutput(withDefault, output);
      const error = await parseError(withDefault, argv);

      expect(error.code).toBe(baselineError.code);
      expect(error.exitCode).toBe(baselineError.exitCode);
      expect(error.message).toBe(baselineError.message);
      expect(output).toEqual(baselineOutput);
      expect(calls).toBe(0);
    }
  });
});
