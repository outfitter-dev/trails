import { describe, expect, test } from 'bun:test';

import { PermitError } from '@ontrails/core';

import { authLogoutReceiptSchema } from '../index.js';
import type { AuthResourceConfig } from '../index.js';
import { createCredentialsMock } from '../credentials.js';
import { logout } from '../login.js';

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

const jsonResponse = (body: unknown, status = 200): Response =>
  Response.json(body, { status });

describe('logout runtime', () => {
  test('discovers revocation_endpoint, revokes stored tokens at provider, and clears store', async () => {
    const store = createCredentialsMock();
    await store.set(credentialKey, {
      accessToken: 'access-secret-value',
      refreshToken: 'refresh-secret-value',
      scopes: ['items:read'],
      tokenType: 'Bearer',
    });

    const revocations: {
      readonly clientId: string | null;
      readonly hint: string | null;
      readonly token: string | null;
    }[] = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://issuer.example/.well-known/openid-configuration') {
        return jsonResponse({
          issuer: 'https://issuer.example',
          revocation_endpoint: 'https://issuer.example/oauth/revoke',
          revocation_endpoint_auth_methods_supported: ['none'],
          token_endpoint: 'https://issuer.example/oauth/token',
        });
      }
      if (url === 'https://issuer.example/oauth/revoke') {
        const params = new URLSearchParams(String(init?.body ?? ''));
        revocations.push({
          clientId: params.get('client_id'),
          hint: params.get('token_type_hint'),
          token: params.get('token'),
        });
        return new Response(null, { status: 200 });
      }
      throw new Error(`Unexpected request: ${url}`);
    };

    const result = await logout({
      auth: authConfig,
      credentials: store,
      fetch,
    });
    const receipt = authLogoutReceiptSchema.parse(result.unwrap());
    expect(receipt).toEqual({
      cleared: true,
      outcome: 'revoked',
      providerRevoked: true,
      revocationAttempted: true,
      revocationEndpoint: 'https://issuer.example/oauth/revoke',
      storage: 'memory',
      storageDetail: 'in-memory credentials mock',
    });
    expect(revocations).toEqual([
      {
        clientId: 'cli-client',
        hint: 'refresh_token',
        token: 'refresh-secret-value',
      },
      {
        clientId: 'cli-client',
        hint: 'access_token',
        token: 'access-secret-value',
      },
    ]);
    expect(await store.get(credentialKey)).toBeNull();
    expect(JSON.stringify(receipt)).not.toContain('access-secret-value');
    expect(JSON.stringify(receipt)).not.toContain('refresh-secret-value');
  });

  test('falls back to OAuth authorization server metadata and accepts unsupported access_token type when refresh_token revoked', async () => {
    const store = createCredentialsMock();
    await store.set(credentialKey, {
      accessToken: 'jwt-access-secret',
      refreshToken: 'opaque-refresh-secret',
      tokenType: 'Bearer',
    });

    const fetch: typeof globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://issuer.example/.well-known/openid-configuration') {
        return new Response(null, { status: 404 });
      }
      if (
        url === 'https://issuer.example/.well-known/oauth-authorization-server'
      ) {
        return jsonResponse({
          issuer: 'https://issuer.example',
          revocation_endpoint: 'https://issuer.example/revoke',
          token_endpoint: 'https://issuer.example/token',
        });
      }
      if (url === 'https://issuer.example/revoke') {
        const params = new URLSearchParams(String(init?.body ?? ''));
        if (params.get('token_type_hint') === 'access_token') {
          return jsonResponse({ error: 'unsupported_token_type' }, 400);
        }
        return new Response(null, { status: 200 });
      }
      throw new Error(`Unexpected request: ${url}`);
    };

    const result = await logout({
      auth: authConfig,
      credentials: store,
      fetch,
    });
    const receipt = authLogoutReceiptSchema.parse(result.unwrap());
    expect(receipt.outcome).toBe('revoked');
    expect(receipt.providerRevoked).toBe(true);
    expect(receipt.cleared).toBe(true);
    expect(await store.get(credentialKey)).toBeNull();
  });

  test('clears local store and reports local_only when issuer does not advertise revocation', async () => {
    const store = createCredentialsMock();
    await store.set(credentialKey, {
      accessToken: 'stored-access-token',
      tokenType: 'Bearer',
    });

    const calls: string[] = [];
    const fetch: typeof globalThis.fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push(url);
      return jsonResponse({
        issuer: 'https://issuer.example',
        token_endpoint: 'https://issuer.example/oauth/token',
      });
    };

    const result = await logout({
      auth: authConfig,
      credentials: store,
      fetch,
    });
    const receipt = authLogoutReceiptSchema.parse(result.unwrap());
    expect(receipt).toEqual({
      cleared: true,
      outcome: 'local_only',
      providerRevoked: false,
      revocationAttempted: false,
      storage: 'memory',
      storageDetail: 'in-memory credentials mock',
    });
    expect(calls).toEqual([
      'https://issuer.example/.well-known/openid-configuration',
    ]);
    expect(await store.get(credentialKey)).toBeNull();
  });

  test('clears local store regardless when provider revocation fails or uses confidential auth or invalid endpoint', async () => {
    const store = createCredentialsMock();
    await store.set(credentialKey, {
      accessToken: 'secret-fail-token',
      tokenType: 'Bearer',
    });

    const failingRevoke = await logout({
      auth: authConfig,
      credentials: store,
      fetch: async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/openid-configuration')) {
          return jsonResponse({
            issuer: 'https://issuer.example',
            revocation_endpoint: 'https://issuer.example/revoke',
            token_endpoint: 'https://issuer.example/token',
          });
        }
        return new Response('unavailable', { status: 500 });
      },
    });
    const failingReceipt = authLogoutReceiptSchema.parse(
      failingRevoke.unwrap()
    );
    expect(failingReceipt).toMatchObject({
      cleared: true,
      outcome: 'local_only',
      providerRevoked: false,
      revocationAttempted: true,
      revocationEndpoint: 'https://issuer.example/revoke',
    });
    expect(failingReceipt.revocationError).toBeDefined();
    expect(await store.get(credentialKey)).toBeNull();

    await store.set(credentialKey, {
      accessToken: 'secret-confidential-token',
      tokenType: 'Bearer',
    });
    const confidentialCalls: string[] = [];
    const confidential = await logout({
      auth: authConfig,
      credentials: store,
      fetch: async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        confidentialCalls.push(url);
        return jsonResponse({
          issuer: 'https://issuer.example',
          revocation_endpoint: 'https://issuer.example/revoke',
          revocation_endpoint_auth_methods_supported: ['client_secret_basic'],
          token_endpoint: 'https://issuer.example/token',
        });
      },
    });
    expect(authLogoutReceiptSchema.parse(confidential.unwrap())).toMatchObject({
      cleared: true,
      outcome: 'local_only',
      providerRevoked: false,
      revocationAttempted: false,
      revocationEndpoint: 'https://issuer.example/revoke',
    });
    expect(confidentialCalls).toEqual([
      'https://issuer.example/.well-known/openid-configuration',
    ]);
    expect(await store.get(credentialKey)).toBeNull();

    await store.set(credentialKey, {
      accessToken: 'secret-untrusted-token',
      tokenType: 'Bearer',
    });
    const sentUrls: string[] = [];
    const untrustedEndpoint = await logout({
      auth: authConfig,
      credentials: store,
      fetch: async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        sentUrls.push(url);
        return jsonResponse({
          issuer: 'https://issuer.example',
          revocation_endpoint: 'http://evil.example/revoke',
          token_endpoint: 'https://issuer.example/token',
        });
      },
    });
    expect(
      authLogoutReceiptSchema.parse(untrustedEndpoint.unwrap())
    ).toMatchObject({
      cleared: true,
      outcome: 'local_only',
      providerRevoked: false,
      revocationAttempted: false,
      revocationError: 'The issuer revocation endpoint is invalid.',
    });
    expect(sentUrls).toEqual([
      'https://issuer.example/.well-known/openid-configuration',
    ]);
    expect(await store.get(credentialKey)).toBeNull();
  });

  test('reports not_logged_in without network calls when credentials store is empty', async () => {
    const store = createCredentialsMock();
    let networkCalled = false;
    const result = await logout({
      auth: authConfig,
      credentials: store,
      fetch: async () => {
        networkCalled = true;
        throw new Error('Must not contact issuer when store is empty');
      },
    });
    const receipt = authLogoutReceiptSchema.parse(result.unwrap());
    expect(networkCalled).toBe(false);
    expect(receipt).toEqual({
      cleared: false,
      outcome: 'not_logged_in',
      providerRevoked: false,
      revocationAttempted: false,
      storage: 'memory',
      storageDetail: 'in-memory credentials mock',
    });
  });

  test('fails closed when the credentials store denies read or delete', async () => {
    const base = createCredentialsMock();
    const locked = await logout({
      auth: authConfig,
      credentials: {
        delete: base.delete,
        get: () => {
          throw new PermitError('Credential storage operation failed', {
            context: { storage: 'keychain' },
          });
        },
        storage: 'keychain',
      },
    });
    expect(locked.isErr()).toBe(true);

    await base.set(credentialKey, {
      accessToken: 'secret',
      tokenType: 'Bearer',
    });
    const deleteFailed = await logout({
      auth: authConfig,
      credentials: {
        delete: () => {
          throw new PermitError('Credential deletion failed', {
            context: { storage: 'keychain' },
          });
        },
        get: base.get,
        storage: 'keychain',
      },
      fetch: async () =>
        jsonResponse({
          issuer: 'https://issuer.example',
          token_endpoint: 'https://issuer.example/token',
        }),
    });
    expect(deleteFailed.isErr()).toBe(true);
  });
});
