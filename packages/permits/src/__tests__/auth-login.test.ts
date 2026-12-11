import { expect, test } from 'bun:test';
import {
  AUTH_LOGIN_META_KEY,
  Result,
  executeTrail,
  resolveResourceConfig,
  topo,
} from '@ontrails/core';

import {
  authLogin,
  authLoginHostResource,
  authLogoutHostResource,
  authLogoutReceiptSchema,
  authStatusHostResource,
  authStatusOutputSchema,
  getAuthLoginConfiguration,
  validatePermits,
} from '../index.js';
import type { AuthLoginModule } from '../auth-login.js';
import type { AuthResourceConfig } from '../auth-resource.js';

const config = {
  adapter: 'jwt',
  audience: 'https://app.example',
  issuer: 'https://issuer.example',
  login: {
    clientId: 'native-client',
    grantTypes: ['authorization_code'],
    redirectUris: ['http://127.0.0.1/callback'],
    resource: 'https://app.example',
    scopes: ['read'],
  },
} satisfies AuthResourceConfig;

const requireLogin = (module: AuthLoginModule) => {
  if (module.login === undefined) {
    throw new Error('Expected an eligible login trail');
  }
  return module.login;
};

const requireLogout = (module: AuthLoginModule) => {
  if (module.logout === undefined) {
    throw new Error('Expected an eligible logout trail');
  }
  return module.logout;
};

const requireStatus = (module: AuthLoginModule) => {
  if (module.status === undefined) {
    throw new Error('Expected an eligible status trail');
  }
  return module.status;
};

test('eligible static auth config contributes canonical CLI-only login, logout and status trails', () => {
  const module = authLogin(config);
  const graph = topo('app', module);
  expect(graph.list().map((value) => value.id)).toEqual([
    'auth.login',
    'auth.logout',
    'auth.status',
  ]);
  expect(module.login?.allowedSurfaces).toEqual(['cli']);
  expect(module.login?.resources).toContain(module.auth);
  expect(module.logout?.allowedSurfaces).toEqual(['cli']);
  expect(module.logout?.intent).toBe('write');
  expect(module.logout?.permit).toBe('public');
  expect(module.logout?.output).toBe(authLogoutReceiptSchema);
  expect(module.logout?.resources).toContain(module.auth);
  expect(validatePermits(graph.list())).toEqual([]);
  expect(module.status?.allowedSurfaces).toEqual(['cli']);
  expect(module.status?.intent).toBe('read');
  expect(module.status?.permit).toBe('public');
  expect(module.status?.output).toBe(authStatusOutputSchema);
  expect(module.status?.resources).toContain(module.auth);
  expect(getAuthLoginConfiguration(requireLogin(module))).toEqual(config);
  expect(getAuthLoginConfiguration(requireLogout(module))).toEqual(config);
  expect(getAuthLoginConfiguration(requireStatus(module))).toEqual(config);
  expect(resolveResourceConfig(module.auth).unwrap()).toEqual(config);
});

test('ineligible config has no trail and runtime overrides cannot add it', () => {
  const module = authLogin({ adapter: 'none' });
  expect(topo('app', module).list()).toEqual([]);
  expect(resolveResourceConfig(module.auth, { auth: config }).isErr()).toBe(
    true
  );
  const eligible = authLogin(config);
  expect(
    resolveResourceConfig(eligible.auth, { auth: { adapter: 'none' } }).isErr()
  ).toBe(true);
});

test('grant support does not decide static graph membership', () => {
  const module = authLogin({
    ...config,
    login: { ...config.login, grantTypes: ['refresh_token'] },
  });
  const graph = topo('app', module);
  expect(graph.has('auth.login')).toBe(true);
  expect(graph.has('auth.logout')).toBe(true);
  expect(graph.has('auth.status')).toBe(true);
});

test('execution refuses auth config that differs from the compiled factory context', async () => {
  const module = authLogin(config);
  const result = await executeTrail(
    requireLogin(module),
    {},
    {
      configValues: { auth: { adapter: 'none' } },
    }
  );
  expect(result.isErr()).toBe(true);
  if (result.isErr()) {
    expect(result.error.message).toContain(
      'configuration used to construct this topo'
    );
  }
});

test('login invokes the host resource with validated device input and returns a safe receipt', async () => {
  const module = authLogin(config);
  const receipt = {
    audience: 'https://app.example',
    clientId: 'native-client',
    issuer: 'https://issuer.example',
    scopes: ['read'],
    storage: 'memory',
  };
  let selectedDevice = false;
  const result = await executeTrail(
    requireLogin(module),
    { device: true },
    {
      resources: {
        [authLoginHostResource.id]: {
          execute: async (input: { device: boolean }) => {
            selectedDevice = input.device;
            return Result.ok(receipt);
          },
        },
      },
    }
  );
  expect(result.unwrap()).toEqual(receipt);
  expect(selectedDevice).toBe(true);
});

test('status invokes the status host resource and enforces static auth config', async () => {
  const module = authLogin(config);
  const mismatched = await executeTrail(
    requireStatus(module),
    {},
    {
      configValues: { auth: { adapter: 'none' } },
    }
  );
  expect(mismatched.isErr()).toBe(true);

  const expected = {
    audience: 'https://app.example',
    authenticated: true,
    clientId: 'native-client',
    fileFallback: false,
    issuer: 'https://issuer.example',
    scopes: ['read'],
    source: 'login' as const,
    sourceDetail: 'credentials',
    storage: 'memory',
    storageDetail: 'in-memory credentials mock',
    verified: false,
  };
  const result = await executeTrail(
    requireStatus(module),
    {},
    {
      resources: {
        [authStatusHostResource.id]: {
          execute: async () => Result.ok(expected),
        },
      },
    }
  );
  expect(result.unwrap()).toEqual(expected);
});

test('marks auth.login and auth.logout eligible via AUTH_LOGIN_META_KEY without injecting cli bindings', () => {
  const module = authLogin(config);
  const login = requireLogin(module);
  const logout = requireLogout(module);
  expect(login.meta?.[AUTH_LOGIN_META_KEY]).toMatchObject({
    audience: 'https://app.example',
    clientId: 'native-client',
    issuer: 'https://issuer.example',
  });
  expect(logout.meta?.[AUTH_LOGIN_META_KEY]).toMatchObject({
    audience: 'https://app.example',
    clientId: 'native-client',
    issuer: 'https://issuer.example',
  });
  expect('cli' in login ? login.cli : undefined).toBeUndefined();
  expect('cli' in logout ? logout.cli : undefined).toBeUndefined();

  const ineligible = authLogin({ adapter: 'none' });
  expect(ineligible.login).toBeUndefined();
  expect(ineligible.logout).toBeUndefined();
});

test('logout invokes the logout host resource and enforces static auth config', async () => {
  const module = authLogin(config);
  const mismatched = await executeTrail(
    requireLogout(module),
    {},
    {
      configValues: { auth: { adapter: 'none' } },
    }
  );
  expect(mismatched.isErr()).toBe(true);

  const expected = {
    cleared: true,
    outcome: 'revoked' as const,
    providerRevoked: true,
    revocationAttempted: true,
    revocationEndpoint: 'https://issuer.example/revoke',
    storage: 'memory',
    storageDetail: 'in-memory credentials mock',
  };
  const result = await executeTrail(
    requireLogout(module),
    {},
    {
      resources: {
        [authLogoutHostResource.id]: {
          execute: async () => Result.ok(expected),
        },
      },
    }
  );
  expect(result.unwrap()).toEqual(expected);
});

test('marks auth.login and auth.logout eligible via AUTH_LOGIN_META_KEY without injecting cli bindings', () => {
  const module = authLogin(config);
  const login = requireLogin(module);
  const logout = requireLogout(module);
  expect(login.meta?.[AUTH_LOGIN_META_KEY]).toMatchObject({
    audience: 'https://app.example',
    clientId: 'native-client',
    issuer: 'https://issuer.example',
  });
  expect(logout.meta?.[AUTH_LOGIN_META_KEY]).toMatchObject({
    audience: 'https://app.example',
    clientId: 'native-client',
    issuer: 'https://issuer.example',
  });
  expect('cli' in login ? login.cli : undefined).toBeUndefined();
  expect('cli' in logout ? logout.cli : undefined).toBeUndefined();

  const ineligible = authLogin({ adapter: 'none' });
  expect(ineligible.login).toBeUndefined();
  expect(ineligible.logout).toBeUndefined();
});
