import { expect, test } from 'bun:test';
import {
  Result,
  executeTrail,
  resolveResourceConfig,
  topo,
} from '@ontrails/core';

import {
  authLogin,
  authLoginHostResource,
  getAuthLoginConfiguration,
} from '../auth-login.js';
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

test('eligible static auth config contributes one canonical CLI-only login trail', () => {
  const module = authLogin(config);
  const graph = topo('app', module);
  expect(graph.list().map((value) => value.id)).toEqual(['auth.login']);
  expect(module.login?.allowedSurfaces).toEqual(['cli']);
  expect(module.login?.resources).toContain(module.auth);
  expect(getAuthLoginConfiguration(requireLogin(module))).toEqual(config);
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
  expect(topo('app', module).has('auth.login')).toBe(true);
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
