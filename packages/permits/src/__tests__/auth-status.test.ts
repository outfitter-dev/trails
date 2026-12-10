import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PermitError, executeTrail } from '@ontrails/core';

import {
  authLogin,
  authStatusHostResource,
  authStatusOutputSchema,
  createAuthStatusHost,
  inspectAuthStatus,
} from '../index.js';
import type { AuthResourceConfig } from '../index.js';
import {
  createCredentialsMock,
  createCredentialsStore,
  credentials,
} from '../credentials.js';
import type { CredentialKeychain } from '../credentials.js';

const authConfig = {
  adapter: 'jwt',
  audience: 'https://api.example',
  issuer: 'https://issuer.example',
  login: {
    clientId: 'cli-client',
    grantTypes: ['authorization_code', 'refresh_token'],
    redirectUris: ['http://127.0.0.1/callback'],
    resource: 'https://api.example',
    scopes: ['items:read'],
  },
} satisfies AuthResourceConfig;

const credentialKey = {
  audience: 'https://api.example',
  clientId: 'cli-client',
  issuer: 'https://issuer.example',
};

const encodeJwtPart = (value: unknown): string =>
  Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

const makeJwt = (payload: Readonly<Record<string, unknown>>): string =>
  `${encodeJwtPart({ alg: 'RS256', typ: 'JWT' })}.${encodeJwtPart(payload)}.fixture-sig-secret`;

const readStatus = async (options: Parameters<typeof inspectAuthStatus>[0]) => {
  const result = await inspectAuthStatus(options);
  return authStatusOutputSchema.parse(result.unwrap());
};

const directories: string[] = [];
const temporary = async (): Promise<string> => {
  const directory = await mkdtemp(join(tmpdir(), 'trails-auth-status-'));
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

const memoryKeychain = (): CredentialKeychain => {
  const entries = new Map<string, string>();
  return {
    delete: ({ name, service }) =>
      Promise.resolve(entries.delete(`${service}:${name}`)),
    get: ({ name, service }) =>
      Promise.resolve(entries.get(`${service}:${name}`) ?? null),
    set: ({ name, service, value }) => {
      entries.set(`${service}:${name}`, value);
      return Promise.resolve();
    },
  };
};

const unavailableKeychain = (): CredentialKeychain => {
  const error = Object.assign(new Error('libsecret not available'), {
    code: 'ERR_SECRETS_PLATFORM_ERROR',
  });
  return {
    delete: () => Promise.reject(error),
    get: () => Promise.reject(error),
    set: () => Promise.reject(error),
  };
};

const lockedKeychain = (secretText: string): CredentialKeychain => {
  const error = Object.assign(new Error(`Keychain locked (${secretText})`), {
    code: 'ERR_SECRETS_ACCESS_DENIED',
  });
  return {
    delete: () => Promise.reject(error),
    get: () => Promise.reject(error),
    set: () => Promise.reject(error),
  };
};

describe('auth.status', () => {
  test('reports unauthenticated status against the credentials mock without credentials', async () => {
    const store = createCredentialsMock();
    const result = await inspectAuthStatus({
      auth: authConfig,
      credentials: store,
    });
    const status = authStatusOutputSchema.parse(result.unwrap());
    expect(status).toEqual({
      audience: 'https://api.example',
      authenticated: false,
      clientId: 'cli-client',
      fileFallback: false,
      issuer: 'https://issuer.example',
      scopes: [],
      storage: 'memory',
      storageDetail: 'in-memory credentials mock',
    });
  });

  test('reports stored login credential metadata without exposing access or refresh tokens', async () => {
    const store = createCredentialsMock();
    const now = 1_700_000_000_000;
    const accessToken = makeJwt({
      aud: 'https://api.example',
      exp: Math.floor((now + 60_000) / 1000),
      iss: 'https://issuer.example',
      scope: 'items:read items:write',
      sub: 'user-42',
    });
    const refreshToken = 'secret-refresh-token-value';
    await store.set(credentialKey, {
      accessToken,
      expiresAt: now + 60_000,
      refreshToken,
      scopes: ['items:read', 'items:write'],
      tokenType: 'Bearer',
    });

    const module = authLogin(authConfig);
    if (!module.status) {
      throw new Error('Expected auth.status trail');
    }

    const result = await executeTrail(
      module.status,
      {},
      {
        resources: {
          [authStatusHostResource.id]: createAuthStatusHost({
            appName: 'my-app',
            auth: authConfig,
            credentials: store,
            now,
          }),
        },
      }
    );
    const status = authStatusOutputSchema.parse(result.unwrap());
    expect(status).toEqual({
      audience: 'https://api.example',
      authenticated: true,
      clientId: 'cli-client',
      expired: false,
      expiresAt: now + 60_000,
      fileFallback: false,
      hasRefreshToken: true,
      issuer: 'https://issuer.example',
      scopes: ['items:read', 'items:write'],
      source: 'login',
      sourceDetail: 'credentials',
      storage: 'memory',
      storageDetail: 'in-memory credentials mock',
      subject: 'user-42',
      verified: false,
    });
    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain(accessToken);
    expect(serialized).not.toContain(refreshToken);
    expect(serialized).not.toContain('fixture-sig-secret');
  });

  test('reports expired stored login credentials with metadata intact', async () => {
    const store = createCredentialsMock();
    const now = 1_700_000_000_000;
    await store.set(credentialKey, {
      accessToken: makeJwt({ sub: 'user-99' }),
      expiresAt: now - 5000,
      scopes: ['items:read'],
      tokenType: 'Bearer',
    });

    const result = await inspectAuthStatus({
      auth: authConfig,
      credentials: store,
      now,
    });
    const status = authStatusOutputSchema.parse(result.unwrap());
    expect(status.authenticated).toBe(false);
    expect(status.expired).toBe(true);
    expect(status.expiresAt).toBe(now - 5000);
    expect(status.source).toBe('login');
    expect(status.subject).toBe('user-99');
    expect(status.scopes).toEqual(['items:read']);
  });

  test('reports environment source from app-prefixed token without printing the token', async () => {
    const store = createCredentialsMock();
    const now = 1_700_000_000_000;
    await store.set(credentialKey, {
      accessToken: 'login-token-secret',
      scopes: ['items:read'],
      tokenType: 'Bearer',
    });
    const envToken = makeJwt({
      aud: 'https://api.example',
      exp: Math.floor((now + 120_000) / 1000),
      iss: 'https://issuer.example',
      scope: 'items:admin',
      sub: 'env-subject',
    });

    const result = await inspectAuthStatus({
      appName: 'my-app',
      auth: authConfig,
      credentials: store,
      env: { MY_APP_TOKEN: envToken },
      now,
    });
    const status = authStatusOutputSchema.parse(result.unwrap());
    expect(status).toMatchObject({
      audience: 'https://api.example',
      authenticated: true,
      expired: false,
      expiresAt: now + 120_000,
      issuer: 'https://issuer.example',
      scopes: ['items:admin'],
      source: 'environment',
      sourceDetail: 'MY_APP_TOKEN',
      storage: 'memory',
      subject: 'env-subject',
    });
    expect(JSON.stringify(status)).not.toContain(envToken);
    expect(JSON.stringify(status)).not.toContain('login-token-secret');
  });

  test('reports flag source above environment and login sources', async () => {
    const store = createCredentialsMock();
    const now = 1_700_000_000_000;
    const envToken = makeJwt({ sub: 'env-subject' });

    const result = await inspectAuthStatus({
      appName: 'my-app',
      auth: authConfig,
      credentials: store,
      env: { MY_APP_TOKEN: envToken },
      flag: {
        label: '--token',
        permit: {
          actors: [],
          admission: { by: 'resolvePermitFromToken', kind: 'verified' },
          expiresAt: now + 30_000,
          id: 'flag-user',
          issuer: 'https://issuer.example',
          scopes: ['items:write'],
        },
      },
      now,
    });
    const status = authStatusOutputSchema.parse(result.unwrap());
    expect(status).toMatchObject({
      authenticated: true,
      expired: false,
      expiresAt: now + 30_000,
      issuer: 'https://issuer.example',
      scopes: ['items:write'],
      source: 'flag',
      sourceDetail: '--token',
      storage: 'memory',
      subject: 'flag-user',
      verified: true,
    });
    expect(JSON.stringify(status)).not.toContain(envToken);

    const asserted = await inspectAuthStatus({
      appName: 'my-app',
      auth: authConfig,
      credentials: store,
      flag: {
        label: '--permit',
        permit: {
          actors: [],
          admission: { by: 'permitFlag', kind: 'asserted' },
          id: 'asserted-user',
          scopes: ['items:read'],
        },
      },
      now,
    });
    expect(authStatusOutputSchema.parse(asserted.unwrap())).toMatchObject({
      authenticated: true,
      source: 'flag',
      sourceDetail: '--permit',
      subject: 'asserted-user',
      verified: false,
    });
  });

  test('reports configured custom JWT scopesClaim for environment, workload, and login tokens', async () => {
    const store = createCredentialsMock();
    const customAuth = {
      ...authConfig,
      scopesClaim: 'scp',
    } satisfies AuthResourceConfig;
    const now = 1_700_000_000_000;
    const envToken = makeJwt({
      scp: 'items:read items:export',
      sub: 'scp-env-user',
    });

    const envResult = await readStatus({
      appName: 'my-app',
      auth: customAuth,
      credentials: store,
      env: { MY_APP_TOKEN: envToken },
      now,
    });
    expect(envResult.scopes).toEqual(['items:read', 'items:export']);

    const workloadToken = makeJwt({
      scp: ['deploy:preview', 'deploy:run'],
      sub: 'scp-workload',
    });
    const workloadResult = await readStatus({
      appName: 'my-app',
      auth: customAuth,
      credentials: store,
      now,
      workload: { token: workloadToken },
    });
    expect(workloadResult.scopes).toEqual(['deploy:preview', 'deploy:run']);
  });

  test('reports workload source from app workload token and workload actor claim without false GHA OIDC sign-in', async () => {
    const store = createCredentialsMock();
    const now = 1_700_000_000_000;

    const workloadToken = makeJwt({
      aud: 'https://api.example',
      exp: Math.floor((now + 90_000) / 1000),
      iss: 'https://workload.example',
      scope: 'deploy:run',
      sub: 'repo:outfitter-dev/trails:ref:refs/heads/main',
    });
    const explicitWorkload = await readStatus({
      appName: 'my-app',
      auth: authConfig,
      credentials: store,
      env: {
        MY_APP_TOKEN: makeJwt({ sub: 'env-user' }),
        MY_APP_WORKLOAD_TOKEN: workloadToken,
      },
      now,
    });
    expect(explicitWorkload).toMatchObject({
      authenticated: true,
      issuer: 'https://workload.example',
      scopes: ['deploy:run'],
      source: 'workload',
      sourceDetail: 'MY_APP_WORKLOAD_TOKEN',
      subject: 'repo:outfitter-dev/trails:ref:refs/heads/main',
    });
    expect(JSON.stringify(explicitWorkload)).not.toContain(workloadToken);

    const actorWorkloadToken = makeJwt({
      act: { kind: 'workload', sub: 'runner-1' },
      sub: 'workload-actor-sub',
    });
    const actorWorkload = await readStatus({
      appName: 'my-app',
      auth: authConfig,
      credentials: store,
      env: { MY_APP_TOKEN: actorWorkloadToken },
      now,
    });
    expect(actorWorkload).toMatchObject({
      authenticated: true,
      source: 'workload',
      sourceDetail: 'MY_APP_TOKEN',
      subject: 'workload-actor-sub',
    });
    expect(JSON.stringify(actorWorkload)).not.toContain(actorWorkloadToken);

    const ghaTokenSecret = 'actions-id-token-request-secret';
    const ghaUnauthenticated = await readStatus({
      appName: 'my-app',
      auth: authConfig,
      credentials: store,
      env: {
        ACTIONS_ID_TOKEN_REQUEST_TOKEN: ghaTokenSecret,
        ACTIONS_ID_TOKEN_REQUEST_URL: 'https://oidc.example/token',
      },
      now,
    });
    expect(ghaUnauthenticated).toMatchObject({
      audience: 'https://api.example',
      authenticated: false,
      scopes: [],
      storage: 'memory',
    });
    expect(ghaUnauthenticated.source).toBeUndefined();
    expect(JSON.stringify(ghaUnauthenticated)).not.toContain(ghaTokenSecret);

    await store.set(credentialKey, {
      accessToken: 'stored-login-token',
      expiresAt: now + 60_000,
      scopes: ['items:read'],
      tokenType: 'Bearer',
    });
    const ghaPreservesLogin = await readStatus({
      appName: 'my-app',
      auth: authConfig,
      credentials: store,
      env: {
        ACTIONS_ID_TOKEN_REQUEST_TOKEN: ghaTokenSecret,
        ACTIONS_ID_TOKEN_REQUEST_URL: 'https://oidc.example/token',
      },
      now,
    });
    expect(ghaPreservesLogin).toMatchObject({
      authenticated: true,
      source: 'login',
      sourceDetail: 'credentials',
    });
    expect(JSON.stringify(ghaPreservesLogin)).not.toContain(ghaTokenSecret);
    expect(JSON.stringify(ghaPreservesLogin)).not.toContain(
      'stored-login-token'
    );
  });

  test('reports keychain, 0600 file fallback, custom store adapters, and cleanup warnings', async () => {
    const directory = await temporary();
    const native = memoryKeychain();
    const keychainStore = createCredentialsStore({
      directory,
      keychain: native,
    });
    await keychainStore.set(credentialKey, {
      accessToken: 'keychain-secret',
      scopes: ['items:read'],
      tokenType: 'Bearer',
    });
    const keychainStatus = await readStatus({
      auth: authConfig,
      credentials: keychainStore,
    });
    expect(keychainStatus).toMatchObject({
      authenticated: true,
      fileFallback: false,
      source: 'login',
      storage: 'keychain',
      storageDetail: 'OS keychain',
    });
    expect(JSON.stringify(keychainStatus)).not.toContain('keychain-secret');

    const fallbackDirectory = join(await temporary(), 'credentials');
    const fallbackStore = createCredentialsStore({
      directory: fallbackDirectory,
      keychain: unavailableKeychain(),
    });
    await fallbackStore.set(credentialKey, {
      accessToken: 'file-secret',
      scopes: ['items:read'],
      tokenType: 'Bearer',
    });
    const fallbackStatus = await readStatus({
      auth: authConfig,
      credentials: fallbackStore,
    });
    expect(fallbackStatus).toMatchObject({
      authenticated: true,
      fileFallback: true,
      source: 'login',
      storage: 'file',
    });
    expect(fallbackStatus.storageDetail).toContain('0600 file fallback');
    expect(JSON.stringify(fallbackStatus)).not.toContain('file-secret');

    const emptyFallback = createCredentialsStore({
      directory: join(await temporary(), 'empty-fallback'),
      keychain: unavailableKeychain(),
    });
    const emptyFallbackStatus = await readStatus({
      auth: authConfig,
      credentials: emptyFallback,
    });
    expect(emptyFallbackStatus).toMatchObject({
      authenticated: false,
      fileFallback: true,
      storage: 'file',
    });
    expect(emptyFallbackStatus.storageDetail).toContain('0600 file fallback');

    const customMock = createCredentialsMock();
    const customDefinition = credentials('credentials', {
      adapters: {
        '1password': () => ({
          cleanupError: new PermitError(
            'Native credentials saved; obsolete file credentials could not be cleared'
          ),
          delete: (key) => customMock.delete(key),
          get: (key) => customMock.get(key),
          set: (key, value) => customMock.set(key, value),
          storage: '1password',
        }),
      },
    });
    const customStore = customDefinition
      .create({
        config: { adapter: '1password', service: 'dev.ontrails.credentials' },
        cwd: directory,
        env: {},
        workspaceRoot: directory,
      })
      .unwrap();
    await customStore.set(credentialKey, {
      accessToken: 'op-secret',
      scopes: ['items:read'],
      tokenType: 'Bearer',
    });
    const customStatus = await readStatus({
      auth: authConfig,
      credentials: customStore,
    });
    expect(customStatus).toMatchObject({
      authenticated: true,
      cleanupWarning:
        'Native credentials saved; obsolete file credentials could not be cleared',
      fileFallback: false,
      source: 'login',
      storage: '1password',
      storageDetail: 'custom store (1password)',
    });
    expect(JSON.stringify(customStatus)).not.toContain('op-secret');
  });

  test('surfaces locked keychain errors instead of falling back, while keeping flag/env diagnosis working', async () => {
    const lockedStore = createCredentialsStore({
      directory: await temporary(),
      keychain: lockedKeychain('locked-secret-diagnostic'),
    });

    const withoutOverride = await inspectAuthStatus({
      auth: authConfig,
      credentials: lockedStore,
    });
    expect(withoutOverride.isErr()).toBe(true);
    if (withoutOverride.isErr()) {
      expect(withoutOverride.error).toBeInstanceOf(PermitError);
      expect(JSON.stringify(withoutOverride.error)).not.toContain(
        'locked-secret-diagnostic'
      );
    }

    const withEnv = await readStatus({
      appName: 'my-app',
      auth: authConfig,
      credentials: lockedStore,
      env: { MY_APP_TOKEN: 'env-opaque-secret' },
    });
    expect(withEnv).toMatchObject({
      authenticated: true,
      source: 'environment',
      sourceDetail: 'MY_APP_TOKEN',
      storage: 'keychain',
      storageError: 'Credential storage operation failed',
    });
    expect(JSON.stringify(withEnv)).not.toContain('env-opaque-secret');
    expect(JSON.stringify(withEnv)).not.toContain('locked-secret-diagnostic');
  });
});
