import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';

import {
  AuthError,
  createTrailContext,
  NotFoundError,
  Result,
  topo,
  trail,
  ValidationError,
} from '@ontrails/core';
import { z } from 'zod';

import {
  createRpcWebSocketHost,
  RPC_CLOSE_CODES,
  surface,
} from '../websocket.js';
import type {
  ResolveRpcPermit,
  RpcSocketData,
  SurfaceRpcWebSocketResult,
} from '../websocket.js';

const greet = trail('greet', {
  implementation: (input: { name: string }) =>
    Result.ok({ greeting: `Hello, ${input.name}!` }),
  input: z.object({ name: z.string() }),
  intent: 'read',
  output: z.object({ greeting: z.string() }),
});

const missing = trail('record.get', {
  implementation: (input: { id: string }) =>
    Result.err(new NotFoundError(`record ${input.id} missing`)),
  input: z.object({ id: z.string() }),
  intent: 'read',
  output: z.object({ id: z.string() }),
});

const guarded = trail('record.update', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
  intent: 'write',
  output: z.object({ ok: z.boolean() }),
  permit: { scopes: ['record:write'] },
});

const reporting = trail('report', {
  implementation: (_input, ctx) => {
    ctx.progress?.({ current: 1, total: 1, ts: 't', type: 'progress' });
    return Result.ok({ ok: true });
  },
  input: z.object({}),
  intent: 'read',
  output: z.object({ ok: z.boolean() }),
});

const graph = topo('ws-app', { greet, guarded, missing, reporting });

/** The topo exposes a protected trail, so every host needs a resolver; this one admits nobody. */
const noCredential: ResolveRpcPermit = () => Result.ok(null);

type BunWebSocketConstructor = new (
  url: string,
  options: Bun.WebSocketOptions
) => WebSocket;

/** Bun's client constructor accepts headers; the DOM lib signature does not. */
const isBunWebSocketConstructor = (
  value: unknown
): value is BunWebSocketConstructor => typeof value === 'function';

const bunWebSocket = (): BunWebSocketConstructor => {
  if (!isBunWebSocketConstructor(WebSocket)) {
    throw new Error('Bun WebSocket constructor unavailable');
  }
  return WebSocket;
};

interface Session {
  readonly socket: WebSocket;
  readonly messages: unknown[];
  readonly closed: Promise<{ code: number; reason: string }>;
  next(): Promise<unknown>;
}

const connect = async (
  url: string,
  init?: {
    readonly protocols?: string[];
    readonly headers?: Record<string, string>;
  }
): Promise<Session> => {
  const opened = Promise.withResolvers<Session>();
  const messages: unknown[] = [];
  const waiters: ((value: unknown) => void)[] = [];
  const closed = Promise.withResolvers<{ code: number; reason: string }>();
  const clientOptions: Bun.WebSocketOptions = {
    headers: init?.headers ?? {},
    protocols: init?.protocols ?? ['trails.v1'],
  };
  const socket = new (bunWebSocket())(url, clientOptions);
  socket.addEventListener('message', (event) => {
    const value: unknown = JSON.parse(String(event.data));
    const waiter = waiters.shift();
    if (waiter === undefined) {
      messages.push(value);
    } else {
      waiter(value);
    }
  });
  socket.addEventListener('close', (event) => {
    closed.resolve({ code: event.code, reason: event.reason });
  });
  socket.addEventListener('error', () => {
    opened.reject(new Error('socket error'));
  });
  const session: Session = {
    closed: closed.promise,
    messages,
    next: () => {
      const queued = messages.shift();
      if (queued !== undefined) {
        return Promise.resolve(queued);
      }
      const pending = Promise.withResolvers<unknown>();
      waiters.push(pending.resolve);
      return pending.promise;
    },
    socket,
  };
  socket.addEventListener('open', () => opened.resolve(session));
  void closed.promise.then(() => opened.resolve(session));
  return await opened.promise;
};

const closeCode = async (session: Session): Promise<number> => {
  const closed = await session.closed;
  return closed.code;
};

const call = async (session: Session, request: unknown): Promise<unknown> => {
  session.socket.send(JSON.stringify(request));
  return await session.next();
};

describe('RPC over Bun WebSocket', () => {
  let running: SurfaceRpcWebSocketResult | undefined;
  afterEach(async () => {
    await running?.close();
    running = undefined;
  });

  test('negotiates trails.v1 and runs trails with HTTP-identical error facts', async () => {
    running = await surface(graph, { port: 0, resolvePermit: noCredential });
    const session = await connect(running.url);
    expect(session.socket.protocol).toBe('trails.v1');

    expect(
      await call(session, {
        id: 1,
        jsonrpc: '2.0',
        method: 'greet',
        params: { name: 'Ada' },
      })
    ).toEqual({ id: 1, jsonrpc: '2.0', result: { greeting: 'Hello, Ada!' } });

    expect(
      await call(session, {
        id: 2,
        jsonrpc: '2.0',
        method: 'record.get',
        params: { id: 'x' },
      })
    ).toMatchObject({
      error: {
        code: -32_001,
        data: {
          category: 'not_found',
          name: 'NotFoundError',
          retryable: false,
        },
      },
      id: 2,
    });

    expect(
      await call(session, {
        id: 3,
        jsonrpc: '2.0',
        method: 'record.update',
        params: {},
      })
    ).toMatchObject({ error: { data: { category: 'permission' } }, id: 3 });
    session.socket.close(RPC_CLOSE_CODES.normal, 'done');
    expect(await closeCode(session)).toBe(RPC_CLOSE_CODES.normal);
  });

  test('resolves identity before upgrade from the Authorization header', async () => {
    running = await surface(graph, {
      port: 0,
      resolvePermit: ({ bearerToken }) =>
        bearerToken === 'good'
          ? Result.ok({ actors: [], id: 'u1', scopes: ['record:write'] })
          : Result.err(new AuthError('bad token')),
    });
    const session = await connect(running.url, {
      headers: { authorization: 'Bearer good' },
    });
    expect(
      await call(session, {
        id: 1,
        jsonrpc: '2.0',
        method: 'record.update',
        params: {},
      })
    ).toEqual({ id: 1, jsonrpc: '2.0', result: { ok: true } });

    const refused = await connect(running.url, {
      headers: { authorization: 'Bearer nope' },
    });
    expect(await closeCode(refused)).toBe(RPC_CLOSE_CODES.policy);
  });

  test('a verified permit reaches the trail with verified admission', async () => {
    const whoami = trail('whoami', {
      implementation: (_input, ctx) =>
        Result.ok({
          admission: ctx.permit?.admission?.kind ?? null,
          by: ctx.permit?.admission?.by ?? null,
          id: ctx.permit?.id ?? null,
        }),
      input: z.object({}),
      intent: 'read',
      output: z.object({
        admission: z.string().nullable(),
        by: z.string().nullable(),
        id: z.string().nullable(),
      }),
      permit: { scopes: ['record:write'] },
    });
    running = await surface(topo('ws-who', { whoami }), {
      port: 0,
      resolvePermit: ({ bearerToken }) =>
        bearerToken === undefined
          ? Result.ok(null)
          : Result.ok({ actors: [], id: 'u1', scopes: ['record:write'] }),
    });
    const session = await connect(running.url, {
      headers: { authorization: 'Bearer good' },
    });
    expect(
      await call(session, { id: 1, jsonrpc: '2.0', method: 'whoami' })
    ).toEqual({
      id: 1,
      jsonrpc: '2.0',
      result: { admission: 'verified', by: 'resolvePermit', id: 'u1' },
    });
  });

  test('a request after the permit expires answers an AuthError and closes 1008', async () => {
    const expiresAt = Date.now() + 60_000;
    running = await surface(graph, {
      port: 0,
      resolvePermit: () =>
        Result.ok({
          actors: [],
          expiresAt,
          id: 'writer',
          scopes: ['record:write'],
        }),
    });
    const session = await connect(running.url);
    const update = {
      id: 1,
      jsonrpc: '2.0',
      method: 'record.update',
      params: {},
    };
    expect(await call(session, update)).toMatchObject({ result: { ok: true } });
    setSystemTime(new Date(expiresAt));
    try {
      expect(await call(session, { ...update, id: 2 })).toMatchObject({
        error: { data: { category: 'auth', name: 'AuthError' } },
        id: 2,
      });
      expect(await closeCode(session)).toBe(RPC_CLOSE_CODES.policy);
    } finally {
      setSystemTime();
    }
  });

  test('a createContext permit is not an identity source', async () => {
    const warnings: string[] = [];
    const logger = {
      child: () => logger,
      debug: () => {},
      error: () => {},
      fatal: () => {},
      info: () => {},
      trace: () => {},
      warn: (message: string) => {
        warnings.push(message);
      },
    };
    running = await surface(graph, {
      createContext: () =>
        createTrailContext({
          logger,
          permit: { actors: [], id: 'host', scopes: ['record:write'] },
        }),
      port: 0,
      resolvePermit: () => Result.ok(null),
    });
    const session = await connect(running.url);
    for (const id of [1, 2]) {
      expect(
        await call(session, {
          id,
          jsonrpc: '2.0',
          method: 'record.update',
          params: {},
        })
      ).toMatchObject({ error: { data: { category: 'permission' } }, id });
    }
    expect(warnings).toHaveLength(1);
  });

  test('a credential nobody can verify closes 1008 instead of connecting anonymous', async () => {
    running = await surface(topo('ws-public', { greet }), { port: 0 });
    for (const headers of [
      { authorization: 'Bearer anything' },
      { 'x-api-key': 'anything' },
    ]) {
      const refused = await connect(running.url, { headers });
      expect(await closeCode(refused)).toBe(RPC_CLOSE_CODES.policy);
    }
    const anonymous = await connect(running.url);
    expect(
      await call(anonymous, {
        id: 1,
        jsonrpc: '2.0',
        method: 'greet',
        params: { name: 'Ada' },
      })
    ).toMatchObject({ result: { greeting: 'Hello, Ada!' } });
  });

  test('protected trails without a permit resolver fail the build', async () => {
    const built = createRpcWebSocketHost(graph);
    expect(built.isErr()).toBe(true);
    if (built.isErr()) {
      expect(built.error).toBeInstanceOf(ValidationError);
      expect(built.error.message).toContain('record.update');
    }
    expect(
      createRpcWebSocketHost(graph, { exclude: ['record.update'] }).isOk()
    ).toBe(true);
    await expect(surface(graph, { port: 0 })).rejects.toThrow(/record\.update/);
  });

  test('wrong subprotocol closes 1002 and binary frames close 1002', async () => {
    running = await surface(graph, { port: 0, resolvePermit: noCredential });
    const wrong = await connect(running.url, { protocols: ['other.v9'] });
    expect(await closeCode(wrong)).toBe(RPC_CLOSE_CODES.protocol);

    const binary = await connect(running.url);
    binary.socket.send(new Uint8Array([1, 2, 3]));
    expect(await closeCode(binary)).toBe(RPC_CLOSE_CODES.protocol);
  });

  test('oversize frames close 1009', async () => {
    running = await surface(graph, {
      maxFrameBytes: 256,
      port: 0,
      resolvePermit: noCredential,
    });
    const session = await connect(running.url);
    session.socket.send(
      JSON.stringify({
        id: 1,
        jsonrpc: '2.0',
        method: 'greet',
        params: { name: 'x'.repeat(1024) },
      })
    );
    expect(await closeCode(session)).toBe(RPC_CLOSE_CODES.tooLarge);
  });

  test('buffered output past the hard limit closes 1013', async () => {
    // Drive the handler with a socket whose buffered amount never drains, so
    // the check is deterministic instead of depending on OS socket buffers.
    const host = createRpcWebSocketHost(graph, {
      backpressureHardLimitBytes: 16,
      resolvePermit: noCredential,
    }).unwrap();
    const closed: { code: number; reason: string }[] = [];
    const sent: string[] = [];
    const socket = {
      close: (code: number, reason: string) => {
        closed.push({ code, reason });
      },
      data: { state: host.handler.createState({ connectionId: 'c1' }) },
      getBufferedAmount: () => sent.reduce((total, s) => total + s.length, 0),
      readyState: WebSocket.OPEN,
      send: (payload: string) => {
        sent.push(payload);
      },
    };
    await host.websocket.message?.(
      // The handler only touches these members; the full Bun socket surface is irrelevant here.
      socket as unknown as Bun.ServerWebSocket<RpcSocketData>,
      JSON.stringify({
        id: 1,
        jsonrpc: '2.0',
        method: 'greet',
        params: { name: 'Ada' },
      })
    );
    expect(sent).toHaveLength(1);
    expect(closed).toEqual([
      { code: RPC_CLOSE_CODES.overload, reason: 'backpressure limit exceeded' },
    ]);
  });

  test('progress notifications are pushed before the response', async () => {
    running = await surface(graph, { port: 0, resolvePermit: noCredential });
    const session = await connect(running.url);
    session.socket.send(
      JSON.stringify({ id: 'p', jsonrpc: '2.0', method: 'report', params: {} })
    );
    expect(await session.next()).toEqual({
      jsonrpc: '2.0',
      method: 'trails.progress',
      params: {
        event: { current: 1, total: 1, ts: 't', type: 'progress' },
        id: 'p',
      },
    });
    expect(await session.next()).toEqual({
      id: 'p',
      jsonrpc: '2.0',
      result: { ok: true },
    });
  });

  test('a client hangup aborts the trails still running for that socket', async () => {
    const started = Promise.withResolvers<undefined>();
    const aborted = Promise.withResolvers<boolean>();
    const waiting = trail('wait', {
      implementation: (_input, ctx) => {
        const settled = Promise.withResolvers<Result<{ ok: boolean }, Error>>();
        ctx.abortSignal.addEventListener('abort', () => {
          aborted.resolve(true);
          settled.resolve(Result.ok({ ok: false }));
        });
        started.resolve();
        return settled.promise;
      },
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
    });
    running = await surface(topo('ws-wait', { waiting }), { port: 0 });
    const session = await connect(running.url);
    session.socket.send(
      JSON.stringify({ jsonrpc: '2.0', method: 'wait', params: {} })
    );
    await started.promise;
    session.socket.close();
    expect(
      await Promise.race([aborted.promise, Bun.sleep(2000).then(() => false)])
    ).toBe(true);
  });

  test('frames sent back to back stay within the running call limit', async () => {
    let started = 0;
    const waiting = trail('wait', {
      implementation: (_input, ctx) => {
        started += 1;
        const settled = Promise.withResolvers<Result<{ ok: boolean }, Error>>();
        ctx.abortSignal.addEventListener('abort', () => {
          settled.resolve(Result.ok({ ok: false }));
        });
        return settled.promise;
      },
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
    });
    running = await surface(topo('ws-limit', { waiting }), { port: 0 });
    const session = await connect(running.url);
    const notifications = JSON.stringify(
      Array.from({ length: 100 }, () => ({
        jsonrpc: '2.0',
        method: 'wait',
        params: {},
      }))
    );
    for (let sent = 0; sent < 5; sent += 1) {
      session.socket.send(notifications);
    }
    expect(
      await call(session, { id: 1, jsonrpc: '2.0', method: 'wait', params: {} })
    ).toEqual({
      error: expect.objectContaining({
        data: expect.objectContaining({ name: 'RateLimitError' }),
      }),
      id: 1,
      jsonrpc: '2.0',
    });
    expect(started).toBe(100);
    session.socket.close();
  });

  test('closing the surface announces trails.draining and closes 1001', async () => {
    running = await surface(graph, { port: 0, resolvePermit: noCredential });
    const session = await connect(running.url);
    const closing = running.close();
    running = undefined;
    expect(await session.next()).toEqual({
      jsonrpc: '2.0',
      method: 'trails.draining',
    });
    expect(await closeCode(session)).toBe(RPC_CLOSE_CODES.draining);
    await closing;
  });

  test('non-upgrade requests on the path answer 426 and other paths 404', async () => {
    running = await surface(graph, { port: 0, resolvePermit: noCredential });
    const http = running.url.replace(/^ws/, 'http');
    const onPath = await fetch(http);
    expect(onPath.status).toBe(426);
    const elsewhere = await fetch(new URL('/other', http));
    expect(elsewhere.status).toBe(404);
  });

  test('an upgrade without an Origin header connects', async () => {
    running = await surface(graph, { port: 0, resolvePermit: noCredential });
    const session = await connect(running.url);
    expect(
      await call(session, {
        id: 1,
        jsonrpc: '2.0',
        method: 'greet',
        params: { name: 'Ada' },
      })
    ).toEqual({ id: 1, jsonrpc: '2.0', result: { greeting: 'Hello, Ada!' } });
    session.socket.close();
  });

  test('an Origin outside allowedOrigins answers 403 before the permit resolver runs', async () => {
    let resolutions = 0;
    running = await surface(graph, {
      port: 0,
      resolvePermit: () => {
        resolutions += 1;
        return Result.ok(null);
      },
    });
    const http = running.url.replace(/^ws/, 'http');
    const response = await fetch(http, {
      headers: {
        connection: 'Upgrade',
        origin: 'https://other.example',
        'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        'sec-websocket-protocol': 'trails.v1',
        'sec-websocket-version': '13',
        upgrade: 'websocket',
      },
    });
    expect(response.status).toBe(403);
    expect(resolutions).toBe(0);
    const session = await connect(running.url, {
      headers: { origin: 'https://other.example' },
    }).catch(() => 'refused' as const);
    expect(
      session === 'refused' || session.socket.readyState !== WebSocket.OPEN
    ).toBe(true);
    expect(resolutions).toBe(0);
  });

  test('an Origin listed in allowedOrigins connects', async () => {
    running = await surface(graph, {
      allowedOrigins: ['https://app.example'],
      port: 0,
      resolvePermit: noCredential,
    });
    const session = await connect(running.url, {
      headers: { origin: 'https://app.example' },
    });
    expect(
      await call(session, {
        id: 1,
        jsonrpc: '2.0',
        method: 'greet',
        params: { name: 'Ada' },
      })
    ).toEqual({ id: 1, jsonrpc: '2.0', result: { greeting: 'Hello, Ada!' } });
    session.socket.close();
  });

  test('an origin with another scheme connects when it is listed exactly', async () => {
    const listed = [
      'tauri://localhost',
      'capacitor://localhost',
      'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
      'app://-',
      'file://',
    ];
    running = await surface(graph, {
      allowedOrigins: listed,
      port: 0,
      resolvePermit: noCredential,
    });
    for (const origin of listed) {
      const session = await connect(running.url, { headers: { origin } });
      expect(
        await call(session, {
          id: 1,
          jsonrpc: '2.0',
          method: 'greet',
          params: { name: 'Ada' },
        })
      ).toEqual({ id: 1, jsonrpc: '2.0', result: { greeting: 'Hello, Ada!' } });
      session.socket.close();
    }

    const http = running.url.replace(/^ws/, 'http');
    for (const origin of [
      'tauri://other',
      'TAURI://localhost',
      'tauri://localhost:1',
      'tauri://localhost/',
      'chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba',
      'capacitor://localhost.other.example',
      'app://',
      'null',
    ]) {
      const response = await fetch(http, {
        headers: {
          connection: 'Upgrade',
          origin,
          'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
          'sec-websocket-protocol': 'trails.v1',
          'sec-websocket-version': '13',
          upgrade: 'websocket',
        },
      });
      expect(response.status).toBe(403);
    }
  });

  test('allowedHosts limits the hostnames that accept upgrades', async () => {
    running = await surface(graph, {
      allowedHosts: ['localhost'],
      hostname: '127.0.0.1',
      port: 0,
      resolvePermit: noCredential,
    });
    const { port } = new URL(running.url);
    const byAddress = await fetch(`http://127.0.0.1:${port}/rpc`);
    expect(byAddress.status).toBe(403);
    const byName = await fetch(`http://127.0.0.1:${port}/rpc`, {
      headers: { host: `localhost:${port}` },
    });
    expect(byName.status).toBe(426);
    const elsewhere = await fetch(`http://127.0.0.1:${port}/other`);
    expect(elsewhere.status).toBe(404);
  });

  test('the returned url uses a hostname allowedHosts accepts', async () => {
    for (const hostname of [undefined, '127.0.0.1']) {
      const server = await surface(graph, {
        allowedHosts: ['LOCALHOST', 'app.example'],
        hostname,
        port: 0,
        resolvePermit: noCredential,
      });
      try {
        expect(new URL(server.url).hostname).toBe('localhost');
        const session = await connect(server.url);
        expect(session.socket.readyState).toBe(WebSocket.OPEN);
        session.socket.close();
      } finally {
        await server.close();
      }
    }
  });

  test('the returned url keeps a listener hostname that is allowed', async () => {
    running = await surface(graph, {
      allowedHosts: ['app.example', '127.0.0.1'],
      hostname: '127.0.0.1',
      port: 0,
      resolvePermit: noCredential,
    });
    expect(new URL(running.url).hostname).toBe('127.0.0.1');
  });

  test('a Host header that differs from the request authority answers 403', async () => {
    const host = createRpcWebSocketHost(graph, {
      resolvePermit: noCredential,
    }).unwrap();
    const upgrades: unknown[] = [];
    const server = {
      upgrade: (...args: unknown[]) => {
        upgrades.push(args);
        return true;
      },
    };
    const response = await host.upgrade(
      new Request('http://localhost/rpc', {
        headers: { host: 'other.example', upgrade: 'websocket' },
      }),
      // The host only calls `upgrade`; the rest of the Bun server is irrelevant here.
      server as unknown as Bun.Server<RpcSocketData>
    );
    expect(response?.status).toBe(403);
    expect(upgrades).toHaveLength(0);
  });

  test('invalid allowedOrigins or allowedHosts refuse construction', () => {
    for (const options of [
      { allowedOrigins: ['app.example'] },
      { allowedOrigins: ['https://app.example/path'] },
      { allowedOrigins: ['*'] },
      { allowedOrigins: ['null'] },
      { allowedOrigins: ['tauri:localhost'] },
      { allowedOrigins: ['tauri://localhost/path'] },
      { allowedOrigins: ['tauri://local host'] },
      { allowedOrigins: ['tauri://*'] },
      { allowedOrigins: ['1app://localhost'] },
      { allowedHosts: ['localhost:3000'] },
      { allowedHosts: ['*'] },
      { allowedHosts: ['0.0.0.0'] },
    ]) {
      const result = createRpcWebSocketHost(graph, {
        ...options,
        resolvePermit: noCredential,
      });
      expect(result.isErr()).toBe(true);
      expect(result.isErr() && result.error).toBeInstanceOf(ValidationError);
    }
  });
});
