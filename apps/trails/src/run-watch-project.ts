import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isAbsolute, join, resolve } from 'node:path';

import { deriveOutputMode } from '@ontrails/cli';
import type { WatchCommand } from '@ontrails/commander';
import { ValidationError } from '@ontrails/core';
import { deriveTopoGraph } from '@ontrails/topography';

import { hashTopoGraphEntry, runWatchLoop } from './run-watch.js';
import { tryLoadFreshAppLease } from './trails/load-app.js';
import { assertConfiguredAppBinding } from './trails/project-context.js';
import { resolveRunTargetProject } from './trails/run.js';

export interface WatchRunTarget {
  readonly app?: string | undefined;
  readonly id: string;
  readonly module?: string | undefined;
  readonly rootDir?: string | undefined;
}

export const readWatchTopoGraphEntryHash = async (
  target: WatchRunTarget,
  cwd: string = process.cwd()
): Promise<string | null> => {
  const targetResult = await resolveRunTargetProject(target, target.id, {
    cwd,
  });
  if (targetResult.isErr()) {
    throw targetResult.error;
  }
  const leaseResult = await tryLoadFreshAppLease(
    targetResult.value.modulePath,
    targetResult.value.rootDir
  );
  if (leaseResult.isErr()) {
    throw leaseResult.error;
  }
  const lease = leaseResult.value;
  try {
    const binding = assertConfiguredAppBinding(
      targetResult.value.context,
      lease.app.name
    );
    if (binding.isErr()) {
      throw binding.error;
    }
    const topoGraph = deriveTopoGraph(lease.app);
    const entry = topoGraph.entries.find(
      (candidate) => candidate.kind === 'trail' && candidate.id === target.id
    );
    return entry === undefined ? null : hashTopoGraphEntry(entry);
  } finally {
    lease.release();
  }
};

/**
 * Resolve the directory whose source-file events wake the `--watch` loop.
 * Reruns still depend on the resolved TopoGraph entry hash; this path is
 * only the cheap filesystem event source.
 */
const toWatchSourcePath = (rootDir: string, modulePath: string): string => {
  if (modulePath.startsWith('file:')) {
    return fileURLToPath(modulePath);
  }
  return isAbsolute(modulePath) ? modulePath : resolve(rootDir, modulePath);
};

const resolveWatchDirectorySourcePath = async (
  target: WatchRunTarget
): Promise<string> => {
  const targetResult = await resolveRunTargetProject(target, target.id, {
    cwd: process.cwd(),
  });
  if (targetResult.isOk()) {
    return toWatchSourcePath(
      targetResult.value.rootDir,
      targetResult.value.modulePath
    );
  }
  const cwd = process.cwd();
  const srcDir = join(cwd, 'src');
  if (existsSync(srcDir)) {
    return join(srcDir, 'app.ts');
  }
  return join(cwd, 'app.ts');
};

const stringValue = (value: unknown) =>
  typeof value === 'string' ? value : undefined;

export const watchRunCommand: WatchCommand = async ({
  args,
  command,
  execute,
  flags,
}) => {
  const id = stringValue(flags['id'] ?? args['id']);
  if (
    !id ||
    !['run', 'run.example', 'run.examples'].includes(command.trail.id)
  ) {
    throw new ValidationError('Use --watch with trails run and a trail ID.');
  }
  const target = {
    app: stringValue(flags['app']),
    id,
    module: stringValue(flags['module']),
    rootDir: stringValue(flags['rootDir']),
  };
  const { mode } = deriveOutputMode(flags, 'trails');
  process.exitCode = await runWatchLoop({
    clearScreen:
      process.stdout.isTTY === true &&
      mode === 'text' &&
      flags['quiet'] !== true,
    readTopoGraphEntryHash: () => readWatchTopoGraphEntryHash(target),
    run: execute,
    sourcePath: await resolveWatchDirectorySourcePath(target),
  });
};
