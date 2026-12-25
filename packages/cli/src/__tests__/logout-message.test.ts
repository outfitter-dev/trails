import { describe, expect, test } from 'bun:test';

import { createTrailContext } from '@ontrails/core';
import type { AuthResourceConfig } from '@ontrails/permits';
import { createCredentialsMock } from '@ontrails/permits/credentials';

import { createCliLogoutHost } from '../login-host.js';

const auth = {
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

/** Issuer that revokes every token type except `refused`. */
const issuerRefusing =
  (refused: 'access_token' | 'refresh_token'): typeof globalThis.fetch =>
  // oxlint-disable-next-line require-await -- matches the fetch signature
  async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === 'https://issuer.example/revoke') {
      const params = new URLSearchParams(String(init?.body ?? ''));
      return params.get('token_type_hint') === refused
        ? Response.json({ error: 'server_error' }, { status: 503 })
        : new Response(null, { status: 200 });
    }
    return Response.json({
      issuer: 'https://issuer.example',
      revocation_endpoint: 'https://issuer.example/revoke',
      token_endpoint: 'https://issuer.example/token',
    });
  };

const logoutMessage = async (
  refused: 'access_token' | 'refresh_token'
): Promise<string> => {
  const credentials = createCredentialsMock();
  await credentials.set(credentialKey, {
    accessToken: 'access-value',
    refreshToken: 'refresh-value',
    tokenType: 'Bearer',
  });
  const written: string[] = [];
  const host = createCliLogoutHost(auth, {
    credentials,
    fetch: issuerRefusing(refused),
    write: (message) => {
      written.push(message);
    },
  });
  const result = await host.execute(createTrailContext());
  expect(result.isOk()).toBe(true);
  return written.join('');
};

describe('CLI logout message for a partial revocation', () => {
  test('names the access token when only the refresh token was revoked', async () => {
    expect(await logoutMessage('access_token')).toBe(
      'Signed out locally and revoked refresh token at provider; access token was not revoked.\n'
    );
  });

  test('names the refresh token when only the access token was revoked', async () => {
    expect(await logoutMessage('refresh_token')).toBe(
      'Signed out locally and revoked access token at provider; refresh token was not revoked.\n'
    );
  });
});
