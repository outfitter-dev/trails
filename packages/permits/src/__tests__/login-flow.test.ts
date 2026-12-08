import { describe, expect, test } from 'bun:test';

import { authResourceConfigSchema } from '../auth-resource.js';
import { selectLoginFlow } from '../login/flow.js';

const auth = () =>
  authResourceConfigSchema.parse({
    adapter: 'jwt',
    audience: 'https://resource.example',
    issuer: 'https://issuer.example',
    login: {
      clientId: 'public-native-client',
      grantTypes: [
        'authorization_code',
        'urn:ietf:params:oauth:grant-type:device_code',
      ],
      redirectUris: ['http://127.0.0.1/callback'],
      resource: 'https://resource.example/mcp',
    },
  });
const issuer = {
  authorization_endpoint: 'https://issuer.example/authorize',
  code_challenge_methods_supported: ['S256'],
  device_authorization_endpoint: 'https://issuer.example/device',
  grant_types_supported: [
    'authorization_code',
    'urn:ietf:params:oauth:grant-type:device_code',
  ],
  issuer: 'https://issuer.example',
  token_endpoint: 'https://issuer.example/token',
};
const browser = {
  canListenOnLoopback: true,
  canOpenBrowser: true,
  interactive: true,
};

describe('login flow selection', () => {
  test('keeps opaque verification audiences valid independently of login resource URLs', () => {
    expect(
      authResourceConfigSchema.safeParse({
        adapter: 'jwt',
        audience: 'opaque-audience',
        issuer: 'https://issuer.example',
      }).success
    ).toBe(true);
    const configured = auth();
    if (configured.adapter !== 'jwt' || !configured.login) {
      throw new Error('test config');
    }
    expect(
      authResourceConfigSchema.safeParse({
        ...configured,
        audience: 'opaque-audience',
        login: {
          ...configured.login,
          resource: 'https://resource.example/mcp',
        },
      }).success
    ).toBe(true);
    expect(
      authResourceConfigSchema.safeParse({
        ...configured,
        login: { ...configured.login, resource: 'opaque-audience' },
      }).success
    ).toBe(false);
  });

  test('rejects fixed redirect queries that collide with OAuth response fields', () => {
    const config = auth();
    if (config.adapter !== 'jwt' || !config.login) {
      throw new Error('test config');
    }
    const result = selectLoginFlow({
      auth: {
        ...config,
        login: {
          ...config.login,
          redirectUris: ['http://127.0.0.1/callback?state=fixed'],
        },
      },
      issuer,
      terminal: browser,
    });
    expect(result.isErr()).toBe(true);
  });

  test('uses PKCE when issuer, native registration and terminal all support it', () => {
    const result = selectLoginFlow({ auth: auth(), issuer, terminal: browser });
    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect(result.value.flow).toBe('authorization_code');
    }
  });

  test('an explicit device request needs the client registration as well as issuer support', () => {
    const config = auth();
    if (config.adapter !== 'jwt' || !config.login) {
      throw new Error('test config');
    }
    const result = selectLoginFlow({
      auth: {
        ...config,
        login: { ...config.login, grantTypes: ['authorization_code'] },
      },
      device: true,
      issuer,
      terminal: browser,
    });
    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.context?.['code']).toBe('client_grant_unavailable');
    }
  });

  test('does not silently fall back to device with a usable browser and no PKCE', () => {
    const result = selectLoginFlow({
      auth: auth(),
      issuer: { ...issuer, code_challenge_methods_supported: [] },
      terminal: browser,
    });
    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.message).toContain('--device');
    }
  });

  test('headless interactive sessions may use device authorization', () => {
    const result = selectLoginFlow({
      auth: auth(),
      issuer,
      terminal: { ...browser, canOpenBrowser: false },
    });
    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect(result.value.flow).toBe('device_code');
    }
  });

  test('unattended calls never start an interactive grant', () => {
    const result = selectLoginFlow({
      auth: auth(),
      issuer,
      terminal: { ...browser, interactive: false },
    });
    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.context?.['code']).toBe('interactive_login_required');
    }
  });

  test('rejects a mismatched discovered issuer', () => {
    const result = selectLoginFlow({
      auth: auth(),
      issuer: { ...issuer, issuer: 'https://other.example' },
      terminal: browser,
    });
    expect(result.isErr()).toBe(true);
  });

  test('rejects issuer metadata that explicitly requires confidential token authentication', () => {
    const result = selectLoginFlow({
      auth: auth(),
      issuer: {
        ...issuer,
        token_endpoint_auth_methods_supported: ['client_secret_basic'],
      },
      terminal: browser,
    });
    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.context?.['code']).toBe(
        'issuer_client_auth_unavailable'
      );
    }
  });

  test('rejects an issuer that explicitly excludes authorization code responses', () => {
    const result = selectLoginFlow({
      auth: auth(),
      issuer: { ...issuer, response_types_supported: ['token'] },
      terminal: browser,
    });
    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.context?.['code']).toBe('issuer_grant_unavailable');
    }
  });

  test('requires a registered loopback redirect for PKCE', () => {
    const config = auth();
    if (config.adapter !== 'jwt' || !config.login) {
      throw new Error('test config');
    }
    const result = selectLoginFlow({
      auth: {
        ...config,
        login: {
          ...config.login,
          redirectUris: ['https://app.example/callback'],
        },
      },
      issuer,
      terminal: browser,
    });
    expect(result.isErr()).toBe(true);
  });
});
