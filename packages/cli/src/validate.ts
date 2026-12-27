import { ValidationError } from '@ontrails/core';
import type { CliCommandRoute } from '@ontrails/core';

import type { CliCommand, CliFlag } from './command.js';
import { kebabToCamel } from './structured-input.js';

const renderPath = (path: readonly string[]): string => path.join(' ');

const keyPath = (path: readonly string[]): string => path.join('\0');

const commandRoutes = (command: CliCommand) =>
  command.routes ?? [
    {
      kind: 'canonical' as const,
      path: command.path,
      source: 'derived' as const,
      target: command.trail.id,
    },
  ];

/** Whether argv can carry `--<name>` as one long option. */
const isWritableOptionName = (name: string): boolean =>
  name.split('-').every((segment) => /^[^\s,|=<>[\]]+$/u.test(segment));

const assertWritableOptionName = (command: CliCommand, name: string): void => {
  if (!isWritableOptionName(name)) {
    throw new ValidationError(
      `Trail "${command.trail.id}" has an input field that cannot be a CLI flag: "--${name}". Rename the field, or exclude the trail from the CLI surface.`,
      { context: { flag: name, trailId: command.trail.id } }
    );
  }
};

interface SeenOptionNames {
  readonly keys: Set<string>;
  readonly names: Set<string>;
}

const validateCommandPath = (command: CliCommand): void => {
  for (const route of commandRoutes(command)) {
    if (route.path.length === 0) {
      throw new ValidationError('CLI command path cannot be empty');
    }

    if (route.target !== command.trail.id) {
      throw new ValidationError(
        `CLI command route ${renderPath(route.path)} targets "${route.target}" but command belongs to "${command.trail.id}"`
      );
    }

    for (const segment of route.path) {
      if (segment.trim().length === 0) {
        throw new ValidationError(
          'CLI command path cannot contain empty segments'
        );
      }
    }
  }
};

const validateUniquePaths = (commands: readonly CliCommand[]): void => {
  const seen = new Set<string>();

  for (const command of commands) {
    for (const route of commandRoutes(command)) {
      const key = keyPath(route.path);
      if (seen.has(key)) {
        throw new ValidationError(
          `Duplicate CLI path: ${renderPath(route.path)}`
        );
      }
      seen.add(key);
    }
  }
};

const validateFlagAlias = ({
  aliasName,
  command,
  flag,
  seen,
}: {
  readonly aliasName: string;
  readonly command: CliCommand;
  readonly flag: CliFlag;
  readonly seen: SeenOptionNames;
}): void => {
  if (aliasName.trim().length === 0) {
    throw new ValidationError(
      `CLI flag alias for --${flag.name} on command ${renderPath(command.path)} cannot be empty`
    );
  }
  if (seen.names.has(aliasName) || seen.keys.has(kebabToCamel(aliasName))) {
    throw new ValidationError(
      `CLI flag alias --${aliasName} for --${flag.name} collides on command ${renderPath(command.path)}`
    );
  }
};

const validateFlagValueAliases = (
  command: CliCommand,
  flag: CliFlag,
  seen: SeenOptionNames
): void => {
  const aliases = flag.valueAliases ?? [];
  if (aliases.length === 0) {
    return;
  }

  if (flag.choices === undefined || flag.choices.length === 0) {
    throw new ValidationError(
      `CLI flag --${flag.name} on command ${renderPath(command.path)} cannot define value aliases without choices`
    );
  }

  for (const alias of aliases) {
    validateFlagAlias({
      aliasName: alias.name,
      command,
      flag,
      seen,
    });
    if (!flag.choices.includes(alias.value)) {
      throw new ValidationError(
        `CLI flag alias --${alias.name} for --${flag.name} targets unknown value "${alias.value}" on command ${renderPath(command.path)}`
      );
    }
    seen.names.add(alias.name);
    seen.keys.add(kebabToCamel(alias.name));
  }
};

const addSeenFlagOption = (
  command: CliCommand,
  flag: CliFlag,
  seen: SeenOptionNames,
  name = flag.name
): void => {
  if (seen.names.has(name) || seen.keys.has(kebabToCamel(name))) {
    throw new ValidationError(
      `Duplicate CLI flag --${flag.name} on command ${renderPath(command.path)}`
    );
  }
  seen.names.add(name);
  seen.keys.add(kebabToCamel(name));
};

const validateCommandFlags = (command: CliCommand): void => {
  const seen: SeenOptionNames = { keys: new Set(), names: new Set() };

  for (const flag of command.flags) {
    if (flag.name.trim().length === 0) {
      throw new ValidationError(
        `CLI flag name on command ${renderPath(command.path)} cannot be empty`
      );
    }
    assertWritableOptionName(command, flag.name);
    addSeenFlagOption(command, flag, seen);
    if (flag.type === 'boolean') {
      addSeenFlagOption(command, flag, seen, `no-${flag.name}`);
    }
  }

  for (const flag of command.flags) {
    validateFlagValueAliases(command, flag, seen);
  }
};

const isStrictPathPrefix = (
  prefix: readonly string[],
  path: readonly string[]
): boolean =>
  prefix.length < path.length &&
  prefix.every((segment, index) => path[index] === segment);

const sortedStrings = (values: readonly string[] | undefined): string[] =>
  [...(values ?? [])].toSorted();

const sortedAliases = (flag: CliFlag): readonly string[] =>
  (flag.valueAliases ?? [])
    .map((alias) => `${alias.name}\0${alias.value}`)
    .toSorted();

const sameParsingSemantics = (left: CliFlag, right: CliFlag): boolean =>
  left.name === right.name &&
  left.short === right.short &&
  left.type === right.type &&
  left.required === right.required &&
  left.variadic === right.variadic &&
  left.role === right.role &&
  JSON.stringify(left.default) === JSON.stringify(right.default) &&
  JSON.stringify(sortedStrings(left.choices)) ===
    JSON.stringify(sortedStrings(right.choices)) &&
  JSON.stringify(left.olderChoices?.toSorted()) ===
    JSON.stringify(right.olderChoices?.toSorted()) &&
  JSON.stringify(sortedAliases(left)) === JSON.stringify(sortedAliases(right));

const isBoundedMultiselect = (flag: CliFlag): boolean =>
  flag.type === 'string[]' &&
  !flag.variadic &&
  flag.choices !== undefined &&
  flag.choices.length > 0;

/** Route and flag descriptor for inherited CLI flag semantic validation. */
export interface CliCommandRouteFlagsInput {
  readonly flags: readonly CliFlag[];
  readonly path: readonly string[];
  readonly routes?: readonly CliCommandRoute[] | undefined;
  readonly trailId: string;
}

/** Inherited CLI flag semantics conflict between an ancestor route and a descendant route. */
export interface CliInheritedFlagConflict {
  readonly ancestorFlag: CliFlag;
  readonly ancestorRoute: CliCommandRoute;
  readonly descendantFlag: CliFlag;
  readonly descendantRoute: CliCommandRoute;
}

const findConflictingInheritedFlag = (
  ancestorFlags: readonly CliFlag[],
  descendantFlags: readonly CliFlag[]
):
  | { readonly ancestorFlag: CliFlag; readonly descendantFlag: CliFlag }
  | undefined => {
  for (const descendantFlag of descendantFlags) {
    for (const ancestorFlag of ancestorFlags) {
      const sharesLong = ancestorFlag.name === descendantFlag.name;
      const sharesShort =
        ancestorFlag.short !== undefined &&
        ancestorFlag.short === descendantFlag.short;
      if (
        (sharesLong || sharesShort) &&
        (isBoundedMultiselect(ancestorFlag) ||
          isBoundedMultiselect(descendantFlag)) &&
        !sameParsingSemantics(ancestorFlag, descendantFlag)
      ) {
        return { ancestorFlag, descendantFlag };
      }
    }
  }
  return undefined;
};

const routesForInput = (
  entry: CliCommandRouteFlagsInput
): readonly CliCommandRoute[] =>
  entry.routes ?? [
    {
      kind: 'canonical',
      path: entry.path,
      source: 'derived',
      target: entry.trailId,
    },
  ];

const conflictsForDescendant = (
  descendant: CliCommandRouteFlagsInput,
  entries: readonly CliCommandRouteFlagsInput[]
): readonly CliInheritedFlagConflict[] => {
  const conflicts: CliInheritedFlagConflict[] = [];
  const descendantRoutes = routesForInput(descendant);
  for (const ancestor of entries) {
    if (ancestor.trailId === descendant.trailId) {
      continue;
    }
    const conflict = findConflictingInheritedFlag(
      ancestor.flags,
      descendant.flags
    );
    if (conflict === undefined) {
      continue;
    }
    for (const descendantRoute of descendantRoutes) {
      for (const ancestorRoute of routesForInput(ancestor)) {
        if (isStrictPathPrefix(ancestorRoute.path, descendantRoute.path)) {
          conflicts.push({
            ancestorFlag: conflict.ancestorFlag,
            ancestorRoute,
            descendantFlag: conflict.descendantFlag,
            descendantRoute,
          });
        }
      }
    }
  }
  return conflicts;
};

/**
 * Find inherited CLI flag parsing conflicts between ancestor and descendant routes.
 *
 * @example
 * ```ts
 * import { findCliInheritedFlagConflicts } from '@ontrails/cli';
 *
 * const conflicts = findCliInheritedFlagConflicts([
 *   { flags: [], path: ['login'], trailId: 'auth.login' },
 *   { flags: [], path: ['login', 'devices'], trailId: 'login.devices' },
 * ]);
 * ```
 */
export const findCliInheritedFlagConflicts = (
  entries: readonly CliCommandRouteFlagsInput[]
): readonly CliInheritedFlagConflict[] =>
  entries.flatMap((descendant) => conflictsForDescendant(descendant, entries));

const validateInheritedFlagSemantics = (
  commands: readonly CliCommand[]
): void => {
  const [firstConflict] = findCliInheritedFlagConflicts(
    commands.map((command) => ({
      flags: command.flags,
      path: command.path,
      routes: command.routes,
      trailId: command.trail.id,
    }))
  );
  if (firstConflict !== undefined) {
    throw new ValidationError(
      `CLI flag --${firstConflict.descendantFlag.name} on command ${renderPath(firstConflict.descendantRoute.path)} conflicts with inherited parsing semantics from command ${renderPath(firstConflict.ancestorRoute.path)}`
    );
  }
};

/**
 * Validate command paths and flag collisions before wiring a CLI adapter.
 *
 * @example
 * ```ts
 * import { validateCliCommands, type CliCommand } from '@ontrails/cli';
 *
 * const commands = [
 *   {
 *     args: [],
 *     flags: [],
 *     intent: 'read',
 *     path: ['greet'],
 *     trail: { id: 'demo.greet', kind: 'trail' } as CliCommand['trail'],
 *   },
 * ] satisfies CliCommand[];
 *
 * validateCliCommands(commands);
 * ```
 */
export const validateCliCommands = (commands: readonly CliCommand[]): void => {
  for (const command of commands) {
    validateCommandPath(command);
    validateCommandFlags(command);
  }

  validateUniquePaths(commands);
  validateInheritedFlagSemantics(commands);
};
