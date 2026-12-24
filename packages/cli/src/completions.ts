import {
  buildCommandTree,
  consumesValue,
  continuesVariadicValue,
  isBoundedMultiselect,
  matchFlag,
  visibleFlags,
} from './argv.js';
import type { CliCommand, CliFlag } from './command.js';
import { renderCompletionScript } from './completion-script.js';
import type { CompletionShell } from './completion-script.js';
import { toKebab } from './flags.js';

type Node = ReturnType<typeof buildCommandTree>;

const flagNames = (flag: CliFlag): string[] => [
  `--${flag.name}`,
  ...(flag.short ? [`-${flag.short}`] : []),
  ...(flag.type === 'boolean' && flag.role !== 'prompt-control'
    ? [`--no-${flag.name}`]
    : []),
  ...(flag.valueAliases ?? []).map((alias) => `--${alias.name}`),
];

const matching = (values: readonly string[], prefix: string): string[] =>
  [...new Set(values)]
    .filter((value) => value.startsWith(prefix) && !/[\r\n]/u.test(value))
    .toSorted();

const suggestValue = (flag: CliFlag, prefix: string): string[] =>
  matching(flag.choices ?? [], prefix);

const suggestFlag = (flags: readonly CliFlag[], prefix: string): string[] => {
  const inline = matchFlag(flags, prefix);
  const separator = prefix.indexOf('=');
  if (inline?.inlineValue && separator > 0) {
    const key = prefix.slice(0, separator + 1);
    return suggestValue(inline.flag, prefix.slice(separator + 1)).map(
      (choice) => key + choice
    );
  }
  return matching(flags.flatMap(flagNames), prefix);
};

const remainingValues = (
  argv: readonly string[],
  start: number,
  match: NonNullable<ReturnType<typeof matchFlag>>,
  node: Node,
  flags: readonly CliFlag[]
) => {
  const { flag, inlineValue } = match;
  let index = start;
  if (isBoundedMultiselect(flag)) {
    // The first value may shadow a child. Later values must leave an
    // identically named child available, as in normalizeCliArgv.
    const choices = flag.choices ?? [];
    while (index + 1 < argv.length - 1) {
      const next = argv[index + 1];
      if (
        next === undefined ||
        node.children.has(next) ||
        !choices.includes(next)
      ) {
        break;
      }
      index += 1;
    }
    return { choices, index };
  } else if (flag.variadic && !inlineValue) {
    while (
      index + 1 < argv.length - 1 &&
      continuesVariadicValue(flag, argv[index + 1], flags)
    ) {
      index += 1;
    }
  }
  return { choices: [], index };
};

const suggest = (root: Node, argv: readonly string[]): string[] => {
  const prefix = argv.at(-1) ?? '';
  let node = root;
  let positional = 0;
  let extraChoices: readonly string[] = [];
  for (let index = 0; index < argv.length - 1; index += 1) {
    const token = argv[index];
    if (token === undefined || token === '--') {
      return [];
    }
    const flags = visibleFlags(node);
    const match = matchFlag(flags, token);
    extraChoices = [];
    if (!match) {
      const next = node.children.get(token);
      if (next) {
        node = next;
        positional = 0;
      } else if (!token.startsWith('-')) {
        if (!node.command) {
          return [];
        }
        positional += 1;
      }
      continue;
    }

    const { flag, inlineValue } = match;
    if (!inlineValue && consumesValue(flag, argv[index + 1], flags)) {
      if (index + 1 === argv.length - 1) {
        return suggestValue(flag, prefix);
      }
      index += 1;
    }
    const rest = remainingValues(argv, index, match, node, flags);
    ({ index } = rest);
    extraChoices = rest.choices;
  }
  const flags = visibleFlags(node);
  if (prefix.startsWith('-')) {
    return suggestFlag(flags, prefix);
  }
  const arg = node.command?.args[positional];
  const choices =
    arg === undefined
      ? undefined
      : flags.find((flag) => flag.name === toKebab(arg.name))?.choices;
  return matching(
    [...node.children.keys(), ...extraChoices, ...(choices ?? [])],
    prefix
  );
};

/**
 * Render shell delegates and complete their token arrays from the same command model.
 * The final token is the current prefix, including an empty token after a space.
 * Suggestions never invoke a trail.
 *
 * @example
 * ```ts
 * import { deriveCliCommands, deriveCliCompletions } from '@ontrails/cli';
 * const model = deriveCliCompletions(deriveCliCommands(graph).unwrap(), 'myapp');
 * const script = model.render('zsh').unwrap();
 * const candidates = model.suggest(['work', 'li']);
 * ```
 */
export const deriveCliCompletions = (
  commands: readonly CliCommand[],
  binName: string
) => {
  const root = buildCommandTree(commands);
  return {
    render: (shell: CompletionShell) => renderCompletionScript(shell, binName),
    suggest: (argv: readonly string[]) => suggest(root, argv),
  };
};
