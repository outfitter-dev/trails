import {
  CancelledError,
  PermissionError,
  PermitError,
  Result,
  ValidationError,
} from '@ontrails/core';
import { describe, expect, test } from 'bun:test';

import { fetchTransport } from '../fetch.js';

const trail = {
  http: { inputSource: 'body' as const, method: 'POST', path: '/event/create' },
  id: 'event.create',
  input: {},
  intent: 'write' as const,
  jsonRpc: true as const,
  output: {},
};

const capture = () => {
  const seen: Request[] = [];
  const fetch = async (input: URL, init: RequestInit) => {
    seen.push(new Request(input, init));
    return Response.json({ data: {} });
  };
  return { fetch, seen };
};

describe('fetchTransport', () => {
  test('joins the protected base path and sends JSON with a fresh credential', async () => {
    const seen: Request[] = [];
    const transport = fetchTransport({
      baseUrl: 'https://junction.example.com/api',
      credential: async () => 'secret',
      fetch: async (input, init) => {
        seen.push(new Request(input, init));
        return Response.json({ data: { id: 'evt-1' } });
      },
    });

    const result = await transport.call({ input: { name: 'launch' }, trail });

    expect(result.unwrap()).toEqual({ id: 'evt-1' });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe('https://junction.example.com/api/event/create');
    expect(seen[0]?.headers.get('authorization')).toBe('Bearer secret');
    expect(seen[0]?.headers.get('content-type')).toBe('application/json');
    expect(await seen[0]?.json()).toEqual({ name: 'launch' });
  });

  test('round-trips scalar and array query fields as repeated parameters', async () => {
    let url: URL | undefined;
    const transport = fetchTransport({
      baseUrl: new URL('https://junction.example.com/api/'),
      fetch: async (input, init) => {
        url = new URL(new Request(input, init).url);
        return Response.json({ data: { ok: true } });
      },
    });

    const result = await transport.call({
      input: { active: true, count: 2, tag: ['one', 'two'] },
      trail: {
        ...trail,
        http: { inputSource: 'query', method: 'GET', path: '/event/list' },
        id: 'event.list',
      },
    });

    expect(result.isOk()).toBe(true);
    expect(url?.pathname).toBe('/api/event/list');
    expect(url?.searchParams.get('active')).toBe('true');
    expect(url?.searchParams.get('count')).toBe('2');
    expect(url?.searchParams.getAll('tag')).toEqual(['one', 'two']);
  });

  test('decodes the HTTP error envelope into a core class', async () => {
    const transport = fetchTransport({
      baseUrl: 'https://junction.example.com/api',
      fetch: async () =>
        Response.json(
          {
            error: {
              category: 'permission',
              code: 'PermissionError',
              message: 'denied',
            },
          },
          { status: 403 }
        ),
    });

    const result = await transport.call({ input: {}, trail });

    expect(result.isErr() && result.error).toBeInstanceOf(PermissionError);
    expect(result.isErr() && result.error.context?.['remote']).toMatchObject({
      code: 403,
      name: 'PermissionError',
      retryableEvidence: 'category-default',
    });
  });

  test('refuses nested query values instead of lossy stringification', async () => {
    let called = false;
    const transport = fetchTransport({
      baseUrl: 'https://junction.example.com/api',
      fetch: async () => {
        called = true;
        return Response.json({ data: null });
      },
    });

    const result = await transport.call({
      input: { filter: { status: 'open' } },
      trail: {
        ...trail,
        http: { inputSource: 'query', method: 'GET', path: '/event/list' },
      },
    });

    expect(result.isErr() && result.error).toBeInstanceOf(ValidationError);
    expect(called).toBe(false);
  });

  test('rejects query values that have no lossless URL representation', async () => {
    let calls = 0;
    const transport = fetchTransport({
      baseUrl: 'https://example.test',
      fetch: async () => {
        calls += 1;
        return Response.json({ data: {} });
      },
    });
    for (const value of [[], null, [null], Number.NaN]) {
      const result = await transport.call({
        input: { tags: value },
        trail: {
          ...trail,
          http: { inputSource: 'query', method: 'GET', path: '/event/list' },
        },
      });
      expect(result.isErr() && result.error).toBeInstanceOf(ValidationError);
    }
    expect(calls).toBe(0);
  });

  test('refuses ambiguous envelopes and never includes a provider exception in a result', async () => {
    const transport = fetchTransport({
      baseUrl: 'https://example.test',
      fetch: async () => Response.json({ data: {}, error: {} }),
    });
    const result = await transport.call({ input: {}, trail });
    expect(result.isErr() && result.error).toBeInstanceOf(ValidationError);
    const unavailable = fetchTransport({
      baseUrl: 'https://example.test',
      credential: () => {
        throw new Error('private material');
      },
    });
    const denied = await unavailable.call({ input: {}, trail });
    expect(denied.isErr()).toBe(true);
    if (denied.isErr()) {
      expect(denied.error.cause).toBeUndefined();
    }
  });

  test('refuses embedded credentials and redirected responses', async () => {
    const withCredentials = fetchTransport({
      baseUrl: 'https://user:secret@junction.example.com/api',
      fetch: async () => Response.json({ data: null }),
    });
    const credentialResult = await withCredentials.call({ input: {}, trail });
    expect(credentialResult.isErr() && credentialResult.error).toBeInstanceOf(
      ValidationError
    );

    const redirected = fetchTransport({
      baseUrl: 'https://junction.example.com/api',
      fetch: async () => {
        const response = Response.json({ data: null });
        Object.defineProperty(response, 'redirected', { value: true });
        return response;
      },
    });
    const redirectResult = await redirected.call({ input: {}, trail });
    expect(redirectResult.isErr() && redirectResult.error).toBeInstanceOf(
      ValidationError
    );
  });

  test('returns CancelledError when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const transport = fetchTransport({
      baseUrl: 'https://junction.example.com/api',
      fetch: async () => Response.json({ data: null }),
    });

    const result = await transport.call({
      input: {},
      signal: controller.signal,
      trail,
    });

    expect(result.isErr() && result.error).toBeInstanceOf(CancelledError);
  });

  test('returns CancelledError when cancellation interrupts the response body', async () => {
    const controller = new AbortController();
    const reading = Promise.withResolvers<true>();
    const held = Promise.withResolvers<undefined>();
    const transport = fetchTransport({
      baseUrl: 'https://junction.example.com/api',
      fetch: async (_input, init) => {
        const stream = new ReadableStream<Uint8Array>({
          pull(streamController) {
            reading.resolve(true);
            init.signal?.addEventListener(
              'abort',
              () =>
                streamController.error(
                  new DOMException('The operation was aborted', 'AbortError')
                ),
              { once: true }
            );
            return held.promise;
          },
          start(streamController) {
            streamController.enqueue(new TextEncoder().encode('{"data":'));
          },
        });
        return new Response(stream, {
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    const pending = transport.call({
      input: {},
      signal: controller.signal,
      trail,
    });
    await reading.promise;
    controller.abort();
    const result = await pending;

    expect(result.isErr() && result.error).toBeInstanceOf(CancelledError);
  });

  test('keeps an un-aborted malformed response classified as invalid JSON', async () => {
    const transport = fetchTransport({
      baseUrl: 'https://junction.example.com/api',
      fetch: async () =>
        new Response('{"data":', {
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    const result = await transport.call({ input: {}, trail });

    expect(result.isErr() && result.error).toBeInstanceOf(ValidationError);
    expect(result.isErr() && result.error.context).toMatchObject({
      reason: 'invalid_http_json',
    });
  });
  describe('credentials', () => {
    test('calls a public trail anonymously while signed in', async () => {
      const { fetch, seen } = capture();
      let reads = 0;
      const transport = fetchTransport({
        baseUrl: 'https://example.test',
        credential: () => {
          reads += 1;
          return 'secret';
        },
        fetch,
      });

      const result = await transport.call({
        input: {},
        trail: { ...trail, permit: 'public' },
      });

      expect(result.isOk()).toBe(true);
      expect(reads).toBe(0);
      expect(seen[0]?.headers.has('authorization')).toBe(false);
    });

    test('passes the call signal and accepts a Result-shaped token', async () => {
      const { fetch, seen } = capture();
      const controller = new AbortController();
      let received: AbortSignal | undefined;
      const transport = fetchTransport({
        baseUrl: 'https://example.test',
        credential: async (signal) => {
          received = signal;
          return Result.ok('stored');
        },
        fetch,
      });

      await transport.call({ input: {}, signal: controller.signal, trail });

      expect(received).toBe(controller.signal);
      expect(seen[0]?.headers.get('authorization')).toBe('Bearer stored');
    });

    test('sends no header when the source reports signed out', async () => {
      const { fetch, seen } = capture();
      const transport = fetchTransport({
        baseUrl: 'https://example.test',
        credential: () => Result.ok(),
        fetch,
      });

      await transport.call({ input: {}, trail });

      expect(seen[0]?.headers.has('authorization')).toBe(false);
    });

    test('reports cancellation when the call aborts during the credential read', async () => {
      const { fetch, seen } = capture();
      const controller = new AbortController();
      const transport = fetchTransport({
        baseUrl: 'https://example.test',
        credential: () => {
          controller.abort();
          return Result.err(new PermitError('Refresh did not finish.'));
        },
        fetch,
      });

      const result = await transport.call({
        input: {},
        signal: controller.signal,
        trail,
      });

      expect(result.isErr() && result.error).toBeInstanceOf(CancelledError);
      expect(seen).toHaveLength(0);
    });

    test('returns a credential error unchanged and sends nothing', async () => {
      const { fetch, seen } = capture();
      const denied = new PermitError('Sign in again with `app auth login`.');
      const transport = fetchTransport({
        baseUrl: 'https://example.test',
        credential: () => Result.err(denied),
        fetch,
      });

      const result = await transport.call({ input: {}, trail });

      expect(result.isErr() && result.error).toBe(denied);
      expect(seen).toHaveLength(0);
    });
  });
});
