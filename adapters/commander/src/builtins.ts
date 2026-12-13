import { deriveCliCompletions } from '@ontrails/cli';
import type { CliCommand, CompletionShell } from '@ontrails/cli';
import { ValidationError } from '@ontrails/core';
import type { Command } from 'commander';
import { builtinOutput } from './builtin-output.js';

import { attachCompletionsInstallCommand } from './completions-install.js';
import { attachSchemaCommand } from './schema-command.js';

export interface CommanderBuiltins {
  /** Expose the derived trail contracts through `schema [command...]`. */
  readonly schema?: boolean | undefined;
  /** Enable interactive shell suggestions, script rendering and explicit installation. */
  readonly completions?: boolean | undefined;
}

const findChild = (parent: Command, name: string) =>
  parent.commands.find(
    (command) => command.name() === name || command.aliases().includes(name)
  );

const ownsCanonical = (commands: readonly CliCommand[], id: string) =>
  commands.some(
    (command) => command.trail.id === id && command.path.join('.') === id
  );

const completionParent = (
  program: Command,
  commands: readonly CliCommand[]
) => {
  const parent = findChild(program, 'completions');
  if (!parent) {
    return;
  }
  // Apps with workspace-aware suggestions can own both rendering and lookup.
  // Never take over a partial route, an alias or a custom command.
  if (
    !ownsCanonical(commands, 'completions') ||
    !ownsCanonical(commands, 'completions.__complete') ||
    findChild(parent, 'install')
  ) {
    throw new ValidationError(
      'The built-in completions command conflicts with a registered route'
    );
  }
  return parent;
};

const shells: readonly CompletionShell[] = ['bash', 'fish', 'zsh'];

const commandRoutes = (command: CliCommand): readonly (readonly string[])[] =>
  command.routes?.map((route) => route.path) ?? [command.path];

const routeSuggestions = (
  commands: readonly CliCommand[],
  args: readonly string[]
): string[] => {
  const current = args.at(-1) ?? '';
  const parent = args.slice(0, -1);
  return [
    ...new Set(
      commands
        .flatMap(commandRoutes)
        .filter(
          (route) =>
            route.length > parent.length &&
            parent.every((segment, index) => route[index] === segment)
        )
        .map((route) => route[parent.length])
        .filter(
          (segment): segment is string =>
            segment !== undefined && segment.startsWith(current)
        )
    ),
  ].toSorted();
};

const builtInSuggestions = (
  args: readonly string[],
  commands: readonly CliCommand[],
  schema: boolean,
  suggest: (words: readonly string[]) => string[]
) => {
  const current = args.at(-1) ?? '';
  const [first] = args;
  if (args.length <= 1) {
    const roots = schema ? ['schema', 'completions'] : ['completions'];
    return [
      ...suggest(args),
      ...roots.filter((name) => name.startsWith(current)),
    ].toSorted();
  }
  if (first === 'schema' && schema) {
    return routeSuggestions(commands, args.slice(1));
  }
  if (first !== 'completions') {
    return suggest(args);
  }
  if (args.at(-2) === '--shell' || args.at(-2) === '-s') {
    return shells.filter((name) => name.startsWith(current));
  }
  if (current.startsWith('--shell=')) {
    const prefix = current.slice('--shell='.length);
    return shells
      .filter((name) => name.startsWith(prefix))
      .map((name) => `--shell=${name}`);
  }
  const choices =
    args.length === 2
      ? ['install', ...shells, '--shell', '-s']
      : ['--shell', '-s'];
  return choices.filter((name) => name.startsWith(current)).toSorted();
};

const createCompletionParent = (
  program: Command,
  commands: readonly CliCommand[],
  schema: boolean
): Command => {
  const model = () => deriveCliCompletions(commands, program.name());
  const parent = program
    .command('completions [shell]')
    .description('Print a shell completion script')
    .option('-s, --shell <shell>', 'Target shell (bash, zsh, fish)')
    .action((shell: string | undefined, flags: { shell?: string }) => {
      const name = shells.find(
        (candidate) => candidate === (flags.shell ?? shell)
      );
      const output = builtinOutput(program);
      if (!name) {
        output.fail(
          new ValidationError('Pass a supported shell (bash, zsh, fish).')
        );
        return;
      }
      const result = model().render(name);
      if (result.isErr()) {
        output.fail(result.error);
        return;
      }
      output.writeOut(result.value);
    });
  parent
    .command('__complete', { hidden: true })
    .option(
      '--args <word>',
      'One partial argument',
      (value: string, previous: string[]) => [...previous, value],
      []
    )
    .action((flags: { args: string[] }) => {
      const suggestions = builtInSuggestions(
        flags.args,
        commands,
        schema,
        model().suggest
      );
      if (suggestions.length) {
        builtinOutput(program).writeOut(`${suggestions.join('\n')}\n`);
      }
    });
  return parent;
};

export const attachBuiltins = (
  program: Command,
  commands: readonly CliCommand[],
  options: CommanderBuiltins
) => {
  if (options.schema && findChild(program, 'schema')) {
    throw new ValidationError(
      'The built-in schema command conflicts with a registered route'
    );
  }
  const existing = options.completions
    ? completionParent(program, commands)
    : undefined;
  if (options.schema) {
    attachSchemaCommand(program, commands);
  }
  if (options.completions) {
    const parent =
      existing ??
      createCompletionParent(program, commands, options.schema === true);
    attachCompletionsInstallCommand(parent, () => program.name());
  }
};
