import * as clack from '@clack/prompts';
import { CancelledError, ValidationError } from '@ontrails/core';

import { isInteractive } from './prompt.js';
import type { Field, InputResolver } from './prompt.js';

const choices = (field: Field) =>
  field.options?.map((option) => ({
    ...(option.hint === undefined ? {} : { hint: option.hint }),
    label: option.label ?? option.value,
    value: option.value,
  })) ?? [];

const answer = <T>(value: T | symbol): T => {
  if (typeof value === 'symbol') {
    throw new CancelledError('Input cancelled');
  }
  return value;
};

const parseNumber = (value: string, field: Field) => {
  const number = Number(value);
  if (!value.trim() || !Number.isFinite(number)) {
    throw new ValidationError(`Expected a number for ${field.name}`);
  }
  return number;
};

const list = async (field: Field) => {
  const raw = answer(
    await clack.text({ message: `${field.label} (comma-separated)` })
  );
  return raw.split(',').map((value) => value.trim());
};

const prompts: Record<Field['type'], (field: Field) => Promise<unknown>> = {
  boolean: async ({ label }) =>
    answer(await clack.confirm({ initialValue: false, message: label })),
  enum: async (field) =>
    answer(
      await clack.select({ message: field.label, options: choices(field) })
    ),
  multiselect: async (field) =>
    answer(
      await clack.multiselect({ message: field.label, options: choices(field) })
    ),
  number: async (field) =>
    parseNumber(answer(await clack.text({ message: field.label })), field),
  'number[]': async (field) => {
    const values = await list(field);
    return values.map((value) => parseNumber(value, field));
  },
  string: async ({ label, writeOnly }) =>
    answer(
      writeOnly
        ? await clack.password({ mask: '*', message: label })
        : await clack.text({ message: label })
    ),
  'string[]': list,
};

/**
 * Prompt for missing required fields on a terminal. A cancelled prompt or missing
 * non-interactive input becomes an error Result through the CLI command boundary.
 *
 * @example
 * ```ts
 * import { deriveCliCommands } from '@ontrails/cli';
 * import { resolveInputWithClack } from '@ontrails/cli/clack';
 * const commands = deriveCliCommands(graph, {resolveInput: resolveInputWithClack});
 * ```
 */
export const resolveInputWithClack: InputResolver = async (
  fields,
  provided,
  options
) => {
  const missing = fields.filter(
    (field) =>
      provided[field.name] === undefined &&
      field.required &&
      field.default === undefined
  );
  if (!missing.length) {
    return provided;
  }
  if (!isInteractive(options)) {
    const names = missing.map((field) => field.name);
    throw new ValidationError(`Missing required input: ${names.join(', ')}`, {
      context: {
        issues: names.map((name) => ({ message: 'Required', path: [name] })),
        missing: names,
      },
    });
  }
  const resolved = { ...provided };
  for (const field of missing) {
    resolved[field.name] = await prompts[field.type](field);
  }
  return resolved;
};
