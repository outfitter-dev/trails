import {
  CancelledError,
  ConflictError,
  isPlainObject,
  NetworkError,
  Result,
  ValidationError,
} from '@ontrails/core';
import type { TrailsError } from '@ontrails/core';
import { z } from 'zod';

import type {
  Client,
  ClientCallOptions,
  ClientContract,
  ClientManifest,
  ClientProcedures,
  ClientTrail,
  ClientTransport,
} from './types.js';

/** Compared from the caller's perspective. Missing IDs are absent from the server. */
export interface ContractComparison {
  readonly status: 'match' | 'mismatch';
  readonly changed: readonly string[];
  readonly missing: readonly string[];
  readonly unexpected: readonly string[];
}

/**
 * Compare explicit app manifests. Agreement is independent of source freshness.
 *
 * @example
 * ```ts
 * import { compareContract } from '@ontrails/client';
 * const { changed } = compareContract(contract.manifest, serverManifest);
 * ```
 */
export const compareContract = (
  client: ClientManifest,
  server: ClientManifest
): ContractComparison => {
  const ids = Object.keys(client.entries).toSorted();
  const missing = ids.filter((id) => !Object.hasOwn(server.entries, id));
  const changed = ids.filter(
    (id) =>
      Object.hasOwn(server.entries, id) &&
      client.entries[id] !== server.entries[id]
  );
  const unexpected = Object.keys(server.entries)
    .filter((id) => !Object.hasOwn(client.entries, id))
    .toSorted();
  const matches =
    client.app === server.app &&
    client.version === server.version &&
    client.topoGraphHash === server.topoGraphHash &&
    !(missing.length || changed.length || unexpected.length);
  return {
    changed,
    missing,
    status: matches ? 'match' : 'mismatch',
    unexpected,
  };
};

/** Omit the optional server manifest to make calls without a compatibility assertion. */
export interface ClientOptions<T extends ClientProcedures> {
  readonly contract: ClientContract<T>;
  readonly transport: ClientTransport;
  readonly serverManifest?: ClientManifest | undefined;
}

const valid = (
  schema: Readonly<Record<string, unknown>>,
  value: unknown
): boolean => {
  // Always send and return the original value. The server owns defaults.
  try {
    return z.fromJSONSchema(schema).safeParse(value).success;
  } catch {
    return false;
  }
};

const validOptions = (value: unknown) =>
  value === undefined ||
  (isPlainObject(value) &&
    Object.keys(value).every((key) => key === 'signal' || key === 'dryRun') &&
    (value['dryRun'] === undefined || typeof value['dryRun'] === 'boolean'));

/**
 * Find the trail in the lock. A dry run the trail or transport cannot do is
 * refused before sending, since a server that ignored it would write.
 */
const selectTrail = (
  trails: ClientContract['trails'],
  id: string,
  transport: ClientTransport,
  dryRun: boolean
): Result<ClientTrail, TrailsError> => {
  const trail = Object.hasOwn(trails, id) ? trails[id] : undefined;
  if (!trail?.[transport.surface]) {
    return Result.err(
      new ValidationError(
        `Trail "${id}" is unavailable on ${transport.surface}`
      )
    );
  }
  if (!dryRun || (trail.dryRun === true && transport.dryRun === true)) {
    return Result.ok(trail);
  }
  const problem =
    trail.dryRun === true
      ? `The ${transport.surface} transport cannot ask for a dry run`
      : `Trail "${trail.id}" does not support dry run`;
  return Result.err(
    new ValidationError(problem, {
      context: { code: 'dry_run_unsupported', trailId: trail.id },
    })
  );
};

const cancelled = () =>
  Result.err(new CancelledError('Client call was cancelled'));

/**
 * Call the current remote contract. No implicit discovery, retries or pagination.
 * An incompatible supplied manifest blocks every call with a ConflictError.
 *
 * @example
 * ```ts
 * import { createClient, fetchTransport } from '@ontrails/client';
 * const client = createClient({ contract, transport: fetchTransport({ baseUrl }) });
 * const page = await client.call('delivery.list', { limit: 5 });
 * ```
 */
export const createClient = <T extends ClientProcedures>({
  contract,
  transport,
  serverManifest,
}: ClientOptions<T>): Client<T> => {
  const comparison =
    serverManifest === undefined
      ? undefined
      : compareContract(contract.manifest, serverManifest);
  return {
    async call<Id extends keyof T & string>(
      id: Id,
      input: NoInfer<T[Id]['input']>,
      options?: ClientCallOptions
    ): Promise<Result<T[Id]['output'], TrailsError>> {
      if (comparison?.status === 'mismatch') {
        return Result.err(
          new ConflictError('Client and server manifests disagree', {
            context: {
              contractMismatch: comparison,
              reason: 'contract_mismatch',
            },
          })
        );
      }
      if (!validOptions(options)) {
        return Result.err(
          new ValidationError(
            'Client calls accept only the "signal" and "dryRun" options'
          )
        );
      }
      const { dryRun, signal } = options ?? {};
      if (signal?.aborted) {
        return cancelled();
      }
      const selected = selectTrail(
        contract.trails,
        id,
        transport,
        dryRun === true
      );
      if (selected.isErr()) {
        return selected;
      }
      const trail = selected.value;
      const { properties } = trail.input;
      if (
        !isPlainObject(input) ||
        !isPlainObject(properties) ||
        Object.keys(input).some((key) => !Object.hasOwn(properties, key)) ||
        !valid(trail.input, input)
      ) {
        return Result.err(new ValidationError(`Invalid input for "${id}"`));
      }
      try {
        const response = await transport.call({
          input,
          signal,
          trail,
          ...(dryRun === true ? { dryRun } : {}),
        });
        if (response.isErr()) {
          return response;
        }
        if (!valid(trail.output, response.value)) {
          return Result.err(
            new ValidationError(`Invalid response for "${id}"`)
          );
        }
        // The generated type and the runtime check derive from the same schema.
        return Result.ok(response.value as T[Id]['output']);
      } catch {
        return signal?.aborted
          ? cancelled()
          : Result.err(new NetworkError('Client request failed'));
      }
    },
  };
};
