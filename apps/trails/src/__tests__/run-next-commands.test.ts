import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import type { ActionResultContext } from '@ontrails/cli';
import { InternalError, Result } from '@ontrails/core';

import { app } from '../app.js';
import { offerNextCommands } from '../run-next-commands.js';
import type { NextCommandDeps } from '../run-next-commands.js';

const install = {
  command: 'bun install',
  cwd: '/apps/a',
  needsPerson: false,
  reason: 'Install the packages',
};
const signIn = {
  command: 'bunx cf auth login',
  cwd: '/apps/a',
  needsPerson: true,
  reason: 'Sign in',
};

const getTrail = (id: string) => {
  const found = app.get(id);
  if (found === undefined) {
    throw new Error(`No trail ${id}`);
  }
  return found;
};

const createContext = (
  value: Record<string, unknown>,
  overrides: Partial<ActionResultContext> = {}
): ActionResultContext => ({
  args: {},
  flags: {},
  input: {},
  result: Result.ok({ nextCommands: [install, signIn], ...value }),
  topoName: 'trails',
  trail: getTrail('create'),
  ...overrides,
});

interface Answers {
  readonly answers?: readonly (boolean | undefined)[];
  readonly canPrompt?: boolean;
  readonly succeeds?: boolean;
}

/** Deps that answer from a list and record what was asked and run. */
const createDeps = ({
  answers = [true, true],
  canPrompt = true,
  succeeds = true,
}: Answers = {}) => {
  const asked: { initialValue: boolean; message: string }[] = [];
  const ran: string[] = [];
  const said: string[] = [];
  const deps: NextCommandDeps = {
    canPrompt: () => canPrompt,
    confirm: (message, initialValue) => {
      asked.push({ initialValue, message });
      return Promise.resolve(answers[asked.length - 1]);
    },
    runCommand: ({ command }) => {
      ran.push(command);
      return Promise.resolve(succeeds);
    },
    say: (message) => {
      said.push(message);
    },
  };
  return { asked, deps, ran, said };
};

let exitCode: typeof process.exitCode;

beforeEach(() => {
  ({ exitCode } = process);
});

afterEach(() => {
  process.exitCode = exitCode ?? 0;
});

describe('offerNextCommands', () => {
  test('asks before each command and runs them in order', async () => {
    const { asked, deps, ran } = createDeps();

    await offerNextCommands(createContext({}), deps);

    expect(ran).toEqual(['bun install', 'bunx cf auth login']);
    expect(asked).toEqual([
      {
        initialValue: true,
        message: 'Install the packages? Runs: cd /apps/a && bun install',
      },
      {
        initialValue: false,
        message: 'Sign in? Runs: cd /apps/a && bunx cf auth login',
      },
    ]);
  });

  test.each([false, undefined])(
    'stops at the first command answered with %p',
    async (answer) => {
      const { asked, deps, ran, said } = createDeps({ answers: [answer] });

      await offerNextCommands(createContext({}), deps);

      expect(asked).toHaveLength(1);
      expect(ran).toEqual([]);
      expect(said).toEqual([expect.stringContaining('Stopped here')]);
    }
  );

  test('stops when a command fails, and fails the CLI', async () => {
    const { deps, ran } = createDeps({ succeeds: false });

    await offerNextCommands(createContext({}), deps);

    expect(ran).toEqual(['bun install']);
    expect(process.exitCode).toBe(1);
  });

  test('offers what add.deploy hands off', async () => {
    const { deps, ran } = createDeps();

    await offerNextCommands(
      createContext({ status: 'handoff' }, { trail: getTrail('add.deploy') }),
      deps
    );

    expect(ran).toHaveLength(2);
  });

  const silent: [string, ActionResultContext, Answers][] = [
    ['no person is there', createContext({}), { canPrompt: false }],
    ['the run was a dry run', createContext({ dryRun: true }), {}],
    [
      'a dry run handed off',
      createContext({ status: 'handoff' }, { flags: { dryRun: true } }),
      {},
    ],
    ['the run was planned', createContext({ status: 'planned' }), {}],
    ['nothing changed', createContext({ status: 'unchanged' }), {}],
    ['the output is JSON', createContext({}, { flags: { json: true } }), {}],
    ['the run is quiet', createContext({}, { flags: { quiet: true } }), {}],
    [
      'the trail failed',
      createContext({}, { result: Result.err(new InternalError('no')) }),
      {},
    ],
    [
      'another trail lists commands',
      createContext({}, { trail: getTrail('deploy') }),
      {},
    ],
  ];

  test.each(silent)('asks nothing when %s', async (_name, context, answers) => {
    const { asked, deps, ran } = createDeps(answers);

    await offerNextCommands(context, deps);

    expect(asked).toEqual([]);
    expect(ran).toEqual([]);
  });
});
