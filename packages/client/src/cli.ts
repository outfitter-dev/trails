import {
  deriveCliCommands,
  outputModePreset,
  validateCliCommands,
} from '@ontrails/cli';
import type { CliCommand, DeriveCliCommandsOptions } from '@ontrails/cli';
import {
  isPlainObject,
  LAYER_FIELD_RESERVED_NAMES,
  Result,
  topo,
  trail,
  ValidationError,
} from '@ontrails/core';
import { z } from 'zod';

import { createClient } from './client.js';
import type { ClientOptions } from './client.js';
import type { ClientProcedures, ClientTrail } from './types.js';

/** Bind standard CLI routes to the same client and optional manifest as direct calls. */
export interface RemoteCliOptions extends ClientOptions<ClientProcedures> {
  /** Exact trail IDs. An explicit request for a missing route is an error. */
  readonly include?: readonly string[] | undefined;
  /** Use defaultOnResult from @ontrails/cli when handing commands to Commander. */
  readonly onResult?: DeriveCliCommandsOptions['onResult'];
}

type RoutedTrail = ClientTrail & {
  readonly cli: NonNullable<ClientTrail['cli']>;
};

const selectedTrails = ({
  contract,
  include,
  transport,
}: RemoteCliOptions): RoutedTrail[] => {
  const available = Object.values(contract.trails).filter(
    (entry): entry is RoutedTrail =>
      entry.cli !== undefined && Boolean(entry[transport.surface])
  );
  if (include === undefined) {
    return available;
  }
  const byId = new Map(available.map((entry) => [entry.id, entry]));
  return [...new Set(include)].map((id) => {
    const entry = byId.get(id);
    if (!entry) {
      throw new ValidationError(
        `No CLI route for "${id}" on ${transport.surface}`
      );
    }
    return entry;
  });
};

// JSON Schema defaults describe the server. Zod would otherwise materialize
// them locally before the transport sees which fields the caller omitted.
const removeDefaults = (schema: unknown): void => {
  if (!isPlainObject(schema)) {
    return;
  }
  delete schema['default'];
  if (isPlainObject(schema['properties'])) {
    for (const field of Object.values(schema['properties'])) {
      removeDefaults(field);
    }
  }
  if (Array.isArray(schema['anyOf'])) {
    for (const branch of schema['anyOf']) {
      removeDefaults(branch);
    }
  }
  removeDefaults(schema['items']);
};

const renderInput = ({ id, input }: RoutedTrail) => {
  const { properties } = input;
  if (!isPlainObject(properties)) {
    throw new ValidationError(`Invalid remote input for "${id}"`);
  }
  for (const name of Object.keys(properties)) {
    if (
      LAYER_FIELD_RESERVED_NAMES.has(name) ||
      name === 'help' ||
      name === 'version' ||
      !/^[a-z][a-zA-Z0-9_]*$/u.test(name)
    ) {
      throw new ValidationError(
        `Cannot render "${id}.input.${name}" as an unambiguous CLI flag`
      );
    }
  }
  // Reject extra structured input instead of letting a Zod object strip it
  // before the client validates the original request.
  const schema = structuredClone(input);
  removeDefaults(schema);
  return z.fromJSONSchema({ ...schema, additionalProperties: false });
};

const remoteCommand = (command: CliCommand, entry: RoutedTrail): CliCommand => {
  const { flags } = command;
  // Adapters can supply kebab-case flag names or the original input keys.
  const { properties } = entry.input;
  const accepted = new Set([
    ...flags.map(({ name }) => name),
    ...Object.keys(isPlainObject(properties) ? properties : {}),
    'inputJson',
    ...(flags.some(({ name }) => name === 'dry-run') ? ['dryRun'] : []),
  ]);
  const positionals = new Set(command.args.map(({ name }) => name));
  return {
    ...command,
    execute(args, parsed, context, options) {
      const unknown =
        Object.keys(parsed).find((key) => !accepted.has(key)) ??
        Object.keys(args).find((key) => !positionals.has(key));
      if (
        unknown !== undefined ||
        (context !== undefined &&
          Object.keys(context).some((key) => key !== 'abortSignal'))
      ) {
        return Promise.resolve(
          Result.err(
            new ValidationError(
              unknown === undefined
                ? 'Remote commands do not accept local execution context'
                : `Unsupported remote CLI argument "${unknown}"`
            )
          )
        );
      }
      return command.execute(args, parsed, context, options);
    },
    path: entry.cli.path,
    routes: entry.cli.routes,
  };
};

/**
 * Derive standard CLI flags, positional arguments and locked routes for a remote host.
 * The local action only calls the generated client. The host owns authorization.
 *
 * @example
 * ```ts
 * import { deriveRemoteCliCommands } from '@ontrails/client/cli';
 * import { defaultOnResult } from '@ontrails/cli';
 * const commands = deriveRemoteCliCommands({ contract, onResult: defaultOnResult, transport });
 * ```
 */
export const deriveRemoteCliCommands = (
  options: RemoteCliOptions
): Result<CliCommand[], Error> => {
  try {
    const entries = selectedTrails(options);
    if (!entries.length) {
      return Result.err(
        new ValidationError('No remote CLI routes are available')
      );
    }
    const client = createClient(options);
    const bindings = entries.map((entry) =>
      trail(entry.id, {
        cli: {
          aliases: entry.cli.routes
            ?.filter((route) => route.kind === 'alias')
            .map((route) => route.path),
          path: entry.cli.path,
        },
        description: entry.description,
        // The CLI offers --dry-run only where the client can ask for one.
        dryRun: entry.dryRun === true && options.transport.dryRun === true,
        implementation: (input, ctx) =>
          client.call(entry.id, input, {
            dryRun: ctx.dryRun,
            signal: ctx.abortSignal,
          }),
        input: renderInput(entry),
        intent: entry.intent,
      })
    );
    const graph = topo(options.contract.manifest.app, { ...bindings });
    const result = deriveCliCommands(graph, {
      cliShortcuts: false,
      onResult: options.onResult,
      presets: [outputModePreset()],
    });
    if (result.isErr()) {
      return result;
    }
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    const commands = result.value.map((command) => {
      const entry = byId.get(command.trail.id);
      if (!entry) {
        throw new ValidationError(
          `No remote binding for "${command.trail.id}"`
        );
      }
      return remoteCommand(command, entry);
    });
    validateCliCommands(commands);
    return Result.ok(commands);
  } catch (error) {
    return Result.err(
      error instanceof Error
        ? error
        : new ValidationError('Failed to derive remote commands')
    );
  }
};
