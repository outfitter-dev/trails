import { describe, expect, test } from 'bun:test';

import { createCredentialsMock } from '../credentials.js';
import { createStoredCredentialSource } from '../login/refresh.js';

const issuer = 'https://issuer.example';
const key = { audience: 'https://api.example', clientId: 'cli', issuer };
const otherKey = { ...key, issuer: 'https://other-issuer.example' };
const NOW = 1_000_000;

interface Recorded {
  readonly url: string;
  readonly body?: URLSearchParams | undefined;
}

const fakeIssuer = (
  token: (body: URLSearchParams) => { status: number; body: unknown },
  grants: readonly string[] | undefined = [
    'authorization_code',
    'refresh_token',
  ]
) => {
  const calls: Recorded[] = [];
  const fetcher = (async (
    input: URL | string | Request,
    init?: RequestInit
  ) => {
    const url = String(input);
    const body = init?.body instanceof URLSearchParams ? init.body : undefined;
    calls.push({ body, url });
    if (url.endsWith('/.well-known/openid-configuration')) {
      return Response.json({
        ...(grants === undefined ? {} : { grant_types_supported: grants }),
        issuer,
        token_endpoint: `${issuer}/token`,
      });
    }
    if (url === `${issuer}/token` && body !== undefined) {
      const reply = token(body);
      return Response.json(reply.body, { status: reply.status });
    }
    return new Response(null, { status: 404 });
  }) as typeof globalThis.fetch;
  return { calls, fetcher };
};

const unwrapped = async (
  source: () => Promise<{ unwrap(): string | undefined }>
): Promise<string | undefined> => {
  const result = await source();
  return result.unwrap();
};

const segment = (value: unknown): string =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

const tokenCalls = (calls: readonly Recorded[]) =>
  calls.filter((call) => call.url === `${issuer}/token`);

describe('createStoredCredentialSource', () => {
  test('signed out is anonymous, not an error', async () => {
    const source = createStoredCredentialSource({
      credentials: createCredentialsMock(),
      key,
    });
    expect(await unwrapped(source)).toBeUndefined();
  });

  test('returns a fresh token without contacting the issuer', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'fresh',
      expiresAt: NOW + 3_600_000,
      tokenType: 'Bearer',
    });
    const { calls, fetcher } = fakeIssuer(() => ({ body: {}, status: 500 }));
    const source = createStoredCredentialSource({
      credentials,
      fetch: fetcher,
      key,
      now: () => NOW,
    });
    expect(await unwrapped(source)).toBe('fresh');
    expect(calls).toHaveLength(0);
  });

  test('refreshes before expiry, re-stores, and keeps an unrotated refresh token', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'old',
      expiresAt: NOW + 30_000,
      refreshToken: 'refresh-1',
      scopes: ['thing:read'],
      tokenType: 'Bearer',
    });
    const { calls, fetcher } = fakeIssuer((body) => ({
      body: {
        access_token: `new-from-${body.get('refresh_token')}`,
        expires_in: 3600,
        token_type: 'Bearer',
      },
      status: 200,
    }));
    const source = createStoredCredentialSource({
      credentials,
      fetch: fetcher,
      key,
      now: () => NOW,
      resource: 'https://api.example/',
    });
    const [first, second] = await Promise.all([source(), source()]);
    expect(first.unwrap()).toBe('new-from-refresh-1');
    expect(second.unwrap()).toBe('new-from-refresh-1');
    const refreshes = tokenCalls(calls);
    // Concurrent callers share one refresh.
    expect(refreshes).toHaveLength(1);
    expect(refreshes[0]?.body?.get('grant_type')).toBe('refresh_token');
    expect(refreshes[0]?.body?.get('client_id')).toBe('cli');
    expect(refreshes[0]?.body?.get('resource')).toBe('https://api.example/');
    const saved = await credentials.get(key);
    expect(saved?.accessToken).toBe('new-from-refresh-1');
    expect(saved?.refreshToken).toBe('refresh-1');
    expect(saved?.scopes).toEqual(['thing:read']);
  });

  test('one caller aborting does not fail another waiting on the same refresh', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'old',
      expiresAt: NOW + 30_000,
      refreshToken: 'refresh-1',
      tokenType: 'Bearer',
    });
    const { fetcher } = fakeIssuer(() => ({
      body: { access_token: 'new', expires_in: 3600, token_type: 'Bearer' },
      status: 200,
    }));
    const source = createStoredCredentialSource({
      credentials,
      fetch: fetcher,
      key,
      now: () => NOW,
    });
    const controller = new AbortController();
    const aborted = source(controller.signal);
    const waiting = source();
    controller.abort();
    // The aborted caller stops waiting; its stored token is still valid, so
    // it falls back to it rather than to the refresh result.
    const [abortedResult, waitingResult] = await Promise.all([
      aborted,
      waiting,
    ]);
    expect(abortedResult.unwrap()).toBe('old');
    expect(waitingResult.unwrap()).toBe('new');
  });

  test('stores the refreshed expiry on the injected clock', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'old',
      expiresAt: NOW + 30_000,
      refreshToken: 'refresh-1',
      tokenType: 'Bearer',
    });
    const { fetcher } = fakeIssuer(() => ({
      body: { access_token: 'new', expires_in: 3600, token_type: 'Bearer' },
      status: 200,
    }));
    const source = createStoredCredentialSource({
      credentials,
      fetch: fetcher,
      key,
      now: () => NOW,
    });
    await source();
    const saved = await credentials.get(key);
    expect(saved?.expiresAt).toBe(NOW + 3_600_000);
  });

  test('a stale read does not replay a refresh token another call rotated', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'old',
      expiresAt: NOW - 1,
      refreshToken: 'refresh-1',
      tokenType: 'Bearer',
    });
    let issued = 0;
    const { calls, fetcher } = fakeIssuer((body) => {
      if (body.get('refresh_token') !== `refresh-${issued + 1}`) {
        return { body: { error: 'invalid_grant' }, status: 400 };
      }
      issued += 1;
      return {
        body: {
          access_token: `access-${issued}`,
          expires_in: 3600,
          refresh_token: `refresh-${issued + 1}`,
          token_type: 'Bearer',
        },
        status: 200,
      };
    });
    // The second caller's read returns the snapshot taken before the first
    // caller's refresh finished.
    const snapshot = await credentials.get(key);
    let staleNext = false;
    const source = createStoredCredentialSource({
      credentials: {
        get: async (wanted) => {
          if (staleNext) {
            staleNext = false;
            return snapshot;
          }
          return await credentials.get(wanted);
        },
        set: credentials.set,
        storage: credentials.storage,
      },
      fetch: fetcher,
      key,
      now: () => NOW,
    });
    const first = await source();
    expect(first.unwrap()).toBe('access-1');
    staleNext = true;
    const second = await source();
    expect(second.unwrap()).toBe('access-1');
    expect(tokenCalls(calls)).toHaveLength(1);
  });

  test('a logout during the refresh is not undone', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'old',
      expiresAt: NOW - 1,
      refreshToken: 'refresh-1',
      tokenType: 'Bearer',
    });
    const { fetcher } = fakeIssuer(() => {
      void credentials.delete(key);
      return {
        body: {
          access_token: 'new',
          expires_in: 3600,
          refresh_token: 'refresh-2',
          token_type: 'Bearer',
        },
        status: 200,
      };
    });
    const source = createStoredCredentialSource({
      credentials,
      fetch: fetcher,
      key,
      now: () => NOW,
    });
    const result = await source();
    expect(result.isErr()).toBe(true);
    expect(await credentials.get(key)).toBeNull();
  });

  test('a credential refreshed elsewhere during the refresh is kept', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'old',
      expiresAt: NOW - 1,
      refreshToken: 'refresh-1',
      tokenType: 'Bearer',
    });
    const elsewhere = {
      accessToken: 'elsewhere',
      expiresAt: NOW + 3_600_000,
      refreshToken: 'refresh-elsewhere',
      tokenType: 'Bearer' as const,
    };
    const { fetcher } = fakeIssuer(() => {
      void credentials.set(key, elsewhere);
      return {
        body: { access_token: 'new', expires_in: 3600, token_type: 'Bearer' },
        status: 200,
      };
    });
    const source = createStoredCredentialSource({
      credentials,
      fetch: fetcher,
      key,
      now: () => NOW,
    });
    expect(await unwrapped(source)).toBe('elsewhere');
    expect(await credentials.get(key)).toEqual(elsewhere);
  });

  test('a failed refresh after a logout does not fall back to the old token', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'old',
      expiresAt: NOW + 10_000,
      refreshToken: 'refresh-1',
      tokenType: 'Bearer',
    });
    const { fetcher } = fakeIssuer(() => {
      void credentials.delete(key);
      return { body: { error: 'server_error' }, status: 500 };
    });
    const source = createStoredCredentialSource({
      credentials,
      fetch: fetcher,
      key,
      now: () => NOW,
    });
    const result = await source();
    expect(result.isErr()).toBe(true);
  });

  test('a failed refresh falls back to the credential stored now', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'old',
      expiresAt: NOW + 10_000,
      refreshToken: 'refresh-1',
      tokenType: 'Bearer',
    });
    const { fetcher } = fakeIssuer(() => {
      void credentials.set(key, {
        accessToken: 'elsewhere',
        expiresAt: NOW + 3_600_000,
        refreshToken: 'refresh-elsewhere',
        tokenType: 'Bearer',
      });
      return { body: { error: 'server_error' }, status: 500 };
    });
    const source = createStoredCredentialSource({
      credentials,
      fetch: fetcher,
      key,
      now: () => NOW,
    });
    expect(await unwrapped(source)).toBe('elsewhere');
  });

  test('refreshes a JWT past its exp when no expiry was recorded', async () => {
    const jwt = `${segment({ alg: 'none' })}.${segment({
      exp: Math.floor((NOW - 1000) / 1000),
    })}.sig`;
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: jwt,
      refreshToken: 'refresh-1',
      tokenType: 'Bearer',
    });
    const { fetcher } = fakeIssuer(() => ({
      body: { access_token: 'new', expires_in: 3600, token_type: 'Bearer' },
      status: 200,
    }));
    const source = createStoredCredentialSource({
      credentials,
      fetch: fetcher,
      key,
      now: () => NOW,
    });
    expect(await unwrapped(source)).toBe('new');
  });

  test('stores a rotated refresh token', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'old',
      expiresAt: NOW - 1,
      refreshToken: 'refresh-1',
      tokenType: 'Bearer',
    });
    const { fetcher } = fakeIssuer(() => ({
      body: {
        access_token: 'new',
        expires_in: 3600,
        refresh_token: 'refresh-2',
        token_type: 'Bearer',
      },
      status: 200,
    }));
    const source = createStoredCredentialSource({
      credentials,
      fetch: fetcher,
      key,
      now: () => NOW,
    });
    expect(await unwrapped(source)).toBe('new');
    const saved = await credentials.get(key);
    expect(saved?.refreshToken).toBe('refresh-2');
  });

  test('a failed refresh falls back to a still-valid token', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'still-valid',
      expiresAt: NOW + 10_000,
      refreshToken: 'refresh-1',
      tokenType: 'Bearer',
    });
    const { fetcher } = fakeIssuer(() => ({
      body: { error: 'invalid_grant' },
      status: 400,
    }));
    const source = createStoredCredentialSource({
      credentials,
      fetch: fetcher,
      key,
      now: () => NOW,
    });
    expect(await unwrapped(source)).toBe('still-valid');
  });

  test('an expired token that cannot refresh names the login command', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'expired',
      expiresAt: NOW - 1,
      refreshToken: 'refresh-1',
      tokenType: 'Bearer',
    });
    const { fetcher } = fakeIssuer(() => ({
      body: { error: 'invalid_grant' },
      status: 400,
    }));
    const source = createStoredCredentialSource({
      credentials,
      fetch: fetcher,
      key,
      loginCommand: 'myapp auth login',
      now: () => NOW,
    });
    const result = await source();
    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.message).toContain('myapp auth login');
      expect(result.error.context?.['code']).toBe('refresh_failed');
    }
  });

  test('an expired token without a refresh token is an error', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'expired',
      expiresAt: NOW - 1,
      tokenType: 'Bearer',
    });
    const source = createStoredCredentialSource({
      credentials,
      key,
      now: () => NOW,
    });
    const result = await source();
    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.context?.['code']).toBe('credential_expired');
    }
  });

  test('an issuer that does not offer refresh is not asked to refresh', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'expired',
      expiresAt: NOW - 1,
      refreshToken: 'refresh-1',
      tokenType: 'Bearer',
    });
    const { calls, fetcher } = fakeIssuer(
      () => ({ body: {}, status: 200 }),
      ['authorization_code']
    );
    const source = createStoredCredentialSource({
      credentials,
      fetch: fetcher,
      key,
      now: () => NOW,
    });
    const result = await source();
    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.context?.['code']).toBe('refresh_unsupported');
    }
    expect(tokenCalls(calls)).toHaveLength(0);
  });

  test('a profile on another issuer never sees this issuer’s token', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'issuer-a-token',
      tokenType: 'Bearer',
    });
    const source = createStoredCredentialSource({
      credentials,
      key: otherKey,
    });
    expect(await unwrapped(source)).toBeUndefined();
  });
});
