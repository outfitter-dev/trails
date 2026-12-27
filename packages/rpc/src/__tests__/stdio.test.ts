import { describe, expect, test } from 'bun:test';
import { AuthError, CancelledError, Result, topo, trail } from '@ontrails/core';
import { authResource } from '@ontrails/permits';
import { z } from 'zod';

import { createRpcStdioHost, surface } from '../stdio.js';
import type { ResolveRpcPermitInput, RpcStdioOptions } from '../stdio.js';

const whoami = trail('whoami', {
  implementation: (_input, ctx) =>
    Result.ok({
      admission: ctx.permit?.admission?.kind ?? 'none',
      id: ctx.permit?.id ?? 'anonymous',
    }),
  input: z.object({}),
  intent: 'read',
  output: z.object({ admission: z.string(), id: z.string() }),
  permit: { scopes: ['self:read'] },
});

const echo = trail('echo', {
  implementation: (input) => Result.ok({ text: input.text }),
  input: z.object({ text: z.string() }),
  intent: 'read',
  output: z.object({ text: z.string() }),
});

/** Answers only once `release` resolves, or fails when its call is aborted. */
const gated = (release: Promise<unknown>, onAbort: () => void = () => {}) =>
  trail('gated', {
    implementation: async (_input, ctx) => {
      const aborted = Promise.withResolvers<'aborted'>();
      ctx.abortSignal.addEventListener('abort', () => {
        onAbort();
        aborted.resolve('aborted');
      });
      const outcome = await Promise.race([release, aborted.promise]);
      return outcome === 'aborted'
        ? Result.err(new CancelledError('aborted'))
        : Result.ok({ ok: true });
    },
    input: z.object({}),
    intent: 'read',
    output: z.object({ ok: z.boolean() }),
  });

const graph = topo('rpc-stdio', { echo, whoami });

const request = (method: string, params: object = {}, id = 1): string =>
  JSON.stringify({ id, jsonrpc: '2.0', method, params });

/** Bytes as the client wrote them, split where the pipe split them. */
const inputOf = (
  chunks: readonly (string | Uint8Array)[],
  end = true
): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start: (controller) => {
      for (const chunk of chunks) {
        controller.enqueue(
          typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk
        );
      }
      if (end) {
        controller.close();
      }
    },
  });

const collector = (): {
  readonly lines: () => readonly unknown[];
  readonly output: WritableStream<Uint8Array>;
} => {
  const decoder = new TextDecoder();
  let text = '';
  return {
    lines: () =>
      text
        .split('\n')
        .filter((line) => line.length > 0)
        .map((line): unknown => JSON.parse(line)),
    output: new WritableStream({
      write: (chunk) => {
        text += decoder.decode(chunk, { stream: true });
      },
    }),
  };
};

const serve = async (
  chunks: readonly (string | Uint8Array)[],
  options: RpcStdioOptions = {},
  app = graph
) => {
  const { lines, output } = collector();
  const host = createRpcStdioHost(app, options).unwrap();
  const connection = await host.connect({ input: inputOf(chunks), output });
  const close = await connection.closed;
  return { close, lines: lines() };
};

describe('stdio framing', () => {
  test('joins split lines, skips blank ones and reads an unterminated last line', async () => {
    const first = request('echo', { text: 'café' });
    const bytes = new TextEncoder().encode(`${first}\r\n\n`);
    // Cuts the two-byte é in half.
    const cut = bytes.indexOf(195) + 1;
    const { close, lines } = await serve([
      bytes.subarray(0, cut),
      bytes.subarray(cut),
      request('echo', { text: 'b' }, 2),
    ]);
    expect(lines).toMatchObject([
      { id: 1, result: { text: 'café' } },
      { id: 2, result: { text: 'b' } },
    ]);
    expect(close).toMatchObject({ code: 1000 });
  });

  test('keeps a newline inside a value on one line', async () => {
    const { lines } = await serve([request('echo', { text: 'a\nb' })]);
    expect(lines).toMatchObject([{ result: { text: 'a\nb' } }]);
  });

  test('answers a parse error for bytes that are not UTF-8 instead of changing them', async () => {
    const line = new TextEncoder().encode(request('echo', { text: '?' }));
    line[line.indexOf(63)] = 255;
    const { lines } = await serve([
      line,
      '\n',
      request('echo', { text: 'ok' }),
    ]);
    expect(lines).toMatchObject([
      { error: { code: -32_700 }, id: null },
      { result: { text: 'ok' } },
    ]);
  });

  test('counts the limit per line, not per chunk', async () => {
    const line = `${request('echo', { text: 'x' })}\n`;
    const { close, lines } = await serve([line.repeat(5)], {
      maxFrameBytes: line.length,
    });
    expect(lines).toHaveLength(5);
    expect(close.code).toBe(1000);
  });

  test('closes 1009 before an endless line is finished', async () => {
    const { output } = collector();
    const host = createRpcStdioHost(graph, { maxFrameBytes: 8 }).unwrap();
    const connection = await host.connect({
      input: inputOf(['123456789'], false),
      output,
    });
    expect(await connection.closed).toMatchObject({ code: 1009 });
  });
});

describe('stdio lifetime', () => {
  test('lets running calls answer after the client closes its input', async () => {
    const release = Promise.withResolvers<undefined>();
    const answered = serve(
      [request('gated')],
      {},
      topo('gated', {
        gated: gated(release.promise),
      })
    );
    await Bun.sleep(5);
    release.resolve();
    const { lines } = await answered;
    expect(lines).toMatchObject([{ result: { ok: true } }]);
  });

  test('aborts calls that outlive the grace after the input closes', async () => {
    let aborted = false;
    const { close } = await serve(
      [request('gated')],
      { inputClosedGraceMs: 1 },
      topo('gated', {
        gated: gated(Promise.withResolvers().promise, () => {
          aborted = true;
        }),
      })
    );
    expect(close.code).toBe(1000);
    expect(aborted).toBe(true);
  });

  test('close announces draining, aborts running calls and is safe to repeat', async () => {
    let aborted = false;
    const { lines, output } = collector();
    const host = createRpcStdioHost(
      topo('gated', {
        gated: gated(Promise.withResolvers().promise, () => {
          aborted = true;
        }),
      })
    ).unwrap();
    const connection = await host.connect({
      input: inputOf([`${request('gated')}\n`], false),
      output,
    });
    await Bun.sleep(5);
    await Promise.all([connection.close(), connection.close()]);
    expect(await connection.closed).toMatchObject({ code: 1001 });
    expect(aborted).toBe(true);
    expect(lines()).toEqual([{ jsonrpc: '2.0', method: 'trails.draining' }]);
  });

  test('ends the output while the input is still cleaning up', async () => {
    let ended = false;
    const host = createRpcStdioHost(graph).unwrap();
    const connection = await host.connect({
      input: new ReadableStream({
        cancel: () => Promise.withResolvers<never>().promise,
      }),
      output: new WritableStream({
        close: () => {
          ended = true;
        },
      }),
    });
    await connection.close();
    expect(await connection.closed).toMatchObject({ code: 1001 });
    expect(ended).toBe(true);
  });

  test('aborts running calls when the client stops reading', async () => {
    const host = createRpcStdioHost(graph).unwrap();
    const connection = await host.connect({
      input: inputOf([`${request('echo', { text: 'a' })}\n`], false),
      output: new WritableStream({
        write: () => Promise.reject(new Error('EPIPE')),
      }),
    });
    expect(await connection.closed).toMatchObject({
      code: 1000,
      error: { message: 'EPIPE' },
      reason: 'client stopped reading',
    });
  });

  test('notices a client that stops reading while a call is silent', async () => {
    let aborted = false;
    const host = createRpcStdioHost(
      topo('gated', {
        gated: gated(Promise.withResolvers().promise, () => {
          aborted = true;
        }),
      })
    ).unwrap();
    const output = new TransformStream<Uint8Array, Uint8Array>();
    const connection = await host.connect({
      input: inputOf([`${request('gated')}\n`], false),
      output: output.writable,
    });
    await Bun.sleep(5);
    await output.readable.cancel();
    expect(await connection.closed).toMatchObject({
      code: 1000,
      reason: 'client stopped reading',
    });
    expect(aborted).toBe(true);
  });

  test.each([
    ['fails', () => Promise.reject(new Error('EPIPE')), 'EPIPE'],
    [
      'never finishes',
      () => Promise.withResolvers<undefined>().promise,
      'did not read the last output',
    ],
  ])(
    'reports a last answer whose write %s after the input closed',
    async (_, write, message) => {
      const release = Promise.withResolvers<undefined>();
      const host = createRpcStdioHost(
        topo('gated', { gated: gated(release.promise) })
      ).unwrap();
      const connection = await host.connect({
        input: inputOf([`${request('gated')}\n`]),
        output: new WritableStream({ write }),
      });
      await Bun.sleep(5);
      release.resolve();
      expect(await connection.closed).toMatchObject({
        code: 1000,
        error: { message: expect.stringContaining(message) },
        reason: 'client stopped reading',
      });
    }
  );

  test('closes 1013 when the client stops taking output', async () => {
    const line = `${request('echo', { text: 'x'.repeat(100) })}\n`;
    const host = createRpcStdioHost(graph, {
      backpressureHardLimitBytes: 150,
    }).unwrap();
    const connection = await host.connect({
      input: inputOf([line, line], false),
      output: new WritableStream({
        write: () => Promise.withResolvers<undefined>().promise,
      }),
    });
    expect(await connection.closed).toMatchObject({ code: 1013 });
  });
});

describe('stdio identity', () => {
  const call = request('whoami');

  test('admits a stated permit when the app has nothing to verify against', async () => {
    const { lines } = await serve([call], {
      launchCredentials: {
        permit: { actors: [], id: 'me', scopes: ['self:read'] },
      },
    });
    expect(lines).toMatchObject([
      { result: { admission: 'asserted', id: 'me' } },
    ]);
  });

  test('refuses a stated permit when the app declares an auth resource', async () => {
    const { close, lines } = await serve(
      [call],
      { launchCredentials: { devPermit: true } },
      topo('rpc-stdio-auth', { authResource, whoami })
    );
    expect(lines).toEqual([]);
    expect(close).toMatchObject({ code: 1008, error: { name: 'AuthError' } });
  });

  test('gives the resolver a launch token in the shape an upgrade request has', async () => {
    const seen: ResolveRpcPermitInput[] = [];
    const { lines } = await serve([call, '\n', call], {
      launchCredentials: { token: 'abc' },
      resolvePermit: (input) => {
        seen.push(input);
        return Result.ok({ actors: [], id: 'verified', scopes: ['self:read'] });
      },
    });
    expect(lines).toMatchObject([
      { result: { admission: 'verified', id: 'verified' } },
      { result: { admission: 'verified', id: 'verified' } },
    ]);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      authorization: 'Bearer abc',
      bearerToken: 'abc',
    });
    expect(seen[0]?.headers.get('authorization')).toBe('Bearer abc');
  });

  test('closes 1008 when the resolver throws, and surface throws the refusal', async () => {
    const thrown = await serve([call], {
      launchCredentials: { token: 'abc' },
      resolvePermit: () => {
        throw new Error('issuer unreachable');
      },
    });
    expect(thrown.close).toMatchObject({
      code: 1008,
      error: { message: 'issuer unreachable' },
    });

    const { output } = collector();
    let failure: unknown;
    try {
      await surface(graph, {
        input: inputOf([call]),
        launchCredentials: { token: 'abc' },
        output,
        resolvePermit: () => Result.err(new AuthError('unknown token')),
      });
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(AuthError);
  });

  test('closes 1008 once the launch permit has expired', async () => {
    const { close, lines } = await serve([call], {
      launchCredentials: { token: 'abc' },
      resolvePermit: () =>
        Result.ok({
          actors: [],
          expiresAt: Date.now() - 1,
          id: 'old',
          scopes: ['self:read'],
        }),
    });
    expect(lines).toMatchObject([{ error: { data: { category: 'auth' } } }]);
    expect(close.code).toBe(1008);
  });
});
