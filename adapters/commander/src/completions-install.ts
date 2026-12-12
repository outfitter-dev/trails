/** Install shell completion scripts through a Commander CLI. */

import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from 'node:path';
import { env } from 'node:process';

import { renderCompletionScript } from '@ontrails/cli';
import type { CompletionShell } from '@ontrails/cli';
import { Result, ValidationError } from '@ontrails/core';
import type { Command } from 'commander';
import { builtinOutput } from './builtin-output.js';

const SHELLS = new Set<CompletionShell>(['bash', 'fish', 'zsh']);

export interface CompletionsInstallOptions {
  readonly binName: string;
  readonly homeDir?: string | undefined;
  readonly shell?: string | undefined;
  readonly shellEnv?: string | undefined;
}

export interface CompletionsInstallResult {
  readonly created: boolean;
  readonly message: string;
  readonly path: string;
  readonly shell: CompletionShell;
}

const isCompletionShell = (value: string): value is CompletionShell =>
  SHELLS.has(value as CompletionShell);

const detectShellFromEnv = (shellEnv: string): CompletionShell | null => {
  if (shellEnv.length === 0) {
    return null;
  }
  const slashIndex = shellEnv.lastIndexOf('/');
  const base = slashIndex === -1 ? shellEnv : shellEnv.slice(slashIndex + 1);
  return isCompletionShell(base) ? base : null;
};

const unsupportedShellMessage =
  'Could not detect shell from $SHELL. Pass --shell with one of: bash, zsh, fish.';

const resolveTargetShell = (input: {
  readonly shell?: string | undefined;
  readonly shellEnv?: string | undefined;
}): Result<CompletionShell, ValidationError> => {
  if (input.shell !== undefined) {
    if (isCompletionShell(input.shell)) {
      return Result.ok(input.shell);
    }
    return Result.err(
      new ValidationError(
        `Unsupported shell "${input.shell}". Pass one of: bash, zsh, fish.`
      )
    );
  }
  const envValue = input.shellEnv ?? env['SHELL'] ?? '';
  const detected = detectShellFromEnv(envValue);
  return detected === null
    ? Result.err(new ValidationError(unsupportedShellMessage))
    : Result.ok(detected);
};

const installPath = (shell: CompletionShell, binName: string): string => {
  if (shell === 'bash') {
    return join('.local', 'share', 'bash-completion', 'completions', binName);
  }
  if (shell === 'fish') {
    return join('.config', 'fish', 'completions', `${binName}.fish`);
  }
  return join('.local', 'share', 'zsh', 'site-functions', `_${binName}`);
};

const isMissing = (error: unknown): boolean =>
  error instanceof Error &&
  'code' in error &&
  (error as NodeJS.ErrnoException).code === 'ENOENT';

const ensureDirectory = async (
  home: string,
  targetDir: string
): Promise<void> => {
  const relativeDir = relative(home, targetDir);
  let current = home;

  for (const segment of relativeDir.split(/[\\/]/u).filter(Boolean)) {
    current = join(current, segment);
    try {
      await mkdir(current);
    } catch (error) {
      if (
        !(error instanceof Error && 'code' in error && error.code === 'EEXIST')
      ) {
        throw error;
      }
      // A concurrent installer may have created this component. Verify it
      // before descending, just as for a pre-existing directory.
      const stats = await lstat(current);
      if (!stats.isDirectory() || stats.isSymbolicLink()) {
        throw new Error(
          `Completion install directory is not a directory: ${current}`,
          { cause: error }
        );
      }
    }
  }
};

const existingFileMode = async (
  path: string
): Promise<{ readonly existed: boolean; readonly mode: number }> => {
  try {
    const stats = await lstat(path);
    if (!stats.isFile() || stats.isSymbolicLink()) {
      throw new Error(
        `Refusing to replace non-regular completion file: ${path}`
      );
    }
    return { existed: true, mode: stats.mode % 0o1000 };
  } catch (error) {
    if (isMissing(error)) {
      return { existed: false, mode: 0o644 };
    }
    throw error;
  }
};

const writeAtomically = async (
  path: string,
  contents: string
): Promise<boolean> => {
  const targetDir = dirname(path);
  const initial = await existingFileMode(path);
  const tempPath = join(
    targetDir,
    `.${basename(path)}.${process.pid}.${randomUUID()}.tmp`
  );
  let tempExists = false;

  try {
    const temp = await open(tempPath, 'wx', initial.mode);
    tempExists = true;
    try {
      await temp.writeFile(contents, 'utf8');
      await temp.sync();
    } finally {
      await temp.close();
    }

    // Check again immediately before replacement so a destination changed by
    // another process is never knowingly treated as a regular file.
    const current = await existingFileMode(path);
    if (current.existed !== initial.existed) {
      throw new Error(`Completion install destination changed: ${path}`);
    }
    await rename(tempPath, path);
    tempExists = false;
    return !initial.existed;
  } finally {
    if (tempExists) {
      await unlink(tempPath).catch(() => null);
    }
  }
};

/**
 * Install a completion script using injectable environment defaults.
 *
 * @example
 * ```ts
 * await runCompletionsInstall({ binName: 'myapp', shell: 'zsh' });
 * ```
 */
export const runCompletionsInstall = async (
  options: CompletionsInstallOptions
): Promise<Result<CompletionsInstallResult, Error>> => {
  const shellResult = resolveTargetShell(options);
  if (shellResult.isErr()) {
    return shellResult;
  }

  const shell = shellResult.value;
  const scriptResult = renderCompletionScript(shell, options.binName);
  if (scriptResult.isErr()) {
    return scriptResult;
  }

  const home = resolve(options.homeDir ?? homedir());
  const path = resolve(home, installPath(shell, options.binName));
  const relativePath = relative(home, path);
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    return Result.err(
      new ValidationError(
        'Completion install path must remain inside the home directory'
      )
    );
  }

  try {
    await ensureDirectory(home, dirname(path));
    const created = await writeAtomically(path, scriptResult.value);
    return Result.ok({
      created,
      message: created
        ? `Installed ${shell} completions to ${path}. Run \`exec $SHELL\` or restart your shell to activate.`
        : `Updated ${shell} completions at ${path}.`,
      path,
      shell,
    });
  } catch (error) {
    return Result.err(
      error instanceof Error ? error : new Error(String(error))
    );
  }
};

/**
 * Attach the completion installer beneath an existing `completions` command.
 *
 * @example
 * ```ts
 * const completions = program.command('completions');
 * attachCompletionsInstallCommand(completions, 'myapp');
 * ```
 */
export const attachCompletionsInstallCommand = (
  parent: Command,
  binName: string
): void => {
  parent
    .command('install')
    .description(`Install a shell completion script for the ${binName} CLI`)
    .option(
      '-s, --shell <shell>',
      'Target shell; auto-detected from $SHELL when omitted.'
    )
    .action(async function installCompletions(
      this: Command,
      flags: { readonly shell?: string | undefined }
    ) {
      // Commander can store --shell on the executable parent during parsing.
      const parentShell = parent.getOptionValue('shell');
      const result = await runCompletionsInstall({
        binName,
        shell:
          flags.shell ??
          (typeof parentShell === 'string' ? parentShell : undefined),
      });
      const output = builtinOutput(this);
      if (result.isErr()) {
        output.fail(result.error);
        return;
      }
      output.writeOut(`${result.value.message}\n`);
    });
};
