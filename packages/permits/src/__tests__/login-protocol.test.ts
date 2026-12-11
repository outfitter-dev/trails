import { describe, expect, test } from 'bun:test';

import { discoverLoginIssuer, loginEndpoint } from '../login/protocol.js';

describe('login issuer discovery', () => {
  test('an HTML OIDC 404 falls back to the RFC 8414 path', async () => {
    let issuer = '';
    const requests: string[] = [];
    const server = Bun.serve({
      fetch: (request) => {
        const path = new URL(request.url).pathname;
        requests.push(path);
        if (path === '/tenant/.well-known/openid-configuration') {
          return new Response('<h1>Not found</h1>', { status: 404 });
        }
        return Response.json({
          issuer,
          response_types_supported: ['code'],
          token_endpoint: `${issuer}/token`,
          token_endpoint_auth_methods_supported: ['none'],
        });
      },
      hostname: '127.0.0.1',
      port: 0,
    });
    issuer = `${server.url.origin}/tenant`;
    try {
      const result = await discoverLoginIssuer(
        issuer,
        fetch,
        AbortSignal.timeout(1000)
      );
      expect(result.issuer).toBe(issuer);
      expect(result.token_endpoint_auth_methods_supported).toEqual(['none']);
      expect(result.response_types_supported).toEqual(['code']);
      expect(requests).toEqual([
        '/tenant/.well-known/openid-configuration',
        '/.well-known/oauth-authorization-server/tenant',
      ]);
    } finally {
      server.stop(true);
    }
  });

  test('HTTPS issuer metadata cannot send credentials to cleartext loopback endpoints', async () => {
    const issuer = 'https://issuer.example';
    const fetcher = (async () =>
      Response.json({
        issuer,
        token_endpoint: 'http://127.0.0.1:4444/token',
      })) as typeof fetch;
    await expect(
      discoverLoginIssuer(issuer, fetcher, AbortSignal.timeout(1000))
    ).rejects.toThrow('HTTPS');
  });

  test('a local fixture can use only its configured cleartext origin', () => {
    expect(
      loginEndpoint('http://127.0.0.1:4444/token', 'http://127.0.0.1:4444').href
    ).toBe('http://127.0.0.1:4444/token');
    expect(() =>
      loginEndpoint('http://127.0.0.1:5555/token', 'http://127.0.0.1:4444')
    ).toThrow();
    expect(() =>
      loginEndpoint('http://example.com/token', 'http://example.com')
    ).toThrow();
  });

  test('metadata redirects are rejected without following them', async () => {
    let visits = 0;
    const server = Bun.serve({
      fetch: (request) => {
        if (new URL(request.url).pathname === '/redirect-target') {
          visits += 1;
        }
        return Response.redirect('/redirect-target', 302);
      },
      hostname: '127.0.0.1',
      port: 0,
    });
    try {
      await expect(
        discoverLoginIssuer(server.url.origin, fetch, AbortSignal.timeout(1000))
      ).rejects.toThrow();
      expect(visits).toBe(0);
    } finally {
      server.stop(true);
    }
  });

  test('sign-in discovery ignores null or malformed revocation metadata fields', async () => {
    const issuer = 'https://issuer.example';
    for (const payload of [
      {
        revocation_endpoint: null,
        revocation_endpoint_auth_methods_supported: null,
      },
      {
        revocation_endpoint: 'http://evil.example/revoke',
        revocation_endpoint_auth_methods_supported: 123,
      },
    ]) {
      const fetcher = (async () =>
        Response.json({
          authorization_endpoint: `${issuer}/authorize`,
          issuer,
          ...payload,
          token_endpoint: `${issuer}/token`,
        })) as typeof fetch;
      const metadata = await discoverLoginIssuer(
        issuer,
        fetcher,
        AbortSignal.timeout(1000)
      );
      expect(metadata.issuer).toBe(issuer);
      expect(metadata.token_endpoint).toBe(`${issuer}/token`);
    }
  });
});
