import type { Command } from 'commander';

/** Make every command throw instead of exiting the test process. */
export const overrideExit = (command: Command): void => {
  command.exitOverride();
  for (const child of command.commands) {
    overrideExit(child);
  }
};
