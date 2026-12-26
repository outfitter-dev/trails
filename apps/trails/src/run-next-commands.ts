/**
 * Offers to run the commands that `create` and `add.deploy` suggest.
 *
 * The trails return the commands as data. Running one is the job of the CLI
 * surface, and only when a person is there to agree to each.
 */

import { spawn } from 'node:child_process';
import { once } from 'node:events';

import * as clack from '@clack/prompts';
import {
  deriveOutputMode,
  isInputPromptDisabled,
  isInteractive,
} from '@ontrails/cli';
import type { ActionResultContext } from '@ontrails/cli';
import { z } from 'zod';

import {
  formatNextCommand,
  nextCommandSchema,
} from './trails/next-commands.js';
import type { NextCommand } from './trails/next-commands.js';

/** How a command is offered and run; injectable for tests. */
export interface NextCommandDeps {
  readonly canPrompt: () => boolean;
  /** Resolves to `undefined` when the person cancels. */
  readonly confirm: (
    message: string,
    initialValue: boolean
  ) => Promise<boolean | undefined>;
  /** Resolves to whether the command succeeded. */
  readonly runCommand: (next: NextCommand) => Promise<boolean>;
  readonly say: (message: string) => void;
}

const defaultDeps: NextCommandDeps = {
  canPrompt: () => !process.env['CI'] && isInteractive(),
  confirm: async (message, initialValue) => {
    const answer = await clack.confirm({ initialValue, message });
    return clack.isCancel(answer) ? undefined : answer;
  },
  runCommand: async ({ command, cwd }) => {
    const child = spawn(command, { cwd, shell: true, stdio: 'inherit' });
    try {
      const [exitCode] = await once(child, 'close');
      return exitCode === 0;
    } catch {
      return false;
    }
  },
  say: (message) => {
    process.stderr.write(`${message}\n`);
  },
};

const offeringTrails = new Set(['add.deploy', 'create']);

const offeredResultSchema = z.object({
  dryRun: z.boolean().optional(),
  nextCommands: z.array(nextCommandSchema),
  status: z.string().optional(),
});

/** Commands worth offering: not after a dry run or a run that changed nothing. */
const readOfferedCommands = (
  ctx: ActionResultContext
): readonly NextCommand[] => {
  if (!offeringTrails.has(ctx.trail.id) || ctx.result.isErr()) {
    return [];
  }
  const parsed = offeredResultSchema.safeParse(ctx.result.value);
  if (!parsed.success) {
    return [];
  }
  const { dryRun, nextCommands, status } = parsed.data;
  return dryRun === true || status === 'planned' || status === 'unchanged'
    ? []
    : nextCommands;
};

/**
 * Offer each command in turn. The first one that is declined or fails ends the
 * offer, because the later ones need it.
 */
export const offerNextCommands = async (
  ctx: ActionResultContext,
  deps: NextCommandDeps = defaultDeps
): Promise<void> => {
  const commands = readOfferedCommands(ctx);
  if (
    commands.length === 0 ||
    ctx.flags['dryRun'] === true ||
    ctx.flags['dry-run'] === true ||
    ctx.flags['quiet'] === true ||
    deriveOutputMode(ctx.flags, ctx.topoName).mode !== 'text' ||
    isInputPromptDisabled(ctx.flags, ctx.topoName) ||
    !deps.canPrompt()
  ) {
    return;
  }
  for (const next of commands) {
    const shown = formatNextCommand(next, process.cwd());
    const isAccepted = await deps.confirm(
      `${next.reason}? Runs: ${shown}`,
      !next.needsPerson
    );
    if (isAccepted !== true) {
      deps.say('Stopped here. Run the rest yourself when you are ready.');
      return;
    }
    if (!(await deps.runCommand(next))) {
      deps.say(`That command failed: ${shown}`);
      process.exitCode = 1;
      return;
    }
  }
  // An earlier `handoff` set a failure that these commands have now settled.
  process.exitCode = 0;
};
