import { applyCliFlagValueAliases, normalizeCliArgv } from '@ontrails/cli';
import type { CliCommand, CliFlag } from '@ontrails/cli';
import { ValidationError } from '@ontrails/core';

// ---------------------------------------------------------------------------
// Flag parsing
// ---------------------------------------------------------------------------

const toFlagKey = (name: string): string =>
  name.replaceAll(/-([^-])/g, (_, char: string) => char.toUpperCase());

/** Match Commander's declared numeric and choice validation. */
const parseFlagValue = (flag: CliFlag, value: string): string | number => {
  const parsed =
    flag.type === 'number' || flag.type === 'number[]' ? Number(value) : value;
  if (
    typeof parsed === 'number' &&
    (value.trim() === '' || !Number.isFinite(parsed))
  ) {
    throw new ValidationError(`"${value}" is not a valid number`);
  }
  if (
    flag.choices !== undefined &&
    flag.olderChoices === undefined &&
    !flag.choices.includes(String(parsed))
  ) {
    throw new ValidationError(
      `Allowed choices are ${flag.choices.join(', ')}.`
    );
  }
  return parsed;
};

const followingFlagValue = (
  flag: CliFlag,
  next: string | undefined
): string | undefined => {
  if (next === undefined) {
    return undefined;
  }
  if (
    flag.required ||
    !next.startsWith('-') ||
    ((flag.type === 'number' || flag.type === 'number[]') &&
      Number.isFinite(Number(next)))
  ) {
    return next;
  }
  return undefined;
};

/** Like Commander, keep an earlier value that no version of the trail knows. */
const replaceFlagValue = (
  flag: CliFlag,
  previous: unknown,
  value: unknown
): unknown => {
  const known = [...(flag.choices ?? []), ...(flag.olderChoices ?? [])];
  return flag.olderChoices?.length &&
    typeof previous === 'string' &&
    !known.includes(previous)
    ? previous
    : value;
};

/** Expand registered short clusters and attached values as Commander does. */
const expandShortToken = (command: CliCommand, token: string): string[] => {
  if (!token.startsWith('-') || token.startsWith('--') || token.length < 3) {
    return [token];
  }
  const expanded: string[] = [];
  let group = token.slice(1);
  while (group.length > 0) {
    const [short] = group;
    const flag = command.flags.find((candidate) => candidate.short === short);
    if (flag === undefined) {
      expanded.push(`-${group}`);
      break;
    }
    group = group.slice(1);
    if (flag.type !== 'boolean') {
      expanded.push(
        group.length > 0 ? `--${flag.name}=${group}` : `--${flag.name}`
      );
      break;
    }
    expanded.push(`--${flag.name}`);
  }
  return expanded;
};

const findFlag = (
  command: CliCommand,
  option: string | undefined
): CliFlag | undefined =>
  command.flags.find(
    (candidate) =>
      option === `--${candidate.name}` ||
      (candidate.short !== undefined && option === `-${candidate.short}`) ||
      (candidate.type === 'boolean' && option === `--no-${candidate.name}`) ||
      candidate.valueAliases?.some((alias) => option === `--${alias.name}`)
  );

const consumeFlagValues = (
  flag: CliFlag,
  value: string,
  tokens: readonly string[],
  start: number
): { values: (string | number)[]; index: number } => {
  const values = [parseFlagValue(flag, value)];
  let index = start;
  if (flag.variadic) {
    const optional = { ...flag, required: false };
    let next = followingFlagValue(optional, tokens[index + 1]);
    while (next !== undefined) {
      values.push(parseFlagValue(flag, next));
      index += 1;
      next = followingFlagValue(optional, tokens[index + 1]);
    }
  }
  return { index, values };
};

/** The first supplied value replaces the default; later ones append. */
const appendArrayFlagValues = (
  previous: unknown,
  values: readonly (string | number)[],
  previouslySupplied: boolean
): readonly (string | number)[] => {
  const initial = previouslySupplied ? previous : undefined;
  return [...(Array.isArray(initial) ? initial : []), ...values];
};

const parsePositionalArgs = (
  command: CliCommand,
  positional: readonly string[]
): Record<string, unknown> => {
  const args: Record<string, unknown> = {};
  let positionalIndex = 0;
  for (const arg of command.args) {
    if (arg.variadic) {
      const values = positional.slice(positionalIndex);
      if (values.length > 0) {
        args[arg.name] = values;
      }
      positionalIndex = positional.length;
      break;
    }
    const value = positional[positionalIndex];
    if (value !== undefined) {
      args[arg.name] = value;
      positionalIndex += 1;
    }
  }
  if (positionalIndex < positional.length) {
    throw new ValidationError(
      `Unexpected argument '${positional[positionalIndex]}'`
    );
  }
  return args;
};

/**
 * Parse only flags registered on the derived command, including preset flags.
 * Registration mirrors adapters/commander/src/to-commander.ts:buildOptions;
 * keep the harness independent of that optional framework adapter.
 */
export const parseCliHarnessFlags = (
  command: CliCommand,
  argv: string[]
): {
  args: Record<string, unknown>;
  flags: Record<string, unknown>;
  userSuppliedFlagKeys: ReadonlySet<string>;
} => {
  const tokens = normalizeCliArgv([command], [...command.path, ...argv]).slice(
    command.path.length
  );
  const flags: Record<string, unknown> = Object.fromEntries(
    command.flags
      .filter((flag) => flag.default !== undefined)
      .map((flag) => [toFlagKey(flag.name), flag.default])
  );
  const suppliedOptionKeys = new Set<string>();
  const userSuppliedFlagKeys = new Set<string>();
  const positional: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const original = tokens[i];
    if (original === '--') {
      positional.push(...tokens.slice(i + 1));
      break;
    }
    if (original !== undefined) {
      tokens.splice(i, 1, ...expandShortToken(command, original));
    }
    const token = tokens[i];
    if (token === undefined) {
      continue;
    }
    if (!token.startsWith('-')) {
      positional.push(token);
      continue;
    }
    const [option, ...inline] = token.split('=');
    const flag = findFlag(command, option);
    if (flag === undefined) {
      throw new ValidationError(`Unknown option '${option}'`);
    }
    const alias = flag.valueAliases?.find(
      (value) => option === `--${value.name}`
    );
    const key = toFlagKey(alias?.name ?? flag.name);
    const previouslySupplied = userSuppliedFlagKeys.has(toFlagKey(flag.name));
    suppliedOptionKeys.add(key);
    userSuppliedFlagKeys.add(toFlagKey(flag.name));
    if (flag.type === 'boolean' || alias !== undefined) {
      if (inline.length > 0) {
        throw new ValidationError(`Option '${option}' does not take a value`);
      }
      flags[key] = option !== `--no-${flag.name}`;
      continue;
    }
    const value =
      inline.length > 0
        ? inline.join('=')
        : followingFlagValue(flag, tokens[i + 1]);
    if (value === undefined) {
      if (flag.required) {
        throw new ValidationError(`Option '${option}' argument missing`);
      }
      flags[key] = true;
      continue;
    }
    if (inline.length === 0) {
      i += 1;
    }
    const { values, index } = consumeFlagValues(flag, value, tokens, i);
    i = index;
    flags[key] = flag.type.endsWith('[]')
      ? appendArrayFlagValues(flags[key], values, previouslySupplied)
      : replaceFlagValue(flag, flags[key], values[0]);
  }
  return {
    args: parsePositionalArgs(command, positional),
    flags: applyCliFlagValueAliases(command.flags, flags, suppliedOptionKeys),
    userSuppliedFlagKeys,
  };
};
