import { homedir } from 'node:os';
import { join } from 'node:path';

import { PermitError } from '@ontrails/core';

import { createFileCredentialsStore, credentialIdentity } from './file.js';
import { credentialKeySchema, storedCredentialSchema } from './types.js';
import type {
  CredentialKey,
  CredentialsStore,
  StoredCredential,
} from './types.js';

/** The Bun.secrets operations, injectable so tests never touch a real keychain. */
export interface CredentialKeychain {
  get(options: { service: string; name: string }): Promise<string | null>;
  set(options: {
    service: string;
    name: string;
    value: string;
    persist: 'local';
  }): Promise<void>;
  delete(options: { service: string; name: string }): Promise<boolean>;
}

/** System storage options for a dedicated app credential namespace. */
export interface CredentialsStoreOptions {
  readonly service?: string | undefined;
  readonly directory?: string | undefined;
  readonly keychain?: CredentialKeychain;
}

// Bun reports unavailable libsecret as a platform error. Other platform errors,
// unlock denials and missing entries provide no evidence that fallback is safe.
const unavailable = (error: unknown): boolean =>
  error instanceof Error &&
  'code' in error &&
  error.code === 'ERR_SECRETS_PLATFORM_ERROR' &&
  (error.message === 'libsecret not available' ||
    /org\.freedesktop\.secrets.*not provided by any \.service files/.test(
      error.message
    ));

/**
 * Store tokens in Bun.secrets, falling back only on proven service absence.
 * The keychain remains lazy; constructing the resource never prompts a user.
 *
 * @example
 * const store = createCredentialsStore({ service: 'dev.example.my-app' });
 * await store.set({ issuer: 'https://auth.example.com', clientId: 'cli', audience: 'api' },
 *   { accessToken: 'token', tokenType: 'Bearer' });
 */
export const createCredentialsStore = (
  options: CredentialsStoreOptions = {}
): CredentialsStore => {
  const service = options.service ?? 'dev.ontrails.credentials';
  const keychain = options.keychain ?? globalThis.Bun?.secrets;
  const fallback = createFileCredentialsStore(
    options.directory ??
      join(homedir(), '.local', 'share', 'trails', 'credentials'),
    service
  );
  let selected: 'keychain' | 'file' = 'keychain';
  const pendingCleanup = new Set<string>();
  const execute = async <T>(
    key: CredentialKey,
    native: (keychain: CredentialKeychain, name: string) => Promise<T>,
    file: () => Promise<T>
  ): Promise<T> => {
    try {
      credentialKeySchema.parse(key);
      const identity = credentialIdentity(key);
      const useFile = (): Promise<T> => {
        if (pendingCleanup.has(identity)) {
          throw new PermitError(
            'Obsolete file credentials require cleanup before fallback can be used'
          );
        }
        return file();
      };
      if (selected === 'file') {
        return await useFile();
      }
      if (!keychain) {
        throw new PermitError('Bun.secrets is unavailable in this runtime');
      }
      try {
        return await native(keychain, credentialIdentity(key));
      } catch (error) {
        if (!unavailable(error)) {
          throw error;
        }
        if (pendingCleanup.has(identity)) {
          throw new PermitError(
            'Obsolete file credentials require cleanup before fallback can be used'
          );
        }
        selected = 'file';
        return await useFile();
      }
    } catch {
      // Platform exceptions and schema errors may embed a token. Preserve only
      // the storage identity needed for remediation.
      throw new PermitError('Credential storage operation failed', {
        context: { storage: selected },
      });
    }
  };
  return {
    get cleanupError() {
      return pendingCleanup.size === 0
        ? undefined
        : new PermitError(
            'Native credentials saved; obsolete file credentials could not be cleared',
            { context: { storage: 'keychain' } }
          );
    },
    delete: async (key) => {
      let keychainCleared = false;
      try {
        credentialKeySchema.parse(key);
        if (!keychain) {
          throw new PermitError('Bun.secrets is unavailable in this runtime');
        }
        try {
          await keychain.delete({ name: credentialIdentity(key), service });
          keychainCleared = true;
        } catch (error) {
          if (!unavailable(error)) {
            throw error;
          }
          selected = 'file';
        }
        await fallback.delete(key);
        pendingCleanup.delete(credentialIdentity(key));
      } catch {
        throw new PermitError('Credential deletion failed', {
          context: { storage: selected },
        });
      }
      if (!keychainCleared) {
        throw new PermitError(
          'File credentials cleared; unavailable keychain credentials could not be cleared',
          { context: { storage: selected } }
        );
      }
    },
    get: (key) =>
      execute(
        key,
        async (native, name) => {
          const value = await native.get({ name, service });
          return value === null
            ? null
            : storedCredentialSchema.parse(JSON.parse(value));
        },
        () => fallback.get(key)
      ),
    readForDelete: async (key) => {
      try {
        credentialKeySchema.parse(key);
        const results: StoredCredential[] = [];
        const add = (value: StoredCredential | null): void => {
          if (value !== null) {
            results.push(value);
          }
        };
        if (selected === 'file') {
          add(await fallback.get(key));
          return results;
        }
        if (!keychain) {
          throw new PermitError('Bun.secrets is unavailable in this runtime');
        }
        try {
          const raw = await keychain.get({
            name: credentialIdentity(key),
            service,
          });
          add(
            raw === null ? null : storedCredentialSchema.parse(JSON.parse(raw))
          );
          // Collect any dormant fallback entry slated for deletion even after
          // OS keychain recovery without creating a missing fallback directory.
          const dormant = (await fallback.readForDelete?.(key)) ?? [];
          for (const entry of dormant) {
            add(entry);
          }
        } catch (error) {
          if (!unavailable(error)) {
            throw error;
          }
          selected = 'file';
          add(await fallback.get(key));
        }
        return results;
      } catch {
        throw new PermitError('Credential storage operation failed', {
          context: { storage: selected },
        });
      }
    },
    set: async (key, credential) => {
      let valid: StoredCredential;
      try {
        valid = storedCredentialSchema.parse(credential);
      } catch {
        throw new PermitError('Invalid stored credential');
      }
      await execute(
        key,
        async (native, name) => {
          await native.set({
            name,
            persist: 'local',
            service,
            value: JSON.stringify(valid),
          });
          // A cleanup failure must not misreport the completed native write.
          // Keep it visible and refuse this identity's stale file in this instance.
          try {
            await fallback.delete(key);
            pendingCleanup.delete(name);
          } catch {
            pendingCleanup.add(name);
          }
        },
        () => fallback.set(key, valid)
      );
    },
    get storage() {
      return selected;
    },
  };
};
