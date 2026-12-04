import { expect, test } from 'bun:test';
import { AuthError, Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { deriveHttpRoutes } from '../build.js';
import type { ResolveHttpPermit } from '../build.js';
import { createApp, surface as bunSurface } from '../bun.js';
import { createFetchHandler } from '../fetch.js';
import { createHttpOAuth } from '../oauth.js';
import type { HttpOAuthOptions } from '../oauth.js';

const origin = 'https://api.example.com';
const discovery = `${origin}/.well-known/oauth-protected-resource`;
const oauth: HttpOAuthOptions = {
  authorizationServers: ['https://secondary.example.com'],
  issuer: 'https://issuer.example.com',
  resource: origin,
};

const resolvePermit: ResolveHttpPermit = ({ bearerToken }) => {
  if (bearerToken === undefined) {
    return Result.ok(null);
  }
  if (bearerToken === 'invalid') {
    return Result.err(new AuthError('Invalid credentials'));
  }
  return Result.ok({
    actors: [],
    id: 'subject',
    scopes: bearerToken === 'valid' ? ['record:read'] : [],
  });
};

for (const [surface, materialize] of [
  [
    'Fetch',
    (graph: ReturnType<typeof topo>) =>
      createFetchHandler(graph, { exclude: ['hidden'], oauth, resolvePermit }),
  ],
  [
    'Bun',
    (graph: ReturnType<typeof topo>) =>
      createApp(graph, { exclude: ['hidden'], oauth, resolvePermit }).fetch,
  ],
] as const) {
  test(`${surface} serves public discovery and challenges only at the permit boundary`, async () => {
    let calls = 0;
    const read = trail('record.read', {
      implementation: () => {
        calls += 1;
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      intent: 'read',
      output: z.object({ ok: z.boolean() }),
      permit: { scopes: ['record:read'] },
    });
    const hidden = trail('hidden', {
      implementation: () => Result.ok({}),
      input: z.object({}),
      intent: 'read',
      output: z.object({}),
      permit: { scopes: ['private:scope'] },
    });
    const homepage = trail('home', {
      implementation: () => Result.ok({}),
      input: z.object({}),
      intent: 'read',
      output: z.object({}),
      permit: 'public',
    });
    const appError = trail('app.error', {
      implementation: () =>
        Result.err(new AuthError('Upstream rejected the application')),
      input: z.object({}),
      intent: 'read',
      output: z.object({}),
      permit: { scopes: ['record:read'] },
    });

    const app = materialize(
      topo('oauth', { appError, hidden, homepage, read })
    );
    const call = (url: string, token?: string) =>
      app(
        new Request(url, {
          headers:
            token === undefined ? {} : { Authorization: `Bearer ${token}` },
        })
      );

    const metadata = await call(discovery);
    expect(metadata.status).toBe(200);
    expect(metadata.headers.get('Cache-Control')).toBe('public');
    expect(await metadata.json()).toEqual({
      authorization_servers: [oauth.issuer, 'https://secondary.example.com'],
      resource: origin,
      scopes_supported: ['record:read'],
    });

    const selectedResource = `${origin}/record/read?page=2`;
    const selectedMetadata = `${discovery}/record/read?page=2`;
    const missing = await call(selectedResource);
    expect(missing.status).toBe(401);
    expect(missing.headers.get('WWW-Authenticate')).toBe(
      `Bearer resource_metadata="${selectedMetadata}", scope="record:read"`
    );
    expect(missing.headers.get('Cache-Control')).toBe('private, no-store');
    expect(missing.headers.get('Vary')).toBe('Authorization, Cookie');
    const detail = await call(selectedMetadata);
    expect(await detail.json()).toMatchObject({ resource: selectedResource });
    const hiddenMetadata = await call(`${discovery}/hidden`);
    expect(hiddenMetadata.status).toBe(404);

    const invalid = await call(selectedResource, 'invalid');
    expect(invalid.status).toBe(401);
    expect(invalid.headers.get('WWW-Authenticate')).toContain(
      'error="invalid_token"'
    );
    const insufficient = await call(selectedResource, 'no-scopes');
    expect(insufficient.status).toBe(403);
    expect(insufficient.headers.get('WWW-Authenticate')).toContain(
      'error="insufficient_scope"'
    );
    expect(calls).toBe(0);

    const accepted = await call(selectedResource, 'valid');
    expect(accepted.status).toBe(200);
    expect(accepted.headers.get('Cache-Control')).toBe('private, no-store');
    expect(calls).toBe(1);
    const anonymous = await call(`${origin}/home`);
    expect(anonymous.status).toBe(200);
    const personalized = await call(`${origin}/home`, 'valid');
    expect(personalized.headers.get('Cache-Control')).toBe('private, no-store');
    const invalidPublic = await call(`${origin}/home`, 'invalid');
    expect(invalidPublic.status).toBe(401);
    expect(invalidPublic.headers.get('WWW-Authenticate')).toContain(
      'error="invalid_token"'
    );
    expect(invalidPublic.headers.get('Cache-Control')).toBe(
      'private, no-store'
    );
    const publicMetadata = await call(`${discovery}/home`);
    expect(await publicMetadata.json()).toMatchObject({
      resource: `${origin}/home`,
    });

    const upstream = await call(`${origin}/app/error`, 'valid');
    expect(upstream.status).toBe(401);
    expect(upstream.headers.get('WWW-Authenticate')).toBeNull();
    const differentOrigin = await call(
      'https://another.example.com/record/read'
    );
    expect(differentOrigin.headers.get('WWW-Authenticate')).toBeNull();
    const differentOriginMetadata = await call(
      'https://another.example.com/.well-known/oauth-protected-resource'
    );
    expect(differentOriginMetadata.status).toBe(404);
  });
}

test('keeps exact root-path challenges separate from direct origin discovery', async () => {
  const health = trail('health', {
    implementation: () => Result.ok({}),
    input: z.object({}),
    intent: 'read',
    output: z.object({}),
  });
  const routes = deriveHttpRoutes(topo('root-oauth', { health })).unwrap();
  const runtime = createHttpOAuth(
    oauth,
    routes.map((route) => ({ ...route, path: '/' }))
  );
  const exactRoot = new Request(`${origin}/`);
  const direct = runtime?.metadata(new Request(discovery));
  expect(await direct?.json()).toMatchObject({ resource: origin });
  const link = runtime?.metadataUrl(exactRoot);
  expect(link).toBe(`${discovery}/`);
  const discovered = runtime?.metadata(new Request(`${discovery}/`));
  expect(await discovered?.json()).toMatchObject({ resource: exactRoot.url });
});

test('Bun listener uses an explicitly configured origin behind TLS termination', async () => {
  const read = trail('record.read', {
    implementation: () => Result.ok({}),
    input: z.object({}),
    intent: 'read',
    output: z.object({}),
    permit: { scopes: ['record:read'] },
  });
  const server = await bunSurface(topo('proxy-oauth', { read }), {
    hostname: '127.0.0.1',
    oauth: { ...oauth, useConfiguredOrigin: true },
    port: 0,
    resolvePermit,
  });
  try {
    const response = await fetch(new URL('/record/read?page=2', server.url), {
      headers: { 'X-Forwarded-Host': 'untrusted.example.com' },
    });
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toContain(
      `resource_metadata="${discovery}/record/read?page=2"`
    );
    const metadata = await fetch(
      new URL(
        '/.well-known/oauth-protected-resource/record/read?page=2',
        server.url
      )
    );
    expect(metadata.status).toBe(200);
    expect(await metadata.json()).toMatchObject({
      resource: `${origin}/record/read?page=2`,
    });
  } finally {
    await server.close();
  }
});
