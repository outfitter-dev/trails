/* oxlint-disable require-await -- test mocks satisfy async interface without awaiting */
import { describe, test, expect, afterEach } from 'bun:test';

import {
  AuthError,
  CancelledError,
  InternalError,
  NetworkError,
  NotFoundError,
  PermissionError,
  ValidationError,
  RateLimitError,
  TimeoutError,
  isRetryable,
} from '../errors.js';
import { Result } from '../result.js';

// ---------------------------------------------------------------------------
// Mock fetch
// ---------------------------------------------------------------------------

const originalFetch = globalThis.fetch;

const mockFetch = (impl: () => Promise<Response>) => {
  globalThis.fetch = impl as unknown as typeof globalThis.fetch;
};

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const fakeResponse = (
  status: number,
  options?: { headers?: Record<string, string> }
): Response => {
  const init: ResponseInit = { status };
  if (options?.headers) {
    init.headers = options.headers;
  }
  return new Response(null, init);
};

// ---------------------------------------------------------------------------
// Successful responses
// ---------------------------------------------------------------------------

const serveSlowly = () =>
  Bun.serve({
    fetch: async () => {
      await Bun.sleep(2000);
      return new Response('late');
    },
    hostname: '127.0.0.1',
    port: 0,
  });

describe('Result.fromFetch — success', () => {
  test('returns Ok with Response for 200', async () => {
    mockFetch(async () => fakeResponse(200));
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isOk()).toBe(true);
    expect(result.unwrap().status).toBe(200);
  });

  test('returns Ok for 201', async () => {
    mockFetch(async () => fakeResponse(201));
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isOk()).toBe(true);
  });

  test('returns Ok for 204', async () => {
    mockFetch(async () => fakeResponse(204));
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isOk()).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// HTTP error status mapping
// ---------------------------------------------------------------------------

describe('Result.fromFetch — status code mapping', () => {
  test('401 → AuthError', async () => {
    mockFetch(async () => fakeResponse(401));
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    expect((result as unknown as { error: Error }).error).toBeInstanceOf(
      AuthError
    );
  });

  test('403 → PermissionError', async () => {
    mockFetch(async () => fakeResponse(403));
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    expect((result as unknown as { error: Error }).error).toBeInstanceOf(
      PermissionError
    );
  });

  test('404 → NotFoundError', async () => {
    mockFetch(async () => fakeResponse(404));
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    expect((result as unknown as { error: Error }).error).toBeInstanceOf(
      NotFoundError
    );
  });

  test('429 → RateLimitError', async () => {
    mockFetch(async () => fakeResponse(429));
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    expect((result as unknown as { error: Error }).error).toBeInstanceOf(
      RateLimitError
    );
  });

  test('429 with retry-after header', async () => {
    mockFetch(async () =>
      fakeResponse(429, { headers: { 'retry-after': '30' } })
    );
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    const err = (result as unknown as { error: RateLimitError }).error;
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err.retryAfter).toBe(30);
  });

  test('500 → InternalError', async () => {
    mockFetch(async () => fakeResponse(500));
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    expect((result as unknown as { error: Error }).error).toBeInstanceOf(
      InternalError
    );
  });

  test('502 → NetworkError', async () => {
    mockFetch(async () => fakeResponse(502));
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    expect((result as unknown as { error: Error }).error).toBeInstanceOf(
      NetworkError
    );
  });

  test('504 → TimeoutError', async () => {
    mockFetch(async () => fakeResponse(504));
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    expect((result as unknown as { error: Error }).error).toBeInstanceOf(
      TimeoutError
    );
  });

  test('503 → retryable NetworkError', async () => {
    mockFetch(async () => fakeResponse(503));
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    const err = (result as unknown as { error: NetworkError }).error;
    expect(err).toBeInstanceOf(NetworkError);
    expect(err.retryable).toBe(true);
    expect(err.context).toMatchObject({ status: 503 });
  });

  test('408 → retryable TimeoutError', async () => {
    mockFetch(async () => fakeResponse(408));
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    const err = (result as unknown as { error: TimeoutError }).error;
    expect(err).toBeInstanceOf(TimeoutError);
    expect(err.retryable).toBe(true);
  });

  test('501 → InternalError (generic 5xx)', async () => {
    mockFetch(async () => fakeResponse(501));
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    expect((result as unknown as { error: Error }).error).toBeInstanceOf(
      InternalError
    );
  });

  test('400 → ValidationError', async () => {
    mockFetch(async () => fakeResponse(400));
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    expect((result as unknown as { error: Error }).error).toBeInstanceOf(
      ValidationError
    );
  });
});

// ---------------------------------------------------------------------------
// Network / abort errors
// ---------------------------------------------------------------------------

describe('Result.fromFetch — network errors', () => {
  test('TypeError → NetworkError', async () => {
    mockFetch(async () => {
      throw new TypeError('Failed to fetch');
    });
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    expect((result as unknown as { error: Error }).error).toBeInstanceOf(
      NetworkError
    );
  });

  test('live connection failures preserve the native TypeError as the NetworkError cause', async () => {
    const server = Bun.serve({
      fetch: () => new Response('ok'),
      hostname: '127.0.0.1',
      port: 0,
    });
    const { url } = server;
    await server.stop(true);

    const result = await Result.fromFetch(url);

    expect(result.isErr()).toBe(true);
    if (result.isOk()) {
      return;
    }
    expect(result.error).toBeInstanceOf(NetworkError);
    expect(result.error.cause).toBeInstanceOf(TypeError);
  });

  test('AbortError → CancelledError', async () => {
    mockFetch(async () => {
      throw new DOMException('The operation was aborted', 'AbortError');
    });
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    expect((result as unknown as { error: Error }).error).toBeInstanceOf(
      CancelledError
    );
  });

  test('a timeout signal → TimeoutError', async () => {
    mockFetch(async () => {
      throw new DOMException('The operation timed out', 'TimeoutError');
    });
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    if (result.isOk()) {
      return;
    }
    expect(result.error).toBeInstanceOf(TimeoutError);
    expect(result.error.cause).toBeInstanceOf(DOMException);
  });

  describe('against a slow live server', () => {
    test('AbortSignal.timeout → TimeoutError', async () => {
      const server = serveSlowly();
      try {
        const result = await Result.fromFetch(server.url, {
          signal: AbortSignal.timeout(30),
        });
        expect(result.isErr()).toBe(true);
        if (result.isOk()) {
          return;
        }
        expect(result.error).toBeInstanceOf(TimeoutError);
      } finally {
        await server.stop(true);
      }
    });

    test('abort with a custom reason → CancelledError, not retryable', async () => {
      const server = serveSlowly();
      try {
        for (const reason of [new Error('user stop'), 'stop']) {
          const controller = new AbortController();
          setTimeout(() => controller.abort(reason), 30);
          const result = await Result.fromFetch(server.url, {
            signal: controller.signal,
          });
          expect(result.isErr()).toBe(true);
          if (result.isOk()) {
            return;
          }
          expect(result.error).toBeInstanceOf(CancelledError);
          expect(isRetryable(result.error)).toBe(false);
          expect(result.error.cause?.message).toContain('stop');
        }
      } finally {
        await server.stop(true);
      }
    });

    test('a null init signal detaches the signal of a Request input', async () => {
      const controller = new AbortController();
      const request = new Request('https://example.com/api', {
        signal: controller.signal,
      });
      controller.abort();
      mockFetch(() => {
        throw new TypeError('fetch failed');
      });
      const result = await Result.fromFetch(request, { signal: null });
      expect(result.isErr() && result.error).toBeInstanceOf(NetworkError);
    });

    test('the signal of a Request input is honoured', async () => {
      const server = serveSlowly();
      try {
        const controller = new AbortController();
        setTimeout(() => controller.abort(new Error('user stop')), 30);
        const result = await Result.fromFetch(
          new Request(server.url, { signal: controller.signal })
        );
        expect(result.isErr()).toBe(true);
        if (result.isOk()) {
          return;
        }
        expect(result.error).toBeInstanceOf(CancelledError);
      } finally {
        await server.stop(true);
      }
    });
  });

  test('unknown thrown value → NetworkError', async () => {
    mockFetch(async () => {
      // oxlint-disable-next-line no-throw-literal -- intentionally testing non-Error rejection handling
      throw 'string error';
    });
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    expect((result as unknown as { error: Error }).error).toBeInstanceOf(
      NetworkError
    );
  });
});

// ---------------------------------------------------------------------------
// Error context
// ---------------------------------------------------------------------------

describe('Result.fromFetch — error context', () => {
  test('includes status in error context', async () => {
    mockFetch(async () => fakeResponse(404));
    const result = await Result.fromFetch('https://example.com/api');
    expect(result.isErr()).toBe(true);
    const err = (result as unknown as { error: NotFoundError }).error;
    expect(err.context?.['status']).toBe(404);
  });
});
