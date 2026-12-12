import {
  CancelledError,
  PermissionError,
  Result,
  trail,
  topo,
  ValidationError,
} from '@ontrails/core';
import { surface } from '@ontrails/rpc/websocket';
import { afterEach, describe, expect, test } from 'bun:test';
import { z } from 'zod';

import { webSocketTransport } from '../websocket.js';

let closeRunning: (() => Promise<void>) | undefined;

afterEach(async () => {
  await closeRunning?.();
  closeRunning = undefined;
});

const rpcTrail = (id: string) => ({
  id,
  input: {},
  intent: 'write' as const,
  jsonRpc: true as const,
  output: {},
});

describe('webSocketTransport', () => {
  test('calls the actual Trails WebSocket host', async () => {
    const echo = trail('echo', {
      implementation: (input) => Result.ok(input),
      input: z.object({ message: z.string() }),
      output: z.object({ message: z.string() }),
    });
    const running = await surface(topo('client-test', { echo }), { port: 0 });
    closeRunning = running.close;
    const transport = webSocketTransport({ url: running.url });

    const result = await transport.call({
      input: { message: 'hello' },
      trail: rpcTrail('echo'),
    });

    expect(result.unwrap()).toEqual({ message: 'hello' });
  });

  test('cancels a live Trails request and resolves locally', async () => {
    const entered = Promise.withResolvers<true>();
    const observed = Promise.withResolvers<true>();
    const wait = trail('wait', {
      implementation: async (_input, ctx) => {
        const aborted = Promise.withResolvers<true>();
        ctx.abortSignal.addEventListener('abort', () => aborted.resolve(true), {
          once: true,
        });
        entered.resolve(true);
        await aborted.promise;
        observed.resolve(true);
        return Result.err(new CancelledError('cancelled on host'));
      },
      input: z.object({}),
      output: z.object({ done: z.boolean() }),
    });
    const running = await surface(topo('client-test', { wait }), { port: 0 });
    closeRunning = running.close;
    const transport = webSocketTransport({ url: running.url });
    const controller = new AbortController();
    const pending = transport.call({
      input: {},
      signal: controller.signal,
      trail: rpcTrail('wait'),
    });

    await entered.promise;
    controller.abort();
    const result = await pending;
    expect(result.isErr() && result.error).toBeInstanceOf(CancelledError);
    await observed.promise;
  });

  test('cancellation does not depend on a server replying', async () => {
    const opened = Promise.withResolvers<true>();
    const received = Promise.withResolvers<unknown>();
    const host = Bun.serve({
      fetch(request, server) {
        return server.upgrade(request, {
          headers: { 'Sec-WebSocket-Protocol': 'trails.v1' },
        })
          ? undefined
          : new Response(null, { status: 400 });
      },
      hostname: '127.0.0.1',
      port: 0,
      websocket: {
        message(_ws, message) {
          const frame = JSON.parse(String(message));
          if (frame.method === 'trails.cancel') {
            received.resolve(frame.params);
          } else {
            opened.resolve(true);
          }
        },
      },
    });
    try {
      const controller = new AbortController();
      const transport = webSocketTransport({
        url: host.url.href.replace('http', 'ws'),
      });
      const pending = transport.call({
        input: {},
        signal: controller.signal,
        trail: rpcTrail('wait'),
      });
      await opened.promise;
      controller.abort();
      expect(await received.promise).toEqual({ id: 1 });
      const result = await pending;
      expect(result.isErr() && result.error).toBeInstanceOf(CancelledError);
    } finally {
      await host.stop(true);
    }
  });

  test('decodes actual host trail failures', async () => {
    const denied = trail('denied', {
      implementation: () => Result.err(new PermissionError('no access')),
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
    });
    const running = await surface(topo('client-test', { denied }), { port: 0 });
    closeRunning = running.close;

    const result = await webSocketTransport({ url: running.url }).call({
      input: {},
      trail: rpcTrail('denied'),
    });

    expect(result.isErr() && result.error).toBeInstanceOf(PermissionError);
    expect(result.isErr() && result.error.context?.['remote']).toMatchObject({
      name: 'PermissionError',
      surface: 'jsonRpc',
    });
  });

  test('rejects URL credentials and query data before opening a socket', async () => {
    let opened = false;
    const transport = webSocketTransport({
      createSocket: () => {
        opened = true;
        return new WebSocket('ws://127.0.0.1:1');
      },
      url: 'wss://user:secret@example.com/rpc?token=secret',
    });

    const result = await transport.call({ input: {}, trail: rpcTrail('echo') });

    expect(result.isErr() && result.error).toBeInstanceOf(ValidationError);
    expect(opened).toBe(false);
  });
});
