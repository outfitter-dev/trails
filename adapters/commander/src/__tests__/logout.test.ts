import { describe, expect, test } from 'bun:test';

import type { CliLoginOptions } from '@ontrails/cli';
import { surfaceOverlay, topo } from '@ontrails/core';
import type { OverlayEnvelopeLike, Result } from '@ontrails/core';
import { authLogin, authLogoutReceiptSchema } from '@ontrails/permits';
import type { AuthResourceConfig } from '@ontrails/permits';
import {
  createCredentialsMock,
  credentials,
} from '@ontrails/permits/credentials';

import { createProgram } from '../surface.js';
import { overrideExit } from './override-exit.js';

const authConfiguration = (): AuthResourceConfig => ({
  adapter: 'jwt',
  audience: 'https://api.example',
  issuer: 'https://issuer.example',
  login: {
    clientId: 'cli-fixture',
    grantTypes: ['authorization_code', 'refresh_token'],
    redirectUris: ['http://127.0.0.1/callback'],
    resource: 'https://api.example',
    scopes: ['items:read'],
  },
});

const credentialKey = {
  audience: 'https://api.example',
  clientId: 'cli-fixture',
  issuer: 'https://issuer.example',
};

const jsonResponse = (body: unknown, status = 200): Response =>
  Response.json(body, { status });

const createLogoutProgram = (options: {
  readonly cliShortcuts?: boolean;
  readonly configValues?: Readonly<Record<string, Record<string, unknown>>>;
  readonly login?: CliLoginOptions;
  readonly overlays?: readonly OverlayEnvelopeLike[];
}) => {
  const receipts: Result<unknown, Error>[] = [];
  const graph = topo('logout-fixture', authLogin(authConfiguration()));
  const program = createProgram(graph, {
    ...(options.cliShortcuts === undefined
      ? {}
      : { cliShortcuts: options.cliShortcuts }),
    ...(options.configValues === undefined
      ? {}
      : { configValues: options.configValues }),
    login: options.login,
    onResult: (context) => {
      receipts.push(context.result);
      return Promise.resolve();
    },
    ...(options.overlays === undefined ? {} : { overlays: options.overlays }),
  });
  return { graph, program, receipts };
};

describe('generated app auth logout', () => {
  test('help renders auth logout without touching credentials or issuer discovery', () => {
    const { program } = createLogoutProgram({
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
          storage: 'mock',
        },
        fetch: async () => {
          throw new Error('Help must not fetch discovery');
        },
      },
    });
    const authCommand = program.commands.find(
      (command) => command.name() === 'auth'
    );
    const logoutCommand = authCommand?.commands.find(
      (command) => command.name() === 'logout'
    );
    expect(logoutCommand?.helpInformation()).toContain('Usage:');
  });

  test('auth logout revokes at mock issuer and prints JSON receipt without caller presets', async () => {
    const store = createCredentialsMock();
    await store.set(credentialKey, {
      accessToken: 'cli-access-secret',
      refreshToken: 'cli-refresh-secret',
      tokenType: 'Bearer',
    });

    const stderr: string[] = [];
    const chunks: string[] = [];
    const originalWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array): boolean => {
      chunks.push(
        typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
      );
      return true;
    }) as typeof process.stdout.write;

    const revoked: string[] = [];
    try {
      const graph = topo('default-logout', authLogin(authConfiguration()));
      const program = createProgram(graph, {
        login: {
          credentials: store,
          fetch: async (input, init) => {
            const url = typeof input === 'string' ? input : input.toString();
            if (url.endsWith('/.well-known/openid-configuration')) {
              return jsonResponse({
                issuer: 'https://issuer.example',
                revocation_endpoint: 'https://issuer.example/revoke',
                token_endpoint: 'https://issuer.example/token',
              });
            }
            const params = new URLSearchParams(String(init?.body ?? ''));
            revoked.push(
              `${params.get('token_type_hint')}=${params.get('token')}`
            );
            return new Response(null, { status: 200 });
          },
          write: (message) => {
            stderr.push(message);
          },
        },
      });
      await program.parseAsync(['node', 'app', 'auth', 'logout', '--json']);
    } finally {
      process.stdout.write = originalWrite;
    }

    const receipt = authLogoutReceiptSchema.parse(JSON.parse(chunks.join('')));
    expect(receipt).toEqual({
      accessRevoked: true,
      cleared: true,
      outcome: 'revoked',
      providerRevoked: true,
      refreshRevoked: true,
      revocationAttempted: true,
      revocationEndpoint: 'https://issuer.example/revoke',
      storage: 'memory',
      storageDetail: 'in-memory credentials mock',
    });
    expect(revoked).toEqual([
      'refresh_token=cli-refresh-secret',
      'access_token=cli-access-secret',
    ]);
    expect(await store.get(credentialKey)).toBeNull();
    expect(stderr.join('')).toContain('revoked stored credentials');
  });

  test('auth logout clears local credentials when issuer lacks revocation endpoint', async () => {
    const store = createCredentialsMock();
    await store.set(credentialKey, {
      accessToken: 'local-only-secret',
      tokenType: 'Bearer',
    });
    const stderr: string[] = [];
    const { program, receipts } = createLogoutProgram({
      login: {
        credentials: store,
        fetch: async () =>
          jsonResponse({
            issuer: 'https://issuer.example',
            token_endpoint: 'https://issuer.example/token',
          }),
        write: (message) => {
          stderr.push(message);
        },
      },
    });
    await program.parseAsync(['node', 'app', 'auth', 'logout']);
    const receipt = authLogoutReceiptSchema.parse(receipts[0]?.unwrap());
    expect(receipt).toEqual({
      cleared: true,
      outcome: 'local_only',
      providerRevoked: false,
      revocationAttempted: false,
      storage: 'memory',
      storageDetail: 'in-memory credentials mock',
    });
    expect(await store.get(credentialKey)).toBeNull();
    expect(stderr.join('')).toContain('cleared local credentials only');
  });

  test('resolves declared custom credentials adapters on logout without pre-materialization', async () => {
    const base = createCredentialsMock();
    const adapterStore = {
      delete: base.delete,
      get: base.get,
      set: base.set,
      storage: '1password',
    };
    await adapterStore.set(credentialKey, {
      accessToken: 'onepassword-logout-token',
      tokenType: 'Bearer',
    });
    const customCredentials = credentials('credentials', {
      adapters: { '1password': () => adapterStore },
    });
    const receipts: Result<unknown, Error>[] = [];
    const graph = topo('custom-logout-app', authLogin(authConfiguration()), {
      store: customCredentials,
    });
    const program = createProgram(graph, {
      configValues: { credentials: { adapter: '1password' } },
      login: {
        fetch: async () =>
          jsonResponse({
            issuer: 'https://issuer.example',
            token_endpoint: 'https://issuer.example/token',
          }),
        write: () => {},
      },
      onResult: (context) => {
        receipts.push(context.result);
        return Promise.resolve();
      },
    });
    await program.parseAsync(['node', 'app', 'auth', 'logout']);
    const receipt = authLogoutReceiptSchema.parse(receipts[0]?.unwrap());
    expect(receipt).toMatchObject({
      cleared: true,
      outcome: 'local_only',
      providerRevoked: false,
      storage: '1password',
      storageDetail: 'custom store (1password)',
    });
    expect(await adapterStore.get(credentialKey)).toBeNull();
  });

  test('rejects --dry-run before issuer discovery or credential clearing', async () => {
    const store = createCredentialsMock();
    await store.set(credentialKey, {
      accessToken: 'dry-run-preserved-token',
      tokenType: 'Bearer',
    });
    let touched = false;
    const { program, receipts } = createLogoutProgram({
      login: {
        credentials: {
          ...store,
          delete: async () => {
            touched = true;
          },
        },
        fetch: async () => {
          touched = true;
          throw new Error('Must not fetch on --dry-run');
        },
      },
    });
    overrideExit(program);

    await expect(
      program.parseAsync(['node', 'app', 'auth', 'logout', '--dry-run'])
    ).rejects.toThrow("unknown option '--dry-run'");

    expect(touched).toBe(false);
    expect(receipts).toEqual([]);
    expect(await store.get(credentialKey)).not.toBeNull();
  });

  test('top-level logout shortcut executes auth.logout and respects opt-out and static eligibility', async () => {
    const store = createCredentialsMock();
    await store.set(credentialKey, {
      accessToken: 'shortcut-access',
      refreshToken: 'shortcut-refresh',
      tokenType: 'Bearer',
    });
    const { program, receipts } = createLogoutProgram({
      login: {
        credentials: store,
        fetch: async (input) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/.well-known/openid-configuration')) {
            return jsonResponse({
              issuer: 'https://issuer.example',
              revocation_endpoint: 'https://issuer.example/revoke',
              token_endpoint: 'https://issuer.example/token',
            });
          }
          return new Response(null, { status: 200 });
        },
        write: () => {},
      },
    });
    await program.parseAsync(['node', 'app', 'logout']);
    expect(authLogoutReceiptSchema.parse(receipts[0]?.unwrap())).toMatchObject({
      cleared: true,
      outcome: 'revoked',
      providerRevoked: true,
    });
    expect(await store.get(credentialKey)).toBeNull();

    const optedOut = createLogoutProgram({
      login: {
        credentials: createCredentialsMock(),
        write: () => {},
      },
      overlays: [surfaceOverlay({ cliShortcuts: false })],
    });
    optedOut.program.exitOverride();
    await expect(
      optedOut.program.parseAsync(['node', 'app', 'logout'])
    ).rejects.toThrow();
    await optedOut.program.parseAsync(['node', 'app', 'auth', 'logout']);
    expect(
      authLogoutReceiptSchema.parse(optedOut.receipts[0]?.unwrap()).outcome
    ).toBe('not_logged_in');

    const ineligible = createProgram(
      topo('ineligible-logout', authLogin({ adapter: 'none' })),
      { onResult: async () => {} }
    );
    expect(ineligible.commands.map((command) => command.name())).not.toContain(
      'logout'
    );
  });

  test('preserves existing explicit logout surface alias without colliding with derived shortcut', async () => {
    const store = createCredentialsMock();
    await store.set(credentialKey, {
      accessToken: 'explicit-alias-access',
      refreshToken: 'explicit-alias-refresh',
      tokenType: 'Bearer',
    });
    const { program, receipts } = createLogoutProgram({
      login: {
        credentials: store,
        fetch: async (input) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url.endsWith('/.well-known/openid-configuration')) {
            return jsonResponse({
              issuer: 'https://issuer.example',
              revocation_endpoint: 'https://issuer.example/revoke',
              token_endpoint: 'https://issuer.example/token',
            });
          }
          return new Response(null, { status: 200 });
        },
        write: () => {},
      },
      overlays: [surfaceOverlay({ cli: { logout: 'auth.logout' } })],
    });
    await program.parseAsync(['node', 'app', 'logout']);
    expect(authLogoutReceiptSchema.parse(receipts[0]?.unwrap())).toMatchObject({
      cleared: true,
      outcome: 'revoked',
      providerRevoked: true,
    });
    expect(await store.get(credentialKey)).toBeNull();
  });
});
