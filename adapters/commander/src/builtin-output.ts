import { renderPublicSurfaceError } from '@ontrails/core';
import type { Command } from 'commander';

/** Respect host output configuration and allow surface cleanup on failure. */
export const builtinOutput = (command: Command) => {
  const output = command.configureOutput();
  const writeOut =
    output.writeOut ??
    ((chunk: string) => {
      process.stdout.write(chunk);
    });
  const writeErr =
    output.writeErr ??
    ((chunk: string) => {
      process.stderr.write(chunk);
    });
  const outputError =
    output.outputError ??
    ((message: string, write: (chunk: string) => void) => write(message));
  return {
    fail(error: Error) {
      const rendering = renderPublicSurfaceError('cli', error);
      outputError(`Error: ${rendering.message}\n`, writeErr);
      process.exitCode = rendering.code;
    },
    writeErr,
    writeOut,
  };
};
