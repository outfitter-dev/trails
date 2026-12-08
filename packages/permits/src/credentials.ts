import { PermitError, Result, ValidationError, resource } from '@ontrails/core';
import { z } from 'zod';

import { credentialIdentity } from './credentials/file.js';
import { createCredentialsStore } from './credentials/system.js';
import {
  credentialKeySchema,
  storedCredentialSchema,
} from './credentials/types.js';
import type {
  CredentialKey,
  CredentialsStore,
  StoredCredential,
} from './credentials/types.js';

export {
  createCredentialsStore,
  type CredentialKeychain,
  type CredentialsStoreOptions,
} from './credentials/system.js';
export {
  credentialKeySchema,
  storedCredentialSchema,
  type CredentialKey,
  type CredentialsStore,
  type StoredCredential,
} from './credentials/types.js';

/** Config selects a named adapter; secret token values never enter config. */
export const credentialsConfigSchema = z
  .object({
    adapter: z.string().min(1).default('system'),
    directory: z.string().min(1).optional(),
    service: z.string().min(1).default('dev.ontrails.credentials'),
  })
  .strict()
  .default({ adapter: 'system', service: 'dev.ontrails.credentials' });

const mockIdentity = (key: CredentialKey): string => {
  const parsed = credentialKeySchema.safeParse(key);
  if (!parsed.success) {
    throw new PermitError('Invalid credential key');
  }
  return credentialIdentity(parsed.data);
};

/**
 * An isolated in-memory credential store for testAll and login fixtures.
 *
 * @example
 * const store = createCredentialsMock();
 * // A new mock starts empty and never touches the user's OS credential store.
 */
export const createCredentialsMock = (): CredentialsStore => {
  const entries = new Map<string, StoredCredential>();
  return {
    delete: async (key) => {
      entries.delete(mockIdentity(key));
    },
    get: async (key) => {
      const value = entries.get(mockIdentity(key));
      return value
        ? storedCredentialSchema.parse(structuredClone(value))
        : null;
    },
    set: async (key, credential) => {
      const parsed = storedCredentialSchema.safeParse(
        structuredClone(credential)
      );
      if (!parsed.success) {
        throw new PermitError('Invalid stored credential');
      }
      entries.set(mockIdentity(key), parsed.data);
    },
    storage: 'memory',
  };
};

/** Named credential adapters are selected by the resource config. */
export interface CredentialsOptions {
  readonly adapters?: Readonly<
    Record<
      string,
      (config: z.infer<typeof credentialsConfigSchema>) => CredentialsStore
    >
  >;
}

/**
 * Declare app credential storage with a safe default and an isolated mock.
 *
 * @example
 * const tokens = credentials('tokens');
 * // Declare resources: [tokens], then read tokens.from(ctx).
 */
export const credentials = (id: string, options: CredentialsOptions = {}) =>
  resource<CredentialsStore>(id, {
    config: credentialsConfigSchema,
    create: (ctx) => {
      const config = credentialsConfigSchema.parse(ctx.config);
      if (config.adapter === 'system') {
        return Result.ok(createCredentialsStore(config));
      }
      const adapter =
        options.adapters && Object.hasOwn(options.adapters, config.adapter)
          ? options.adapters[config.adapter]
          : undefined;
      return adapter
        ? Result.ok(adapter(config))
        : Result.err(new ValidationError('Unknown credentials adapter'));
    },
    description: 'OAuth credential storage for CLI sign-in',
    meta: { category: 'infrastructure' },
    mock: createCredentialsMock,
  });

/**
 * Default credentials resource for the auth trail family.
 *
 * @example
 * const store = credentialsResource.mock!();
 */
export const credentialsResource = credentials('credentials');
