import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';

import {
  PermissionError,
  Result,
  clearTraceSink,
  getWebhookHeader,
  registerTraceSink,
  trail,
  topo,
  webhook,
} from '@ontrails/core';
import type { TraceRecord, TraceSink } from '@ontrails/core';
import { z } from 'zod';

import { createApp, surface } from '../surface.js';

let originalConsoleError = console.error;
let loggedErrors: unknown[][] = [];

beforeEach(() => {
  originalConsoleError = console.error;
  loggedErrors = [];
  console.error = mock((...args: unknown[]) => {
    loggedErrors.push(args);
  });
});

afterEach(() => {
  console.error = originalConsoleError;
  loggedErrors = [];
});

const echoTrail = trail('echo', {
  implementation: (input) => Result.ok({ reply: input.message }),
  input: z.object({ message: z.string() }),
  intent: 'read',
  output: z.object({ reply: z.string() }),
});

const tagsTrail = trail('tags', {
  implementation: (input) => Result.ok({ tags: input.tags }),
  input: z.object({ tags: z.array(z.string()) }),
  intent: 'read',
  output: z.object({ tags: z.array(z.string()) }),
});

const echoBodyTrail = trail('echo.body', {
  implementation: (input) => Result.ok({ length: input.message.length }),
  input: z.object({ message: z.string() }),
  intent: 'write',
  output: z.object({ length: z.number() }),
});

const genericErrorTrail = trail('generic.error', {
  implementation: () => Result.err(new Error('database password=secret')),
  input: z.object({}),
  intent: 'read',
  output: z.object({ ok: z.boolean() }),
});

const sensitivePermissionTrail = trail('sensitive.permission', {
  implementation: () =>
    Result.err(new PermissionError('Denied Bearer abcdefghijklmnop')),
  input: z.object({}),
  intent: 'read',
  output: z.object({ ok: z.boolean() }),
});

const webhookSecret = 'secret';
const paymentWebhook = webhook('webhook.payment.received', {
  parse: z.object({ paymentId: z.string() }),
  path: '/webhooks/payment',
  verify: (request) =>
    getWebhookHeader(request, 'x-webhook-secret') === webhookSecret
      ? Result.ok()
      : Result.err(new PermissionError('Invalid webhook secret')),
});

const paymentWebhookTrail = trail('payment.receive', {
  implementation: (input) => Result.ok({ paymentId: input.paymentId }),
  input: z.object({ paymentId: z.string() }),
  on: [paymentWebhook],
  output: z.object({ paymentId: z.string() }),
});

const emptyWebhook = webhook('webhook.empty', {
  parse: z.object({}),
  path: '/webhooks/empty',
});

const emptyWebhookTrail = trail('webhook.empty.receive', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
  on: [emptyWebhook],
  output: z.object({ ok: z.boolean() }),
});

const createCapturingSink = (records: TraceRecord[]): TraceSink => ({
  write(record) {
    records.push(record);
  },
});

describe('surface API (Hono adapter)', () => {
  test('createApp materializes the Hono surface without serving', async () => {
    const graph = topo('surface-api', { echoTrail });
    const app = createApp(graph);

    const response = await app.request('/echo?message=hello', {
      method: 'GET',
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { reply: 'hello' } });
  });

  test('createApp serves HEAD through the implicit GET route without a body', async () => {
    let executions = 0;
    const countedTrail = trail('counted', {
      implementation: () => {
        executions += 1;
        return Result.ok({ executions });
      },
      input: z.object({}),
      intent: 'read',
      output: z.object({ executions: z.number() }),
    });
    const app = createApp(topo('surface-head', { countedTrail }));

    const response = await app.request('/counted', { method: 'HEAD' });

    expect(response.status).toBe(200);
    expect(response.body).toBeNull();
    expect(await response.text()).toBe('');
    expect(executions).toBe(1);
  });

  test('a notFound handler set on the app replaces the standard answer', async () => {
    const app = createApp(topo('testapp', { echoTrail }));
    app.notFound((c) => c.text('custom', 404));

    const response = await app.request('/missing');

    expect(response.status).toBe(404);
    expect(await response.text()).toBe('custom');
  });

  test('surface starts a Bun server and returns a close handle', async () => {
    const graph = topo('surface-api', { echoTrail });
    const handle = await surface(graph, { port: 0 });

    try {
      const response = await fetch(new URL('/echo?message=hello', handle.url));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ data: { reply: 'hello' } });
    } finally {
      await handle.close();
    }
  });

  test('repeated query keys arrive as arrays for GET routes', async () => {
    const graph = topo('surface-api', { tagsTrail });
    const app = createApp(graph);

    const response = await app.request('/tags?tags=red&tags=blue', {
      method: 'GET',
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: { tags: ['red', 'blue'] },
    });
  });

  test('single query values arrive as one-element arrays for declared array fields', async () => {
    const graph = topo('surface-api', { tagsTrail });
    const app = createApp(graph);

    const response = await app.request('/tags?tags=solo', {
      method: 'GET',
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { tags: ['solo'] } });
  });

  test('default JSON body cap rejects request bodies over 1 MiB', async () => {
    const graph = topo('surface-api', { echoBodyTrail });
    const app = createApp(graph);
    const body = JSON.stringify({ message: 'x'.repeat(1024 * 1024) });

    const response = await app.request('/echo/body', {
      body,
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    });

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({
      error: {
        category: 'validation',
        code: 'ValidationError',
        message: 'JSON request body exceeds 1048576 bytes',
      },
    });
  });

  test('malformed Content-Length is rejected as invalid body metadata', async () => {
    const graph = topo('surface-api', { echoBodyTrail });
    const app = createApp(graph);

    const response = await app.request('/echo/body', {
      headers: { 'Content-Length': 'abc' },
      method: 'POST',
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: {
        category: 'validation',
        code: 'ValidationError',
        message: 'Invalid Content-Length header',
      },
    });
  });

  test('maxJsonBodyBytes overrides the default JSON body cap', async () => {
    const graph = topo('surface-api', { echoBodyTrail });
    const app = createApp(graph, { maxJsonBodyBytes: 2 * 1024 * 1024 });
    const message = 'x'.repeat(1024 * 1024);

    const response = await app.request('/echo/body', {
      body: JSON.stringify({ message }),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: { length: message.length },
    });
  });

  test('uses Hono cached bodies when upstream middleware already read JSON', async () => {
    const graph = topo('surface-api', { echoBodyTrail });
    const app = createApp(graph);
    app.use('/echo/body', async (c, next) => {
      expect(await c.req.json()).toEqual({ message: 'cached body' });
      await next();
    });

    const response = await app.request('/echo/body', {
      body: JSON.stringify({ message: 'cached body' }),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: { length: 'cached body'.length },
    });
  });

  test('applies the JSON body cap to cached request text', async () => {
    const graph = topo('surface-api', { echoBodyTrail });
    const app = createApp(graph, { maxJsonBodyBytes: 20 });
    const body = JSON.stringify({ message: 'cached body' });

    app.use('/echo/body', async (c, next) => {
      expect(await c.req.text()).toBe(body);
      await next();
    });

    const response = await app.request('/echo/body', {
      body,
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    });

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({
      error: {
        category: 'validation',
        code: 'ValidationError',
        message: 'JSON request body exceeds 20 bytes',
      },
    });
  });

  test('materializes webhook sources as Hono routes', async () => {
    const graph = topo('surface-api', { paymentWebhookTrail });
    const app = createApp(graph);

    const response = await app.request('/webhooks/payment', {
      body: JSON.stringify({ paymentId: 'pay_1' }),
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': webhookSecret,
      },
      method: 'POST',
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: { paymentId: 'pay_1' },
    });
  });

  test('webhook verification failures map through surface errors', async () => {
    const graph = topo('surface-api', { paymentWebhookTrail });
    const app = createApp(graph);

    const response = await app.request('/webhooks/payment', {
      body: JSON.stringify({ paymentId: 'pay_1' }),
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': 'wrong',
      },
      method: 'POST',
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: {
        category: 'permission',
        code: 'PermissionError',
        message: 'Invalid webhook secret',
      },
    });
  });

  test('webhook verification failures emit invalid activation trace records', async () => {
    const records: TraceRecord[] = [];
    const graph = topo('surface-api', { paymentWebhookTrail });
    const app = createApp(graph);
    registerTraceSink(createCapturingSink(records));

    try {
      const response = await app.request('/webhooks/payment', {
        body: JSON.stringify({ paymentId: 'pay_1' }),
        headers: {
          'Content-Type': 'application/json',
          'X-Webhook-Secret': 'wrong',
        },
        method: 'POST',
      });

      expect(response.status).toBe(403);
      expect(
        records.find(
          (record) =>
            record.kind === 'activation' &&
            record.name === 'activation.webhook.invalid'
        )
      ).toMatchObject({
        errorCategory: 'permission',
        status: 'err',
      });
    } finally {
      clearTraceSink();
    }
  });

  test('webhook payload validation failures return 400', async () => {
    const graph = topo('surface-api', { paymentWebhookTrail });
    const app = createApp(graph);

    const response = await app.request('/webhooks/payment', {
      body: JSON.stringify({ paymentId: 123 }),
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': webhookSecret,
      },
      method: 'POST',
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: {
        category: 'validation',
        code: 'ValidationError',
      },
    });
  });

  test('empty webhook bodies parse as empty objects', async () => {
    const graph = topo('surface-api', { emptyWebhookTrail });
    const app = createApp(graph);

    const response = await app.request('/webhooks/empty', {
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: { ok: true },
    });
  });

  test('generic non-TrailsError results redact public 500 responses and keep diagnostics', async () => {
    const graph = topo('surface-api', { genericErrorTrail });
    const app = createApp(graph);

    const response = await app.request('/generic/error', {
      headers: { 'X-Request-ID': 'req-123' },
      method: 'GET',
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: {
        category: 'internal',
        code: 'InternalError',
        message: 'Internal server error',
      },
    });
    expect(loggedErrors).toHaveLength(1);
    expect(loggedErrors[0]?.[0]).toBe(
      '[ontrails:http/fetch] Internal error (req-123)'
    );
    const loggedError = loggedErrors[0]?.[1];
    expect(loggedError).toMatchObject({
      message: 'database [REDACTED]',
      name: 'Error',
    });
    expect(JSON.stringify(loggedError)).not.toContain('secret');
  });

  test('TrailsError responses redact public error messages', async () => {
    const graph = topo('surface-api', { sensitivePermissionTrail });
    const app = createApp(graph);

    const response = await app.request('/sensitive/permission', {
      method: 'GET',
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: {
        category: 'permission',
        code: 'PermissionError',
        message: 'Denied [REDACTED]',
      },
    });
    expect(loggedErrors).toHaveLength(0);
  });

  test('a presented credential fails as 401 without a Hono permit policy', async () => {
    let invoked = false;
    const openTrail = trail('open.read', {
      implementation: () => {
        invoked = true;
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      intent: 'read',
      output: z.object({ ok: z.boolean() }),
    });
    const graph = topo('surface-api', { openTrail });
    const app = createApp(graph);

    const response = await app.request('/open/read', {
      headers: { Authorization: 'Basic nope' },
      method: 'GET',
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: {
        category: 'auth',
        code: 'AuthError',
        message:
          'A credential was presented but this HTTP surface has no permit resolver; configure resolvePermit with a verifier.',
      },
    });
    expect(invoked).toBe(false);
  });

  test('protected trails without a Hono permit policy are refused at build time', () => {
    const protectedTrail = trail('permit.scope', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      intent: 'read',
      output: z.object({ ok: z.boolean() }),
      permit: { scopes: ['thing:read'] },
    });
    expect(() => createApp(topo('surface-api', { protectedTrail }))).toThrow(
      /permit\.scope/
    );
  });

  test('malformed Authorization reaches the configured Hono permit policy', async () => {
    // Bearer parsing derives a credential candidate; it is not an authentication gate:
    // the configured policy owns scheme decisions and sees the raw header.
    let observed: { authorization?: string; bearerToken?: string } | undefined;
    const protectedTrail = trail('permit.malformed', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      intent: 'read',
      output: z.object({ ok: z.boolean() }),
      permit: { scopes: ['thing:read'] },
    });
    const graph = topo('surface-api', { protectedTrail });
    const app = createApp(graph, {
      resolvePermit: ({ authorization, bearerToken }) => {
        observed = { authorization, bearerToken };
        return Result.ok({ actors: [], id: 'user-1', scopes: ['thing:read'] });
      },
    });

    const response = await app.request('/permit/malformed', {
      headers: { Authorization: 'Basic nope' },
      method: 'GET',
    });

    expect(response.status).toBe(200);
    expect(observed).toEqual({
      authorization: 'Basic nope',
      bearerToken: undefined,
    });
  });

  test('non-Bearer Authorization without a resolver is refused on public Hono routes', async () => {
    const graph = topo('surface-api', { echoTrail });
    const app = createApp(graph);

    const response = await app.request('/echo?message=hello', {
      headers: { Authorization: 'Basic dXNlcjpwYXNz' },
      method: 'GET',
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { category: 'auth', code: 'AuthError' },
    });
  });

  test('resolved permits with missing scopes fail as 403 through Hono', async () => {
    let observedBearerToken: string | undefined;
    let observedHeaders: Headers | undefined;
    const protectedTrail = trail('permit.scope', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      intent: 'read',
      output: z.object({ ok: z.boolean() }),
      permit: { scopes: ['thing:read'] },
    });
    const graph = topo('surface-api', { protectedTrail });
    const app = createApp(graph, {
      resolvePermit: ({ bearerToken, headers }) => {
        observedBearerToken = bearerToken;
        observedHeaders = headers instanceof Headers ? headers : undefined;
        return Result.ok({ actors: [], id: 'user-1', scopes: [] });
      },
    });

    const response = await app.request('/permit/scope', {
      headers: {
        Authorization: 'Bearer weak',
        'X-Tenant-ID': 'tenant-1',
      },
      method: 'GET',
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: {
        category: 'permission',
        code: 'PermitError',
        message: 'Missing scopes: thing:read',
      },
    });
    expect(observedBearerToken).toBe('weak');
    expect(observedHeaders).toBeInstanceOf(Headers);
    expect(observedHeaders?.get('x-tenant-id')).toBe('tenant-1');
  });

  test('sanitizes request ids before logging diagnostics', async () => {
    const graph = topo('surface-api', { genericErrorTrail });
    const app = createApp(graph);

    const response = await app.request('/generic/error', {
      headers: { 'X-Request-ID': 'req-123 forged/line' },
      method: 'GET',
    });

    expect(response.status).toBe(500);
    expect(loggedErrors).toHaveLength(1);
    const label = loggedErrors[0]?.[0];
    expect(label).toBe(
      '[ontrails:http/fetch] Internal error (req-123_forged_line)'
    );
    expect(String(label)).not.toContain('req-123 forged');
    expect(String(label)).not.toContain('forged/line');
  });

  test('caps request ids before logging diagnostics', async () => {
    const graph = topo('surface-api', { genericErrorTrail });
    const app = createApp(graph);
    const requestId = 'x'.repeat(160);

    const response = await app.request('/generic/error', {
      headers: { 'X-Request-ID': requestId },
      method: 'GET',
    });

    expect(response.status).toBe(500);
    expect(loggedErrors).toHaveLength(1);
    expect(loggedErrors[0]?.[0]).toBe(
      `[ontrails:http/fetch] Internal error (${'x'.repeat(128)})`
    );
  });

  test('global Hono errors use the same redacted 500 response', async () => {
    const graph = topo('surface-api', { echoTrail });
    const app = createApp(graph);
    app.get('/boom', () => {
      throw new Error('token=secret');
    });

    const response = await app.request('/boom', {
      method: 'GET',
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: {
        category: 'internal',
        code: 'InternalError',
        message: 'Internal server error',
      },
    });
    expect(loggedErrors).toHaveLength(1);
    expect(loggedErrors[0]?.[0]).toBe('[ontrails:http/fetch] Internal error');
    const loggedError = loggedErrors[0]?.[1];
    expect(loggedError).toMatchObject({
      message: '[REDACTED]',
      name: 'Error',
    });
    expect(JSON.stringify(loggedError)).not.toContain('secret');
  });
});

test('serves OAuth discovery for an encoded route through the real listener', async () => {
  const origin = 'https://api.example.com';
  const guarded = trail('record.read', {
    implementation: () => Result.ok({}),
    input: z.object({}),
    intent: 'read',
    output: z.object({}),
    permit: { scopes: ['record:read'] },
  });
  const app = await surface(topo('oauth-hono', { guarded }), {
    basePath: '/café',
    hostname: '127.0.0.1',
    oauth: {
      issuer: 'https://issuer.example.com',
      resource: origin,
      useConfiguredOrigin: true,
    },
    port: 0,
    resolvePermit: () => Result.ok(null),
  });
  const exactPath = '/caf%C3%A9/record/read?page=2';
  const discoveryPath = `/.well-known/oauth-protected-resource${exactPath}`;
  try {
    const response = await fetch(new URL(exactPath, app.url));
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toContain(
      `resource_metadata="${origin}${discoveryPath}"`
    );
    const metadata = await fetch(new URL(discoveryPath, app.url));
    expect(metadata.headers.get('Cache-Control')).toBe('public');
    expect(await metadata.json()).toMatchObject({
      resource: `${origin}${exactPath}`,
      scopes_supported: ['record:read'],
    });
  } finally {
    await app.close();
  }
});
