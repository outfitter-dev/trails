import { describe, expect, test } from 'bun:test';
import { NotFoundError, Result, topo, trail, webhook } from '@ontrails/core';
import { z } from 'zod';

import { createApp } from '../bun.js';
import { createFetchHandler } from '../fetch.js';

const show = trail('show', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({ id: z.string() }),
  intent: 'read',
  output: z.object({ ok: z.boolean() }),
});
const missing = trail('missing', {
  implementation: () => Result.err(new NotFoundError('no such record')),
  input: z.object({}),
  intent: 'read',
  output: z.object({}),
});
const save = trail('save', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({ id: z.string() }),
  intent: 'write',
  output: z.object({ ok: z.boolean() }),
});
const event = webhook('webhook.event', {
  parse: z.object({ id: z.string() }),
  path: '/events',
});
const consume = trail('consume', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({ id: z.string() }),
  on: [event],
  output: z.object({ ok: z.boolean() }),
});
const app = topo('request-id', { consume, event, missing, save, show });

const hosts = {
  bun: createApp(app).fetch,
  fetch: createFetchHandler(app),
};

const cases: readonly [string, number, string, RequestInit][] = [
  ['a success', 200, '/show?id=1', {}],
  ['a trail error', 404, '/missing', {}],
  ['invalid input', 400, '/show', {}],
  ['an unreadable body', 400, '/save', { body: '{', method: 'POST' }],
  ['a webhook', 200, '/events', { body: '{"id":"1"}', method: 'POST' }],
  ['an unknown route', 404, '/unknown', {}],
];

describe.each(Object.entries(hosts))('%s request ID', (_host, handle) => {
  test.each(cases)('comes back on %s', async (_name, status, path, init) => {
    const response = await handle(
      new Request(`https://example.test${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          'X-Request-ID': 'req-1',
        },
      })
    );
    expect(response.status).toBe(status);
    expect(response.headers.get('X-Request-ID')).toBe('req-1');
  });

  test('is left out when the caller sent none', async () => {
    const response = await handle(
      new Request('https://example.test/show?id=1')
    );
    expect(response.headers.has('X-Request-ID')).toBe(false);
  });
});

test('comes back on a method that Bun refuses', async () => {
  const response = await hosts.bun(
    new Request('https://example.test/show', {
      headers: { 'X-Request-ID': 'req-1' },
      method: 'DELETE',
    })
  );
  expect(response.status).toBe(405);
  expect(response.headers.get('X-Request-ID')).toBe('req-1');
});
