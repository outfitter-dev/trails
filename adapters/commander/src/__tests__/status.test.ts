import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { CliLaunchCredentials, CliLoginOptions } from '@ontrails/cli';
import { outputModePreset, tokenPreset } from '@ontrails/cli';
import { createTrailContext, topo } from '@ontrails/core';
import type { Result } from '@ontrails/core';
import { authLogin, authStatusOutputSchema } from '@ontrails/permits';
import type { AuthResourceConfig } from '@ontrails/permits';
import {
  createCredentialsMock,
  credentials,
} from '@ontrails/permits/credentials';

import { createProgram } from '../surface.js';

const directories: string[] = [];
const temporary = async (): Promise<string> => {
  const directory = await mkdtemp(join(tmpdir(), 'trails-cli-status-'));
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

const encodeJwtPart = (value: unknown): string =>
  Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

const signHs256Jwt = async (
  payload: Readonly<Record<string, unknown>>,
  secret: string
): Promise<string> => {
  const data = `${encodeJwtPart({ alg: 'HS256', typ: 'JWT' })}.${encodeJwtPart(payload)}`;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { hash: 'SHA-256', name: 'HMAC' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(data)
  );
  return `${data}.${Buffer.from(signature).toString('base64url')}`;
};

const makeJwt = (payload: Readonly<Record<string, unknown>>): string =>
  `${encodeJwtPart({ alg: 'RS256', typ: 'JWT' })}.${encodeJwtPart(payload)}.fixture-sig`;

const authConfiguration = (secret?: string): AuthResourceConfig => ({
  adapter: 'jwt',
  audience: 'https://api.example',
  issuer: 'https://issuer.example',
  login: {
    clientId: 'cli-fixture',
    grantTypes: ['authorization_code', 'refresh_token'],
    redirectUris: ['http://127.0.0.1:0/callback'],
    resource: 'https://api.example',
    scopes: ['items:read'],
  },
  ...(secret === undefined ? {} : { secret }),
});

const credentialKey = {
  audience: 'https://api.example',
  clientId: 'cli-fixture',
  issuer: 'https://issuer.example',
};

const createStatusProgram = (
  auth: AuthResourceConfig,
  options: {
    readonly configValues?: Readonly<Record<string, Record<string, unknown>>>;
    readonly env?: Record<string, string | undefined>;
    readonly launchCredentials?: CliLaunchCredentials;
    readonly login?: CliLoginOptions;
    readonly withTokenFlag?: boolean;
  } = {}
) => {
  const receipts: Result<unknown, Error>[] = [];
  const graph = topo('status-fixture', authLogin(auth));
  const program = createProgram(graph, {
    ...(options.configValues === undefined
      ? {}
      : { configValues: options.configValues }),
    ...(options.env === undefined
      ? {}
      : { createContext: () => createTrailContext({ env: options.env }) }),
    ...(options.launchCredentials === undefined
      ? {}
      : { launchCredentials: options.launchCredentials }),
    login: options.login,
    onResult: (context) => {
      receipts.push(context.result);
      return Promise.resolve();
    },
    presets: options.withTokenFlag
      ? [outputModePreset(), tokenPreset()]
      : [outputModePreset()],
  });
  return { graph, program, receipts };
};

describe('generated app auth status', () => {
  test('help renders auth status without touching credentials or storage', () => {
    const app = createStatusProgram(authConfiguration(), {
      login: {
        credentials: {
          delete: () => {
            throw new Error('Help must not touch credentials');
          },
          get: () => {
            throw new Error('Help must not read credentials');
          },
          set: () => {
            throw new Error('Help must not write credentials');
          },
          storage: 'memory',
        },
      },
    });
    const group = app.program.commands.find(
      (command) => command.name() === 'auth'
    );
    const command = group?.commands.find((entry) => entry.name() === 'status');
    expect(command).toBeDefined();
    expect(command?.helpInformation()).toContain('--json');
    expect(app.graph.trails.has('auth.status')).toBe(true);
  });

  test('reports login, environment, flag, and workload sources through Commander', async () => {
    const secret = 'hs256-fixture-secret';
    const store = createCredentialsMock();
    const loginToken = makeJwt({
      exp: Math.floor((Date.now() + 60_000) / 1000),
      sub: 'logged-in-user',
    });
    await store.set(credentialKey, {
      accessToken: loginToken,
      refreshToken: 'refresh-secret-value',
      scopes: ['items:read'],
      tokenType: 'Bearer',
    });

    const loggedInApp = createStatusProgram(authConfiguration(), {
      login: { credentials: store },
    });
    await loggedInApp.program.parseAsync([
      'node',
      'app',
      'auth',
      'status',
      '--json',
    ]);
    const loginStatus = authStatusOutputSchema.parse(
      loggedInApp.receipts[0]?.unwrap()
    );
    expect(loginStatus).toMatchObject({
      authenticated: true,
      clientId: 'cli-fixture',
      fileFallback: false,
      hasRefreshToken: true,
      issuer: 'https://issuer.example',
      scopes: ['items:read'],
      source: 'login',
      storage: 'memory',
      subject: 'logged-in-user',
    });
    expect(JSON.stringify(loginStatus)).not.toContain(loginToken);
    expect(JSON.stringify(loginStatus)).not.toContain('refresh-secret-value');

    const envToken = makeJwt({
      exp: Math.floor((Date.now() + 60_000) / 1000),
      scope: 'items:read items:write',
      sub: 'env-user',
    });
    const envApp = createStatusProgram(authConfiguration(), {
      env: { STATUS_FIXTURE_TOKEN: envToken },
      login: { credentials: store },
    });
    await envApp.program.parseAsync(['node', 'app', 'auth', 'status']);
    const envStatus = authStatusOutputSchema.parse(
      envApp.receipts[0]?.unwrap()
    );
    expect(envStatus).toMatchObject({
      authenticated: true,
      scopes: ['items:read', 'items:write'],
      source: 'environment',
      sourceDetail: 'STATUS_FIXTURE_TOKEN',
      storage: 'memory',
      subject: 'env-user',
    });
    expect(JSON.stringify(envStatus)).not.toContain(envToken);

    const flagToken = await signHs256Jwt(
      {
        aud: 'https://api.example',
        exp: Math.floor((Date.now() + 60_000) / 1000),
        iss: 'https://issuer.example',
        scope: 'items:admin',
        sub: 'flag-user',
      },
      secret
    );
    const flagApp = createStatusProgram(authConfiguration(secret), {
      env: { STATUS_FIXTURE_TOKEN: envToken },
      login: { credentials: store },
      withTokenFlag: true,
    });
    await flagApp.program.parseAsync([
      'node',
      'app',
      'auth',
      'status',
      '--token',
      flagToken,
    ]);
    const flagStatus = authStatusOutputSchema.parse(
      flagApp.receipts[0]?.unwrap()
    );
    expect(flagStatus).toMatchObject({
      authenticated: true,
      issuer: 'https://issuer.example',
      scopes: ['items:admin'],
      source: 'flag',
      sourceDetail: '--token',
      storage: 'memory',
      subject: 'flag-user',
      verified: true,
    });
    expect(JSON.stringify(flagStatus)).not.toContain(flagToken);

    const workloadToken = makeJwt({
      exp: Math.floor((Date.now() + 60_000) / 1000),
      scope: 'ci:deploy',
      sub: 'ci-workload',
    });
    const workloadApp = createStatusProgram(authConfiguration(), {
      env: { STATUS_FIXTURE_WORKLOAD_TOKEN: workloadToken },
      login: { credentials: store },
    });
    await workloadApp.program.parseAsync(['node', 'app', 'auth', 'status']);
    const workloadStatus = authStatusOutputSchema.parse(
      workloadApp.receipts[0]?.unwrap()
    );
    expect(workloadStatus).toMatchObject({
      authenticated: true,
      scopes: ['ci:deploy'],
      source: 'workload',
      sourceDetail: 'STATUS_FIXTURE_WORKLOAD_TOKEN',
      storage: 'memory',
      subject: 'ci-workload',
    });
    expect(JSON.stringify(workloadStatus)).not.toContain(workloadToken);
  });

  test('reports the launch identity ahead of ambient credentials, and a flag replaces it', async () => {
    const secret = 'hs256-launch-secret';
    const sign = async (sub: string): Promise<string> =>
      await signHs256Jwt(
        {
          aud: 'https://api.example',
          exp: Math.floor((Date.now() + 60_000) / 1000),
          iss: 'https://issuer.example',
          scope: 'items:read',
          sub,
        },
        secret
      );
    const app = createStatusProgram(authConfiguration(secret), {
      env: { STATUS_FIXTURE_TOKEN: makeJwt({ sub: 'env-user' }) },
      launchCredentials: { token: await sign('launch-user') },
      login: { credentials: createCredentialsMock() },
      withTokenFlag: true,
    });

    await app.program.parseAsync(['node', 'app', 'auth', 'status', '--json']);
    await app.program.parseAsync([
      'node',
      'app',
      'auth',
      'status',
      '--json',
      '--token',
      await sign('flag-user'),
    ]);

    const [launch, flag] = app.receipts.map((receipt) =>
      authStatusOutputSchema.parse(receipt.unwrap())
    );
    expect(launch).toMatchObject({
      authenticated: true,
      source: 'launch',
      sourceDetail: 'launchCredentials.token',
      subject: 'launch-user',
      verified: true,
    });
    expect(flag).toMatchObject({
      source: 'flag',
      sourceDetail: '--token',
      subject: 'flag-user',
    });
  });

  test('reports keychain and 0600 file fallback through the materialized credentials resource', async () => {
    const directory = await temporary();
    const original = Bun.secrets;
    const keychainPayload = JSON.stringify({
      accessToken: 'keychain-secret-token',
      scopes: ['items:read'],
      tokenType: 'Bearer',
    });
    Object.defineProperty(Bun, 'secrets', {
      value: {
        delete: () => Promise.resolve(false),
        get: () => Promise.resolve(keychainPayload),
        set: () => Promise.resolve(),
      },
    });
    try {
      const keychainApp = createStatusProgram(authConfiguration(), {
        configValues: {
          credentials: { directory, service: 'dev.ontrails.status-fixture' },
        },
      });
      await keychainApp.program.parseAsync(['node', 'app', 'auth', 'status']);
      const keychainStatus = authStatusOutputSchema.parse(
        keychainApp.receipts[0]?.unwrap()
      );
      expect(keychainStatus).toMatchObject({
        authenticated: true,
        fileFallback: false,
        source: 'login',
        storage: 'keychain',
        storageDetail: 'OS keychain',
      });
      expect(JSON.stringify(keychainStatus)).not.toContain(
        'keychain-secret-token'
      );

      Object.defineProperty(Bun, 'secrets', {
        value: {
          delete: () =>
            Promise.reject(
              Object.assign(new Error('libsecret not available'), {
                code: 'ERR_SECRETS_PLATFORM_ERROR',
              })
            ),
          get: () =>
            Promise.reject(
              Object.assign(new Error('libsecret not available'), {
                code: 'ERR_SECRETS_PLATFORM_ERROR',
              })
            ),
          set: () =>
            Promise.reject(
              Object.assign(new Error('libsecret not available'), {
                code: 'ERR_SECRETS_PLATFORM_ERROR',
              })
            ),
        },
      });
      const fallbackApp = createStatusProgram(authConfiguration(), {
        configValues: {
          credentials: {
            directory: join(directory, 'fallback'),
            service: 'dev.ontrails.status-fixture',
          },
        },
      });
      await fallbackApp.program.parseAsync(['node', 'app', 'auth', 'status']);
      const fallbackStatus = authStatusOutputSchema.parse(
        fallbackApp.receipts[0]?.unwrap()
      );
      expect(fallbackStatus).toMatchObject({
        authenticated: false,
        fileFallback: true,
        storage: 'file',
      });
      expect(fallbackStatus.storageDetail).toContain('0600 file fallback');
    } finally {
      Object.defineProperty(Bun, 'secrets', { value: original });
    }
  });

  test('auth status --json works without caller-supplied presets', async () => {
    const store = createCredentialsMock();
    const graph = topo('default-status', authLogin(authConfiguration()));
    const chunks: string[] = [];
    const originalWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array): boolean => {
      chunks.push(
        typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
      );
      return true;
    }) as typeof process.stdout.write;
    try {
      const program = createProgram(graph, {
        login: { credentials: store },
      });
      await program.parseAsync(['node', 'app', 'auth', 'status', '--json']);
    } finally {
      process.stdout.write = originalWrite;
    }
    const parsed = authStatusOutputSchema.parse(JSON.parse(chunks.join('')));
    expect(parsed).toMatchObject({
      authenticated: false,
      storage: 'memory',
    });
  });

  test('resolves declared custom credentials adapters from topo without pre-materialization', async () => {
    const mockStore = createCredentialsMock();
    const adapterStore = {
      delete: mockStore.delete,
      get: mockStore.get,
      set: mockStore.set,
      storage: '1password',
    };
    await adapterStore.set(credentialKey, {
      accessToken: 'onepassword-secret-token',
      scopes: ['items:read'],
      tokenType: 'Bearer',
    });
    const customCredentials = credentials('credentials', {
      adapters: { '1password': () => adapterStore },
    });
    const receipts: Result<unknown, Error>[] = [];
    const graph = topo('custom-store-app', authLogin(authConfiguration()), {
      store: customCredentials,
    });
    const program = createProgram(graph, {
      configValues: { credentials: { adapter: '1password' } },
      onResult: (context) => {
        receipts.push(context.result);
        return Promise.resolve();
      },
    });
    await program.parseAsync(['node', 'app', 'auth', 'status', '--json']);
    const status = authStatusOutputSchema.parse(receipts[0]?.unwrap());
    expect(status).toMatchObject({
      authenticated: true,
      fileFallback: false,
      source: 'login',
      storage: '1password',
      storageDetail: 'custom store (1password)',
    });
    expect(JSON.stringify(status)).not.toContain('onepassword-secret-token');
  });
});
