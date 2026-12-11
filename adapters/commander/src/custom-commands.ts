/**
 * Custom non-trail command registration and root `--help` grouping for
 * `@ontrails/commander`.
 */

import type { CliCommand } from '@ontrails/cli';
import { matchesTrailIdGlob, ValidationError } from '@ontrails/core';
import type { Command } from 'commander';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * Callback invoked when a declarative custom Commander command executes.
 *
 * @example
 * ```ts
 * import type { CustomCommandAction } from '@ontrails/commander';
 *
 * const action: CustomCommandAction = (target?: string) => {
 *   process.stdout.write(`Opening ${target ?? 'default'}\n`);
 * };
 * ```
 */
export type CustomCommandAction = (
  this: Command,
  ...args: never[]
) => void | Promise<void>;

/**
 * Declarative definition for a custom non-trail Commander command.
 *
 * @example
 * ```ts
 * import type { CustomCommandDefinition } from '@ontrails/commander';
 *
 * const tuiCommand: CustomCommandDefinition = {
 *   name: 'tui',
 *   aliases: ['ui'],
 *   description: 'Launch interactive terminal UI',
 *   helpGroup: 'Interactive:',
 *   action: () => {
 *     process.stdout.write('TUI started\n');
 *   },
 * };
 * ```
 */
export interface CustomCommandDefinition {
  /** Action handler invoked when the custom command executes. */
  readonly action?: CustomCommandAction | undefined;
  /** Additional command aliases recognized by Commander and argv normalization. */
  readonly aliases?: readonly string[] | undefined;
  /** Imperative hook to attach options, arguments, or subcommands on the command. */
  readonly configure?: ((command: Command) => void) | undefined;
  /** Command description displayed in `--help`. */
  readonly description?: string | undefined;
  /** Section heading used in grouped root `--help`. */
  readonly helpGroup?: string | undefined;
  /** Hide the command from `--help` while keeping it dispatchable. */
  readonly hidden?: boolean | undefined;
  /** Command name (may include Commander argument syntax such as `serve [port]`). */
  readonly name: string;
  /** Short summary displayed in the parent command's help listing. */
  readonly summary?: string | undefined;
}

/**
 * Custom non-trail command accepted by `CreateProgramOptions.commands` and
 * `ToCommanderOptions.commands`.
 */
export type CustomCommanderCommand = Command | CustomCommandDefinition;

/**
 * Context passed to `extendProgram` hooks after derived trail commands
 * and declarative custom commands are attached.
 */
export interface ExtendProgramContext {
  /** Derived framework-agnostic CLI commands for the topo. */
  readonly commands: readonly CliCommand[];
}

/**
 * Named section configuration for grouped root `--help` output.
 */
export interface HelpGroupConfig {
  /**
   * Top-level command names (or custom aliases) and/or trail IDs / globs
   * (`'auth.*'`) assigned to this section.
   */
  readonly commands?: readonly string[] | undefined;
  /** Section heading displayed in root `--help` (for example `'Interactive:'`). */
  readonly heading: string;
}

/**
 * Root `--help` grouping configuration.
 *
 * Accepts an ordered list of {@link HelpGroupConfig} sections or a record
 * mapping section headings to command names / trail globs (key order defines
 * explicit section order).
 */
export type HelpGroupsOption =
  | readonly HelpGroupConfig[]
  | Readonly<Record<string, readonly string[]>>;

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

interface NormalizedHelpGroup {
  readonly heading: string;
  readonly patterns: readonly string[];
}

export interface RootHelpGrouping {
  readonly groupOrder: readonly string[];
  readonly resolveGroup: (subcommand: Command) => string | undefined;
}

const commandRoutes = (command: CliCommand) =>
  command.routes ?? [
    {
      kind: 'canonical' as const,
      path: command.path,
      source: 'derived' as const,
      target: command.trail.id,
    },
  ];

const parseCommandNameAndArgs = (
  rawName: string
): { readonly commandName: string; readonly argSpec: string | undefined } => {
  const trimmed = rawName.trim();
  const match = /^(\S+)(?:\s+(.*))?$/.exec(trimmed);
  const commandName = match?.[1];
  if (!commandName) {
    throw new ValidationError('Custom command name cannot be empty');
  }
  const argSpec = match?.[2]?.trim();
  return {
    argSpec: argSpec && argSpec.length > 0 ? argSpec : undefined,
    commandName,
  };
};

const applyCustomAliases = (
  sub: Command,
  aliases: readonly string[] | undefined,
  commandName: string
): void => {
  if (!aliases || aliases.length === 0) {
    return;
  }
  const normalized: string[] = [];
  for (const alias of aliases) {
    const trimmed = alias.trim();
    if (trimmed.length === 0) {
      throw new ValidationError(
        `Custom command "${commandName}" cannot declare an empty alias`
      );
    }
    normalized.push(trimmed);
  }
  sub.aliases(normalized);
};

export const isCommanderCommand = (value: unknown): value is Command => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as {
    readonly aliases?: unknown;
    readonly helpGroup?: unknown;
    readonly name?: unknown;
  };
  return (
    typeof candidate.name === 'function' &&
    typeof candidate.aliases === 'function' &&
    typeof candidate.helpGroup === 'function'
  );
};

const buildCustomCommand = (
  program: Command,
  definition: CustomCommandDefinition
): Command => {
  const { commandName, argSpec } = parseCommandNameAndArgs(definition.name);
  const sub = program.createCommand(commandName);
  if (argSpec !== undefined) {
    sub.arguments(argSpec);
  }
  sub.copyInheritedSettings(program);
  if (definition.description !== undefined) {
    sub.description(definition.description);
  }
  if (definition.summary !== undefined) {
    sub.summary(definition.summary);
  }
  applyCustomAliases(sub, definition.aliases, commandName);
  if (definition.helpGroup !== undefined) {
    sub.helpGroup(definition.helpGroup);
  }
  if (definition.configure !== undefined) {
    definition.configure(sub);
  }
  if (definition.action !== undefined) {
    const { action } = definition;
    sub.action(function invokeCustomAction(this: Command, ...args: unknown[]) {
      return action.apply(this, args as never[]);
    });
  }
  return sub;
};

export const registerCustomCommands = (
  program: Command,
  commands: readonly CustomCommanderCommand[] | undefined
): void => {
  if (!commands || commands.length === 0) {
    return;
  }
  for (const entry of commands) {
    if (isCommanderCommand(entry)) {
      program.addCommand(entry);
      continue;
    }
    const sub = buildCustomCommand(program, entry);
    program.addCommand(sub, entry.hidden ? { hidden: true } : undefined);
  }
};

const isHelpGroupConfigArray = (
  helpGroups: HelpGroupsOption
): helpGroups is readonly HelpGroupConfig[] => Array.isArray(helpGroups);

const normalizeHelpGroups = (
  helpGroups: HelpGroupsOption | undefined
): readonly NormalizedHelpGroup[] => {
  if (helpGroups === undefined) {
    return [];
  }
  const entries = isHelpGroupConfigArray(helpGroups)
    ? helpGroups.map((group) => ({
        heading: group.heading,
        patterns: group.commands ?? [],
      }))
    : Object.entries(helpGroups).map(([heading, patterns]) => ({
        heading,
        patterns,
      }));
  for (const entry of entries) {
    if (entry.heading.trim().length === 0) {
      throw new ValidationError('Help group heading cannot be empty');
    }
  }
  return entries;
};

const buildTrailIdsByRootCommand = (
  commands: readonly CliCommand[]
): ReadonlyMap<string, ReadonlySet<string>> => {
  const byRoot = new Map<string, Set<string>>();
  for (const cmd of commands) {
    for (const route of commandRoutes(cmd)) {
      const [rootSegment] = route.path;
      if (!rootSegment) {
        continue;
      }
      let ids = byRoot.get(rootSegment);
      if (!ids) {
        ids = new Set();
        byRoot.set(rootSegment, ids);
      }
      ids.add(cmd.trail.id);
    }
  }
  return byRoot;
};

export const createRootHelpGrouping = (
  commands: readonly CliCommand[],
  helpGroups: HelpGroupsOption | undefined
): RootHelpGrouping | undefined => {
  const normalized = normalizeHelpGroups(helpGroups);
  if (normalized.length === 0) {
    return undefined;
  }
  const trailIdsByRoot = buildTrailIdsByRootCommand(commands);
  const groupOrder = normalized.map((group) => group.heading);

  const resolveGroup = (subcommand: Command): string | undefined => {
    const names = new Set([subcommand.name(), ...subcommand.aliases()]);
    for (const group of normalized) {
      if (group.patterns.some((pattern) => names.has(pattern))) {
        return group.heading;
      }
    }
    const trailIds = trailIdsByRoot.get(subcommand.name());
    if (!trailIds || trailIds.size === 0) {
      return undefined;
    }
    for (const group of normalized) {
      if (
        group.patterns.some((pattern) =>
          [...trailIds].some((trailId) => matchesTrailIdGlob(trailId, pattern))
        )
      ) {
        return group.heading;
      }
    }
    return undefined;
  };

  return { groupOrder, resolveGroup };
};

export const applyRootHelpGrouping = (
  program: Command,
  grouping: RootHelpGrouping | undefined
): void => {
  if (!grouping) {
    return;
  }
  for (const sub of program.commands) {
    const resolved = grouping.resolveGroup(sub);
    if (resolved !== undefined) {
      sub.helpGroup(resolved);
    }
  }
};
