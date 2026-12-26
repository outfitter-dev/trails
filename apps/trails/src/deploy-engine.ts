/**
 * The `deploy.engine` resource: the one place that runs a deploy provider's
 * command-line tool.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import {
  CancelledError,
  ConflictError,
  resource,
  Result,
} from '@ontrails/core';

export interface DeployEngineCommand {
  readonly args: readonly string[];
  readonly cwd: string;
  /** Path that `locate` returned. */
  readonly program: string;
  readonly abortSignal?: AbortSignal | undefined;
  /** Set to false when the command must not read what the person types. */
  readonly interactive?: boolean | undefined;
}

export interface DeployEngine {
  /**
   * Find an installed program under one of the roots. Global installs are not
   * used, so the app decides the version.
   */
  readonly locate: (
    bin: string,
    roots: readonly string[]
  ) => string | undefined;
  /** Run a command to completion. Any exit code but 0 is an error. */
  readonly execute: (
    command: DeployEngineCommand
  ) => Promise<Result<void, Error>>;
}

const STDERR_FD = 2;

const locate: DeployEngine['locate'] = (bin, roots) =>
  roots
    .map((root) => join(root, 'node_modules', '.bin', bin))
    .find((path) => existsSync(path));

const isAborted = (abortSignal: AbortSignal | undefined): boolean =>
  abortSignal?.aborted === true;

// A failure is a ConflictError, not an InternalError, whose message surfaces hide.
const execute: DeployEngine['execute'] = async ({
  abortSignal,
  args,
  cwd,
  interactive = true,
  program,
}) => {
  const label = args.join(' ');
  const cancelled = (): Result<never, Error> =>
    Result.err(new CancelledError(`"${label}" was cancelled.`));
  if (isAborted(abortSignal)) {
    return cancelled();
  }
  try {
    const child = Bun.spawn([program, ...args], {
      cwd,
      ...(abortSignal === undefined ? {} : { signal: abortSignal }),
      stderr: 'inherit',
      // The person may have to answer a question.
      stdin: interactive ? 'inherit' : 'ignore',
      // Standard output belongs to the result of the trail.
      stdout: STDERR_FD,
    });
    const exitCode = await child.exited;
    // A command that finished did its work, even when the cancel came with it.
    if (exitCode === 0) {
      return Result.ok();
    }
    return isAborted(abortSignal)
      ? cancelled()
      : Result.err(
          new ConflictError(
            `"${label}" failed with exit code ${exitCode}. Its output says why.`,
            { context: { args, exitCode, program } }
          )
        );
  } catch (error) {
    return Result.err(
      new ConflictError(`Cannot start "${program}".`, {
        cause: error instanceof Error ? error : new Error(String(error)),
      })
    );
  }
};

export const deployEngine = resource('deploy.engine', {
  create: () => Result.ok<DeployEngine>({ execute, locate }),
  description: "Runs a deploy provider's command-line tool",
  dryRun: () =>
    Result.ok({
      instance: { execute: () => Promise.resolve(Result.ok()), locate },
    }),
  mock: (): DeployEngine => ({
    execute: () => Promise.resolve(Result.ok()),
    locate: (bin) => bin,
  }),
});
