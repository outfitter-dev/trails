import { deriveOutputMode } from '@ontrails/cli';
import type { CliCommand } from '@ontrails/cli';
import {
  CancelledError,
  ValidationError,
  renderPublicSurfaceError,
  withTraceCapture,
} from '@ontrails/core';
import type { ProgressCallback, Result } from '@ontrails/core';
import { createMemorySink, renderTraceTree } from '@ontrails/observability';
import type { MemoryTraceSink } from '@ontrails/observability';

/** One parsed invocation. Call execute once initially and again for each change. */
export interface WatchTarget {
  readonly command: CliCommand;
  readonly args: Readonly<Record<string, unknown>>;
  readonly flags: Readonly<Record<string, unknown>>;
  readonly execute: () => Promise<void>;
}

/** Own the change source and its disposal. */
export type WatchCommand = (target: WatchTarget) => Promise<void>;

interface Invocation extends Omit<WatchTarget, 'execute'> {
  readonly topoName: string;
  readonly userSuppliedFlagKeys: ReadonlySet<string>;
  readonly reportError: (error: unknown) => number;
}

const renderProgress: ProgressCallback = (event) => {
  let line = event.message;
  if (!line && event.current !== undefined) {
    line =
      event.total === undefined
        ? String(event.current)
        : `${event.current}/${event.total}`;
  }
  if (line) {
    process.stderr.write(`${line}\n`);
  }
};

const enabled = ({ command, flags }: Invocation, role: 'trace' | 'watch') =>
  flags[role] === true && command.flags.some((flag) => flag.role === role);

const executeOnce = async (invocation: Invocation) => {
  const { command, args, flags, topoName, userSuppliedFlagKeys } = invocation;
  const { mode } = deriveOutputMode(flags, topoName);
  const quiet = flags['quiet'] === true;
  const execute = (sink?: MemoryTraceSink) =>
    command.execute({ ...args }, { ...flags }, undefined, {
      defaultProgress: mode === 'text' && !quiet ? renderProgress : undefined,
      traceRecords: sink?.records,
      userSuppliedFlagKeys,
    });
  if (!enabled(invocation, 'trace')) {
    return execute();
  }

  const sink = createMemorySink();
  try {
    return await withTraceCapture(sink, () => execute(sink));
  } finally {
    if (sink.droppedCount) {
      process.stderr.write(
        `Trace dropped ${sink.droppedCount} earlier records.\n`
      );
    }
    const tree = renderTraceTree(sink.records());
    if (tree) {
      process.stderr.write(`${tree}\n`);
    }
  }
};

export const runCommand = async (
  invocation: Invocation,
  watch?: WatchCommand
) => {
  if (!enabled(invocation, 'watch')) {
    await executeOnce(invocation);
    return;
  }
  if (watch === undefined) {
    throw new ValidationError(
      'The --watch flag requires a watch callback on the CLI program.'
    );
  }

  const { args, command, flags } = invocation;
  let renderedCancellation: CancelledError | undefined;
  const execute = async () => {
    // A failed save must not end the watcher or poison the next run.
    process.exitCode = 0;
    let result: Result<unknown, Error>;
    try {
      result = await executeOnce(invocation);
    } catch (error) {
      process.exitCode = invocation.reportError(error);
      if (error instanceof CancelledError) {
        renderedCancellation = error;
        throw error;
      }
      return;
    }
    // Traced JSON renders errors and returns normally. The watch host still
    // needs cancellation to stop before installing or retaining a watcher.
    if (result.isErr() && result.error instanceof CancelledError) {
      process.exitCode = renderPublicSurfaceError('cli', result.error).code;
      renderedCancellation = result.error;
      throw result.error;
    }
  };
  try {
    await watch({ args, command, execute, flags });
  } catch (error) {
    // A host that forwards execute() must not print the envelope twice.
    if (renderedCancellation === undefined || error !== renderedCancellation) {
      throw error;
    }
  }
};
