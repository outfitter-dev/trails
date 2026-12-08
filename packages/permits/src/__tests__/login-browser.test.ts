import { describe, expect, test } from 'bun:test';

import { request as httpRequest } from 'node:http';

import { authResourceConfigSchema } from '../auth-resource.js';
import { loginWithBrowser } from '../login.js';
import type { LoginCredentialWriter } from '../login.js';

const terminal = {
  canListenOnLoopback: true,
  canOpenBrowser: true,
  interactive: true,
};

type Write = Parameters<LoginCredentialWriter['set']>;

const fixture = () => {
  const writes: Write[] = [];
  const tokenRequests: URLSearchParams[] = [];
  let issuer = '';
  let challenge = '';
  const server = Bun.serve({
    fetch: async (request) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/.well-known/openid-configuration')) {
        return Response.json({
          authorization_endpoint: `${issuer}/authorize`,
          authorization_response_iss_parameter_supported: true,
          code_challenge_methods_supported: ['S256'],
          grant_types_supported: ['authorization_code'],
          issuer,
          token_endpoint: `${issuer}/token`,
        });
      }
      if (url.pathname === '/token') {
        const body = new URLSearchParams(await request.text());
        tokenRequests.push(body);
        const verifier = body.get('code_verifier') ?? '';
        const receivedChallenge = Buffer.from(
          await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(verifier)
          )
        ).toString('base64url');
        if (
          receivedChallenge !== challenge ||
          body.get('code') !== 'fixture-code'
        ) {
          return Response.json({ error: 'invalid_grant' }, { status: 400 });
        }
        return Response.json({
          access_token: 'synthetic-access-token',
          expires_in: 300,
          refresh_token: 'synthetic-refresh-token',
          scope: 'items:read',
          token_type: 'Bearer',
        });
      }
      return new Response('not found', { status: 404 });
    },
    hostname: '127.0.0.1',
    port: 0,
  });
  issuer = server.url.origin;
  const auth = authResourceConfigSchema.parse({
    adapter: 'jwt',
    audience: 'https://resource.example',
    issuer,
    login: {
      clientId: 'native-fixture',
      grantTypes: ['authorization_code', 'refresh_token'],
      redirectUris: ['http://127.0.0.1/callback'],
      scopes: ['items:read', 'offline_access'],
    },
  });
  const credentials: LoginCredentialWriter = {
    set: async (...args) => {
      writes.push(args);
    },
    storage: 'mock',
  };
  return {
    auth,
    credentials,
    issuer,
    openBrowser: async (
      url: URL,
      mutation?: { name: string; value: string }
    ) => {
      challenge = url.searchParams.get('code_challenge') ?? '';
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      expect(url.searchParams.get('code_verifier')).toBeNull();
      expect(url.searchParams.get('resource')).toBe('https://resource.example');
      expect(url.searchParams.get('client_id')).toBe('native-fixture');
      const callback = new URL(url.searchParams.get('redirect_uri') ?? '');
      expect(callback.hostname).toBe('127.0.0.1');
      expect(Number(callback.port)).toBeGreaterThan(0);
      callback.searchParams.set('code', 'fixture-code');
      callback.searchParams.set('state', url.searchParams.get('state') ?? '');
      callback.searchParams.set('iss', issuer);
      if (mutation) {
        callback.searchParams.set(mutation.name, mutation.value);
      }
      return await fetch(callback);
    },
    stop: () => server.stop(true),
    tokenRequests,
    writes,
  };
};

describe('browser login runtime', () => {
  test('runs S256 loopback exchange and persists only under the issuer/client/audience key', async () => {
    const app = fixture();
    try {
      const started = Date.now();
      const result = await loginWithBrowser({
        auth: app.auth,
        credentials: app.credentials,
        openBrowser: async (url) => {
          await app.openBrowser(url);
        },
        terminal,
      });
      expect(result.isOk()).toBe(true);
      if (result.isErr()) {
        throw result.error;
      }
      expect(result.value).toMatchObject({
        audience: 'https://resource.example',
        clientId: 'native-fixture',
        issuer: app.issuer,
        scopes: ['items:read'],
        storage: 'mock',
      });
      expect(JSON.stringify(result.value)).not.toContain('synthetic-');
      expect(app.writes).toHaveLength(1);
      expect(app.writes[0]?.[0]).toEqual({
        audience: 'https://resource.example',
        clientId: 'native-fixture',
        issuer: app.issuer,
      });
      expect(app.writes[0]?.[1]).toMatchObject({
        accessToken: 'synthetic-access-token',
        refreshToken: 'synthetic-refresh-token',
        scopes: ['items:read'],
        tokenType: 'Bearer',
      });
      expect(app.writes[0]?.[1].expiresAt).toBeGreaterThan(started + 299_000);
      expect(app.tokenRequests[0]?.get('resource')).toBe(
        'https://resource.example'
      );
      expect(app.tokenRequests[0]?.get('client_secret')).toBeNull();
    } finally {
      app.stop();
    }
  });

  test.each(['state', 'iss'])(
    'rejects callback %s mismatch before token exchange or storage',
    async (field) => {
      const app = fixture();
      try {
        const result = await loginWithBrowser({
          auth: app.auth,
          credentials: app.credentials,
          openBrowser: async (url) => {
            const response = await app.openBrowser(url, {
              name: field,
              value: 'wrong',
            });
            expect(response.status).toBe(400);
          },
          terminal,
        });
        expect(result.isErr()).toBe(true);
        if (result.isErr()) {
          expect(result.error.context?.['code']).toBe('callback_mismatch');
        }
        expect(app.tokenRequests).toHaveLength(0);
        expect(app.writes).toHaveLength(0);
      } finally {
        app.stop();
      }
    }
  );

  test('does not discover or open a browser during unattended execution', async () => {
    const app = fixture();
    let opened = false;
    try {
      const result = await loginWithBrowser({
        auth: app.auth,
        credentials: app.credentials,
        openBrowser: async () => {
          opened = true;
        },
        terminal: { ...terminal, interactive: false },
      });
      expect(result.isErr()).toBe(true);
      expect(opened).toBe(false);
      expect(app.writes).toHaveLength(0);
    } finally {
      app.stop();
    }
  });

  test('cancellation closes the callback listener without writing a credential', async () => {
    const app = fixture();
    const abort = new AbortController();
    let callbackUrl = '';
    try {
      const result = await loginWithBrowser({
        abortSignal: abort.signal,
        auth: app.auth,
        credentials: app.credentials,
        openBrowser: async (url) => {
          callbackUrl = url.searchParams.get('redirect_uri') ?? '';
          abort.abort();
        },
        terminal,
      });
      expect(result.isErr()).toBe(true);
      expect(app.writes).toHaveLength(0);
      await expect(fetch(callbackUrl)).rejects.toThrow();
    } finally {
      app.stop();
    }
  });

  test('cancellation also interrupts a browser opener that never settles', async () => {
    const app = fixture();
    const abort = new AbortController();
    try {
      const result = await loginWithBrowser({
        abortSignal: abort.signal,
        auth: app.auth,
        credentials: app.credentials,
        openBrowser: async () => {
          abort.abort();
          await Promise.withResolvers<never>().promise;
        },
        terminal,
      });
      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.context?.['code']).toBe('login_cancelled');
      }
      expect(app.writes).toHaveLength(0);
    } finally {
      app.stop();
    }
  });

  test('a malformed callback request returns 400 and leaves the real login usable', async () => {
    const app = fixture();
    try {
      const result = await loginWithBrowser({
        auth: app.auth,
        credentials: app.credentials,
        openBrowser: async (url) => {
          const callback = new URL(url.searchParams.get('redirect_uri') ?? '');
          const response = Promise.withResolvers<number | undefined>();
          const invalid = httpRequest(
            {
              hostname: callback.hostname,
              path: 'http://[invalid/',
              port: callback.port,
            },
            (received) => {
              received.resume();
              response.resolve(received.statusCode);
            }
          );
          invalid.on('error', response.reject);
          invalid.end();
          const status = await response.promise;
          expect(status).toBe(400);
          await app.openBrowser(url);
        },
        terminal,
      });
      expect(result.isOk()).toBe(true);
    } finally {
      app.stop();
    }
  });

  test('redacts errors thrown by the credential store', async () => {
    const app = fixture();
    try {
      const result = await loginWithBrowser({
        auth: app.auth,
        credentials: {
          set: async () => {
            throw new Error('synthetic-access-token');
          },
          storage: 'test',
        },
        openBrowser: async (url) => {
          await app.openBrowser(url);
        },
        terminal,
      });
      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.context?.['code']).toBe(
          'credential_storage_failed'
        );
        expect(JSON.stringify(result.error)).not.toContain(
          'synthetic-access-token'
        );
      }
    } finally {
      app.stop();
    }
  });
});
