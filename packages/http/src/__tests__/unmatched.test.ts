import { describe, expect, test } from 'bun:test';

import { createUnmatchedHandler } from '../unmatched.js';

const routes = [
  { method: 'GET', path: '/peak' },
  { method: 'DELETE', path: '/peak' },
  { method: 'POST', path: '/hooks/:id' },
] as const;

const send = (
  path: string,
  method: string,
  options?: Parameters<typeof createUnmatchedHandler>[1]
): Response =>
  createUnmatchedHandler(
    routes,
    options
  )(new Request(`https://example.test${path}`, { method }));

describe('createUnmatchedHandler', () => {
  test('lists every method the path has', () => {
    const response = send('/peak', 'PUT');

    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('DELETE, GET');
  });

  test('lists HEAD only for a host that serves it', () => {
    const response = send('/peak', 'PUT', { servesHead: true });

    expect(response.headers.get('Allow')).toBe('DELETE, GET, HEAD');
    expect(
      send('/hooks/1', 'GET', { servesHead: true }).headers.get('Allow')
    ).toBe('POST');
  });

  test('matches a path with a dynamic segment', () => {
    expect(send('/hooks/1', 'GET').status).toBe(405);
    expect(send('/hooks/', 'GET').status).toBe(404);
  });

  test('answers HEAD without a body', async () => {
    const wrongMethod = send('/hooks/1', 'HEAD');

    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get('Allow')).toBe('POST');
    expect(await wrongMethod.text()).toBe('');
    expect(send('/nowhere', 'HEAD').status).toBe(404);
  });
});
