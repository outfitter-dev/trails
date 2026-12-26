import { expect, test } from 'bun:test';
import type { Request as MiniflareRequest } from 'miniflare';
import { Miniflare, Response as MiniflareResponse } from 'miniflare';

import { dispatchMiniflareFetch } from './miniflare-fetch.js';

const issuer = 'https://auth.example.com';
const audience = 'https://resource.example.com';
const encode = (value: string | ArrayBuffer): string =>
  Buffer.from(
    typeof value === 'string' ? value : new Uint8Array(value)
  ).toString('base64url');

test('Worker discovers keys, verifies audience before a protected read, and rejects redirects', async () => {
  const pair = (await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  )) as CryptoKeyPair;
  const key = {
    ...(await crypto.subtle.exportKey('jwk', pair.publicKey)),
    alg: 'ES256',
    kid: 'smoke',
    use: 'sig',
  };
  const sign = async (
    aud: string,
    {
      expired = false,
      issuerUrl = issuer,
      scope = 'record:read',
      signer = pair.privateKey,
    } = {}
  ) => {
    const input = [
      encode(JSON.stringify({ alg: 'ES256', kid: 'smoke' })),
      encode(
        JSON.stringify({
          aud,
          exp: Math.floor(Date.now() / 1000) + (expired ? -600 : 600),
          iss: issuerUrl,
          scope,
          sub: 'smoke-client',
        })
      ),
    ].join('.');
    const signature = await crypto.subtle.sign(
      { hash: 'SHA-256', name: 'ECDSA' },
      signer,
      new TextEncoder().encode(input)
    );
    return `${input}.${encode(signature)}`;
  };
  const build = await Bun.build({
    entrypoints: [
      new URL('fixtures/remote-issuer-worker.ts', import.meta.url).pathname,
    ],
    format: 'esm',
    target: 'browser',
  });
  expect(build.success).toBe(true);
  const [output] = build.outputs;
  if (output === undefined) {
    throw new Error('Missing issuer smoke Worker bundle');
  }
  const requests: string[] = [];
  const options = {
    workers: [
      {
        config: {
          compatibilityDate: '2026-12-04',
          compatibilityFlags: [
            'fetch_redirect_error',
            'global_fetch_strictly_public',
          ],
          env: {
            ISSUER: { type: 'text', value: issuer },
            RECORDS: { id: 'RECORDS', type: 'kv' },
          },
          manifest: {
            mainModule: 'remote-issuer-worker.mjs',
            modules: {
              'remote-issuer-worker.mjs': {
                contents: await output.text(),
                type: 'esm',
              },
            },
          },
          name: 'remote-issuer-worker',
        },
        dev: {
          outboundService: {
            handler: (request: MiniflareRequest) => {
              requests.push(request.url);
              if (
                request.url === `${issuer}/.well-known/openid-configuration`
              ) {
                return MiniflareResponse.json({
                  issuer,
                  jwks_uri: `${issuer}/keys`,
                });
              }
              if (request.url === `${issuer}/keys`) {
                return MiniflareResponse.json({ keys: [key] });
              }
              if (
                request.url ===
                `${issuer}/redirect/.well-known/openid-configuration`
              ) {
                return new MiniflareResponse(null, {
                  headers: { Location: `${issuer}/unexpected-target` },
                  status: 302,
                });
              }
              return new MiniflareResponse(null, { status: 404 });
            },
            type: 'fetcher',
          },
        },
      },
    ],
  } satisfies ConstructorParameters<typeof Miniflare>[0];
  const runtime = new Miniflare(options);
  try {
    await runtime.ready;
    const call = async (token?: string, redirect = false) =>
      await dispatchMiniflareFetch(
        runtime,
        'https://resource.example.com/record/read',
        {
          headers: {
            ...(token === undefined
              ? {}
              : { Authorization: `Bearer ${token}` }),
            ...(redirect ? { 'x-smoke-redirect': 'true' } : {}),
          },
        }
      );
    const accepted = await call(await sign(audience));
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toEqual({ data: { storageReads: 1 } });
    expect(requests).toEqual([
      `${issuer}/.well-known/openid-configuration`,
      `${issuer}/keys`,
    ]);
    const unrelatedPair = (await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign', 'verify']
    )) as CryptoKeyPair;
    const discovery = `${audience}/.well-known/oauth-protected-resource/record/read`;
    const bareChallenge = `Bearer resource_metadata="${discovery}"`;
    const denials = [
      { status: 401, token: undefined },
      {
        error: 'invalid_token',
        status: 401,
        token: await sign('https://wrong.example.com'),
      },
      {
        error: 'invalid_token',
        status: 401,
        token: await sign(audience, { signer: unrelatedPair.privateKey }),
      },
      {
        error: 'invalid_token',
        status: 401,
        token: await sign(audience, { expired: true }),
      },
      {
        error: 'insufficient_scope',
        status: 403,
        token: await sign(audience, { scope: 'other:read' }),
      },
    ];
    for (const { error, status, token } of denials) {
      const response = await call(token);
      const errorAttribute = error === undefined ? '' : `, error="${error}"`;
      expect(response.status).toBe(status);
      expect(response.headers.get('WWW-Authenticate')).toBe(
        `${bareChallenge}${errorAttribute}, scope="record:read"`
      );
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
      expect(response.headers.get('Vary')).toBe('Authorization, Cookie');
    }
    const metadata = await dispatchMiniflareFetch(runtime, discovery);
    expect(metadata.status).toBe(200);
    expect(metadata.headers.get('Cache-Control')).toBe('public');
    expect(await metadata.json()).toEqual({
      authorization_servers: [issuer],
      resource: `${audience}/record/read`,
      scopes_supported: ['record:read'],
    });
    const afterDenials = await dispatchMiniflareFetch(
      runtime,
      `${audience}/storage-reads`
    );
    expect(await afterDenials.json()).toEqual({ storageReads: 1 });

    const redirected = await call(
      await sign(audience, { issuerUrl: `${issuer}/redirect` }),
      true
    );
    expect(redirected.status).toBe(401);
    expect(requests).toContain(
      `${issuer}/redirect/.well-known/openid-configuration`
    );
    expect(requests).not.toContain(`${issuer}/unexpected-target`);
    const afterRedirect = await dispatchMiniflareFetch(
      runtime,
      'https://resource.example.com/storage-reads'
    );
    expect(await afterRedirect.json()).toEqual({ storageReads: 1 });
  } finally {
    await runtime.dispose();
  }
}, 30_000);
