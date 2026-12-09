/* oxlint-disable no-bitwise -- Check actual POSIX file permission bits. */
import { afterEach, describe, expect, test } from 'bun:test';
import {
  chmod,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PermitError } from '@ontrails/core';

import {
  createCredentialsMock,
  createCredentialsStore,
  credentials,
  credentialsResource,
} from '../credentials.js';
import type { CredentialKeychain, CredentialsStore } from '../credentials.js';

const key = {
  audience: 'https://api.test',
  clientId: 'cli',
  issuer: 'https://issuer.test',
};
const credential = {
  accessToken: 'test-access',
  refreshToken: 'test-refresh',
  scopes: ['read'],
  tokenType: 'Bearer' as const,
};
const directories: string[] = [];
const temporary = async (): Promise<string> => {
  const directory = await mkdtemp(join(tmpdir(), 'trails-credentials-'));
  directories.push(directory);
  return directory;
};
afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((path) => rm(path, { force: true, recursive: true }))
  );
});

const keychain = (): CredentialKeychain => {
  const values = new Map<string, string>();
  return {
    delete: ({ service, name }) =>
      Promise.resolve(values.delete(service + name)),
    get: ({ service, name }) =>
      Promise.resolve(values.get(service + name) ?? null),
    set: ({ service, name, value, persist }) => {
      expect(persist).toBe('local');
      values.set(service + name, value);
      return Promise.resolve();
    },
  };
};
const failing = (error: Error): CredentialKeychain => ({
  delete: async () => {
    throw error;
  },
  get: async () => {
    throw error;
  },
  set: async () => {
    throw error;
  },
});
const unavailable = (): CredentialKeychain =>
  failing(
    Object.assign(new Error('libsecret not available'), {
      code: 'ERR_SECRETS_PLATFORM_ERROR',
    })
  );

describe('credentials', () => {
  test('isolates issuer, client and audience, and returns defensive copies', async () => {
    const store = createCredentialsMock();
    await store.set(key, credential);
    expect(
      await store.get({ ...key, issuer: 'https://other.test' })
    ).toBeNull();
    expect(await store.get({ ...key, clientId: 'other' })).toBeNull();
    expect(
      await store.get({ ...key, audience: 'https://other.test' })
    ).toBeNull();
    const first = await store.get(key);
    expect(first).toEqual(credential);
    expect(first).not.toBe(credential);
    expect(first?.scopes).not.toBe(credential.scopes);
    await store.delete(key);
    expect(await store.get(key)).toBeNull();
  });

  test('mock validation has the same sanitized error boundary', async () => {
    const store = createCredentialsMock();
    await expect(
      store.get({ ...key, issuer: 'invalid' })
    ).rejects.toBeInstanceOf(PermitError);
    await expect(
      store.set(key, { ...credential, tokenType: 'invalid' } as never)
    ).rejects.toBeInstanceOf(PermitError);
  });

  test('resource mocks have independent stores', async () => {
    const first = await (credentialsResource.mock?.() as CredentialsStore);
    const second = await (credentialsResource.mock?.() as CredentialsStore);
    await first.set(key, credential);
    expect(await second.get(key)).toBeNull();
  });

  test('keychain roundtrip preserves fields and isolates the service', async () => {
    const native = keychain();
    const store = createCredentialsStore({ keychain: native });
    await store.set(key, { ...credential, expiresAt: 1000 });
    expect(await store.get(key)).toEqual({ ...credential, expiresAt: 1000 });
    expect(
      await createCredentialsStore({ keychain: native, service: 'other' }).get(
        key
      )
    ).toBeNull();
    await store.delete(key);
    expect(await store.get(key)).toBeNull();
    expect(store.storage).toBe('keychain');
  });

  test('a missing keychain entry never creates file storage', async () => {
    const directory = await temporary();
    const store = createCredentialsStore({ directory, keychain: keychain() });
    expect(await store.get(key)).toBeNull();
    expect(await readdir(directory)).toEqual([]);
    expect(store.storage).toBe('keychain');
  });

  test.each([
    'ERR_SECRETS_ACCESS_DENIED',
    'ERR_SECRETS_AUTH_FAILED',
    'ERR_SECRETS_INTERACTION_NOT_ALLOWED',
    'ERR_SECRETS_USER_CANCELED',
    'ERR_SECRETS_PLATFORM_ERROR',
  ])(
    'surfaces %s without leaking platform diagnostics or selecting fallback',
    async (code) => {
      const directory = await temporary();
      const store = createCredentialsStore({
        directory,
        keychain: failing(
          Object.assign(new Error(`diagnostic ${credential.accessToken}`), {
            code,
          })
        ),
      });
      const failure = await store.get(key).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(PermitError);
      expect(JSON.stringify(failure)).not.toContain(credential.accessToken);
      expect(store.storage).toBe('keychain');
      expect(await readdir(directory)).toEqual([]);
    }
  );

  test('positively unavailable keychain falls back to atomic private files', async () => {
    const directory = join(await temporary(), 'credentials');
    const store = createCredentialsStore({
      directory,
      keychain: unavailable(),
    });
    await store.set(key, credential);
    expect(store.storage).toBe('file');
    const directoryInfo = await stat(directory);
    expect(directoryInfo.mode & 0o777).toBe(0o700);
    const files = await readdir(directory);
    expect(files).toHaveLength(1);
    const file = join(directory, files[0] as string);
    const fileInfo = await stat(file);
    expect(fileInfo.mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(credential);
    const reopened = createCredentialsStore({
      directory,
      keychain: unavailable(),
    });
    expect(await reopened.get(key)).toEqual(credential);
    expect(await reopened.get({ ...key, clientId: 'other' })).toBeNull();
    expect(
      await reopened.get({ ...key, issuer: 'https://other.test' })
    ).toBeNull();
    expect(await reopened.get({ ...key, audience: 'other' })).toBeNull();
    await expect(reopened.delete(key)).rejects.toThrow('unavailable keychain');
    await expect(reopened.delete(key)).rejects.toThrow('unavailable keychain');
    expect(await reopened.get(key)).toBeNull();
  });

  test('concurrent identities do not overwrite each other', async () => {
    const directory = await temporary();
    const store = createCredentialsStore({
      directory,
      keychain: unavailable(),
    });
    await Promise.all([
      store.set(key, credential),
      store.set(
        { ...key, clientId: 'second' },
        { ...credential, accessToken: 'second' }
      ),
    ]);
    const first = await store.get(key);
    expect(first?.accessToken).toBe('test-access');
    const second = await store.get({ ...key, clientId: 'second' });
    expect(second?.accessToken).toBe('second');
    expect(await readdir(directory)).toHaveLength(2);
  });

  test('refuses a shared or symlinked credential directory', async () => {
    const directory = await temporary();
    await chmod(directory, 0o755);
    await expect(
      createCredentialsStore({ directory, keychain: unavailable() }).set(
        key,
        credential
      )
    ).rejects.toBeInstanceOf(PermitError);
    await chmod(directory, 0o700);
    const link = join(await temporary(), 'link');
    await symlink(directory, link);
    await expect(
      createCredentialsStore({ directory: link, keychain: unavailable() }).set(
        key,
        credential
      )
    ).rejects.toBeInstanceOf(PermitError);
  });

  test('refuses symlinked, shared and corrupt credential files', async () => {
    const directory = await temporary();
    const store = createCredentialsStore({
      directory,
      keychain: unavailable(),
    });
    await store.set(key, credential);
    const files = await readdir(directory);
    const file = join(directory, files[0] as string);
    await chmod(file, 0o644);
    await expect(store.get(key)).rejects.toBeInstanceOf(PermitError);
    await chmod(file, 0o600);
    await writeFile(file, '{invalid');
    await expect(store.get(key)).rejects.toBeInstanceOf(PermitError);
    await rm(file);
    const target = join(await temporary(), 'secret');
    await writeFile(target, JSON.stringify(credential), { mode: 0o600 });
    await symlink(target, file);
    await expect(store.get(key)).rejects.toBeInstanceOf(PermitError);
    expect(await readFile(target, 'utf8')).toBe(JSON.stringify(credential));
  });

  test('rejects invalid stored values with a redacted error', async () => {
    const store = createCredentialsStore({ keychain: keychain() });
    await expect(
      store.set(key, { ...credential, tokenType: 'invalid' } as never)
    ).rejects.toBeInstanceOf(PermitError);
    expect(await store.get(key)).toBeNull();
  });

  test('native reads never access an unsafe fallback directory', async () => {
    const directory = await temporary();
    const native = keychain();
    const store = createCredentialsStore({ directory, keychain: native });
    await store.set(key, credential);
    await chmod(directory, 0o755);
    expect(await store.get(key)).toEqual(credential);
    expect(await store.get({ ...key, clientId: 'missing' })).toBeNull();
    expect(store.storage).toBe('keychain');
  });

  test('failed stale-file cleanup preserves native success as a separate diagnostic', async () => {
    const directory = await temporary();
    const native = keychain();
    const store = createCredentialsStore({ directory, keychain: native });
    await store.set(key, credential);
    await chmod(directory, 0o755);
    await store.set(key, { ...credential, accessToken: 'new-token' });
    const stored = await store.get(key);
    expect(stored?.accessToken).toBe('new-token');
    expect(store.storage).toBe('keychain');
    expect(store.cleanupError).toBeInstanceOf(PermitError);
    expect(JSON.stringify(store.cleanupError)).not.toContain('new-token');
    await chmod(directory, 0o700);
    await store.set(key, { ...credential, accessToken: 'new-token' });
    expect(store.cleanupError).toBeUndefined();
  });

  test('a failed native write preserves a previously valid fallback credential', async () => {
    const directory = await temporary();
    await createCredentialsStore({ directory, keychain: unavailable() }).set(
      key,
      credential
    );
    const denied = failing(
      Object.assign(new Error('locked keychain'), {
        code: 'ERR_SECRETS_ACCESS_DENIED',
      })
    );
    const store = createCredentialsStore({ directory, keychain: denied });
    await expect(
      store.set(key, { ...credential, accessToken: 'new-token' })
    ).rejects.toBeInstanceOf(PermitError);
    expect(
      await createCredentialsStore({ directory, keychain: unavailable() }).get(
        key
      )
    ).toEqual(credential);
  });

  test('a failed atomic fallback write preserves the previous usable credential', async () => {
    const directory = await temporary();
    const store = createCredentialsStore({
      directory,
      keychain: unavailable(),
    });
    await store.set(key, credential);
    await chmod(directory, 0o500);
    await expect(
      store.set(key, { ...credential, accessToken: 'new-token' })
    ).rejects.toBeInstanceOf(PermitError);
    expect(await store.get(key)).toEqual(credential);
    await chmod(directory, 0o700);
  });

  test('an observed cleanup failure blocks stale fallback in the same instance', async () => {
    const directory = await temporary();
    await createCredentialsStore({ directory, keychain: unavailable() }).set(
      key,
      credential
    );
    const native = keychain();
    let offline = false;
    const changing: CredentialKeychain = {
      delete: (options) => native.delete(options),
      get: (options) =>
        offline ? unavailable().get(options) : native.get(options),
      set: (options) => native.set(options),
    };
    const store = createCredentialsStore({ directory, keychain: changing });
    await chmod(directory, 0o755);
    await store.set(key, { ...credential, accessToken: 'new-token' });
    await chmod(directory, 0o700);
    offline = true;
    await expect(store.get(key)).rejects.toBeInstanceOf(PermitError);
    expect(store.storage).toBe('keychain');
    expect(store.cleanupError).toBeInstanceOf(PermitError);
    offline = false;
    await store.set(key, { ...credential, accessToken: 'new-token' });
    expect(store.cleanupError).toBeUndefined();
  });

  test('a successful native write invalidates older file credentials across instances', async () => {
    const directory = await temporary();
    await createCredentialsStore({ directory, keychain: unavailable() }).set(
      key,
      credential
    );
    const recovered = createCredentialsStore({
      directory,
      keychain: keychain(),
    });
    await recovered.set(key, { ...credential, accessToken: 'new-token' });
    expect(
      await createCredentialsStore({ directory, keychain: unavailable() }).get(
        key
      )
    ).toBeNull();
  });

  test('recovered keychain clears stale file credentials on logout', async () => {
    const directory = await temporary();
    const fallback = createCredentialsStore({
      directory,
      keychain: unavailable(),
    });
    await fallback.set(key, credential);
    const recovered = createCredentialsStore({
      directory,
      keychain: keychain(),
    });
    await recovered.delete(key);
    expect(
      await createCredentialsStore({ directory, keychain: unavailable() }).get(
        key
      )
    ).toBeNull();
  });

  test('a keychain miss does not migrate existing fallback credentials', async () => {
    const directory = await temporary();
    await createCredentialsStore({ directory, keychain: unavailable() }).set(
      key,
      credential
    );
    const recovered = createCredentialsStore({
      directory,
      keychain: keychain(),
    });
    expect(await recovered.get(key)).toBeNull();
    expect(
      await createCredentialsStore({ directory, keychain: unavailable() }).get(
        key
      )
    ).toEqual(credential);
  });

  test('does not report successful logout while an old keychain entry is unreachable', async () => {
    const directory = await temporary();
    const native = keychain();
    const healthy = createCredentialsStore({ directory, keychain: native });
    await healthy.set(key, credential);
    const outage = createCredentialsStore({
      directory,
      keychain: unavailable(),
    });
    await outage.set(key, { ...credential, accessToken: 'fallback-token' });
    await expect(outage.delete(key)).rejects.toThrow('unavailable keychain');
    expect(await readdir(directory)).toEqual([]);
    // The error accurately reflects that native deletion was impossible.
    expect(await healthy.get(key)).toEqual(credential);
    await healthy.delete(key);
    expect(await healthy.get(key)).toBeNull();
  });

  test('malformed or missing keychain APIs fail closed', async () => {
    const directory = await temporary();
    const store = createCredentialsStore({
      directory,
      keychain: {} as CredentialKeychain,
    });
    await expect(store.get(key)).rejects.toBeInstanceOf(PermitError);
    expect(await readdir(directory)).toEqual([]);
    expect(store.storage).toBe('keychain');
  });

  test('inherited adapter names are rejected', async () => {
    const definition = credentials('tokens', { adapters: {} });
    const result = await definition.create({
      config: { adapter: 'toString' },
      cwd: '/tmp',
      env: {},
      workspaceRoot: '/tmp',
    });
    expect(result.isErr()).toBe(true);
  });

  test('selects a registered adapter through resource config', async () => {
    const selected = createCredentialsMock();
    const definition = credentials('tokens', {
      adapters: { test: () => selected },
    });
    const ctx = {
      config: { adapter: 'test' },
      cwd: '/tmp',
      env: {},
      workspaceRoot: '/tmp',
    };
    const result = await definition.create(ctx);
    expect(result.unwrap()).toBe(selected);
    const unknown = await definition.create({
      ...ctx,
      config: { adapter: 'unknown' },
    });
    expect(unknown.isErr()).toBe(true);
  });
});
