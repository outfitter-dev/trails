import { describe, expect, test } from 'bun:test';

import {
  AuthError,
  CancelledError,
  createTrailContext,
  NotFoundError,
  Result,
  topo,
  trail,
} from '@ontrails/core';
import type { BasePermit, Topo, TrailContextInit } from '@ontrails/core';
import type { SurfacePosture } from '@ontrails/permits';
import { z } from 'zod';

import type { ResolveRpcPermit } from './connection.js';
import { createRpcHandler } from './kernel.js';
import { deriveRpcMethods } from './methods.js';
import { RPC_SUBPROTOCOL } from './protocol.js';

/**
 * Shared conformance cases every RPC host runs.
 *
 * Mirrors `createHttpAdapterConformanceCases`: one case set, one topo, run
 * by the Bun WebSocket and stdio hosts today and by later hosts (Durable
 * Object) without Bun-specific assumptions. The host supplies how to start
 * a server and open a connection; the cases supply the protocol facts.
 */

/** Options a conformance case passes when it starts the host's server. */
export interface RpcConformanceHostOptions {
  /** Seeds execution context; a network host discards any permit it returns. */
  readonly createContext?: (() => TrailContextInit) | undefined;
  readonly resolvePermit?: ResolveRpcPermit | undefined;
  /** Largest accepted text frame in bytes. */
  readonly maxFrameBytes?: number | undefined;
}

/**
 * Subprotocols and headers a conformance case uses to open a connection.
 *
 * An in-process host has no request headers: it reads the bearer token out of
 * `authorization` and presents it the way its launcher would.
 */
export interface RpcConformanceConnectInit {
  /** Subprotocols the client offers; defaults to `['trails.v1']`. */
  readonly protocols?: readonly string[] | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
}

/** Client connection that conformance cases use to exchange frames. */
export interface RpcConformanceConnection {
  /** The subprotocol the server selected, or an empty string when the transport negotiates none. */
  readonly protocol: string;
  /** Resolves when the server closes the connection. */
  readonly closed: Promise<{ readonly code: number; readonly reason: string }>;
  send(frame: string | Uint8Array<ArrayBuffer>): void;
  /** The next inbound message, parsed as JSON. */
  next(): Promise<unknown>;
  close(code?: number, reason?: string): void;
}

/** Running RPC server that conformance cases connect to, drain and close. */
export interface RpcConformanceServer {
  connect(init?: RpcConformanceConnectInit): Promise<RpcConformanceConnection>;
  /** Announce draining to every connection and close them. */
  drain(): void;
  close(): Promise<void>;
}

/** Adapter that lets the conformance cases start and test an RPC host. */
export interface RpcConformanceHost {
  readonly name: string;
  /**
   * Whether the host can push server-to-client notifications. Defaults to
   * true. A host that cannot push still runs the suite: the progress case
   * then asserts that no `trails.progress` notification arrives.
   */
  readonly pushes?: boolean | undefined;
  /**
   * Where callers sit. `network` (the default) refuses to serve protected
   * trails without a verifier. An `in-process` host starts, because its
   * launcher can still state a permit, and answers a protected call that has
   * none with a permission error.
   */
  readonly posture?: SurfacePosture | undefined;
  /**
   * How frames travel. `websocket` (the default) negotiates `trails.v1` and
   * tells text frames from binary ones. A `lines` host carries one message per
   * line of UTF-8 text, so it negotiates nothing and answers bytes that are
   * not JSON with a parse error. For a `lines` host, `send` writes one line.
   */
  readonly framing?: 'lines' | 'websocket' | undefined;
  start(
    graph: Topo,
    options?: RpcConformanceHostOptions
  ): Promise<RpcConformanceServer>;
}

/** One named protocol check that every RPC host should pass. */
export interface RpcConformanceCase {
  readonly name: string;
  readonly check: (host: RpcConformanceHost) => Promise<void>;
}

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

const waiting = trail('wait', {
  implementation: async (_input, ctx) => {
    if (!ctx.abortSignal.aborted) {
      const aborted = Promise.withResolvers<undefined>();
      ctx.abortSignal.addEventListener('abort', () => aborted.resolve(), {
        once: true,
      });
      await aborted.promise;
    }
    return Result.err(new CancelledError('cancelled by client'));
  },
  input: z.object({}),
  intent: 'read',
  output: z.object({ ok: z.boolean() }),
});

/** The topo every conformance case runs against. */
export const createRpcConformanceTopo = (): Topo =>
  topo('rpc-conformance', { greet, guarded, missing, reporting, waiting });

const writer: BasePermit = {
  actors: [],
  id: 'writer',
  scopes: ['record:write'],
};

/** Resolver contract: absence answers null; a presented credential verifies or errors. */
const resolveBearer: ResolveRpcPermit = ({ bearerToken }) => {
  if (bearerToken === undefined) {
    return Result.ok(null);
  }
  return bearerToken === 'writer'
    ? Result.ok(writer)
    : Result.err(new AuthError('unknown token'));
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Read the trail ids a discover response carries, or an empty list. */
const discoveredTrailIds = (response: unknown): readonly string[] => {
  if (!isObject(response) || !isObject(response['result'])) {
    return [];
  }
  const { trails } = response['result'];
  if (!Array.isArray(trails)) {
    return [];
  }
  return trails.flatMap((entry: unknown) =>
    isObject(entry) && typeof entry['id'] === 'string' ? [entry['id']] : []
  );
};

const responseId = (entry: unknown): unknown =>
  isObject(entry) ? entry['id'] : undefined;

const call = async (
  connection: RpcConformanceConnection,
  request: unknown
): Promise<unknown> => {
  connection.send(JSON.stringify(request));
  return await connection.next();
};

/**
 * The conformance topo exposes a protected trail, and a network host refuses
 * to serve one without a verifier, so every server gets the bearer resolver
 * unless a case supplies its own.
 */
const withServer = async (
  host: RpcConformanceHost,
  options: RpcConformanceHostOptions,
  body: (server: RpcConformanceServer) => Promise<void>
): Promise<void> => {
  const server = await host.start(createRpcConformanceTopo(), {
    resolvePermit: resolveBearer,
    ...options,
  });
  try {
    await body(server);
  } finally {
    await server.close();
  }
};

const closeCode = async (
  connection: RpcConformanceConnection
): Promise<number> => {
  const closed = await connection.closed;
  return closed.code;
};

const invocationCase = (host: RpcConformanceHost): Promise<void> =>
  withServer(host, {}, async (server) => {
    const connection = await server.connect();
    expect(connection.protocol).toBe(
      host.framing === 'lines' ? '' : RPC_SUBPROTOCOL
    );
    expect(
      await call(connection, {
        id: 1,
        jsonrpc: '2.0',
        method: 'greet',
        params: { name: 'Ada' },
      })
    ).toEqual({ id: 1, jsonrpc: '2.0', result: { greeting: 'Hello, Ada!' } });
    expect(
      await call(connection, {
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
      await call(connection, {
        id: 3,
        jsonrpc: '2.0',
        method: 'greet',
        params: { name: 7 },
      })
    ).toMatchObject({
      error: { code: -32_602, data: { category: 'validation' } },
    });
    expect(
      await call(connection, {
        id: 4,
        jsonrpc: '2.0',
        method: 'record.update',
        params: {},
      })
    ).toMatchObject({ error: { data: { category: 'permission' } }, id: 4 });
    connection.close(1000, 'done');
    expect(await closeCode(connection)).toBe(1000);
  });

const batchCase = (host: RpcConformanceHost): Promise<void> =>
  withServer(host, {}, async (server) => {
    const connection = await server.connect();
    const responses = await call(connection, [
      { id: 1, jsonrpc: '2.0', method: 'greet', params: { name: 'Ada' } },
      { id: 2, jsonrpc: '2.0', method: 'rpc.ping' },
      { jsonrpc: '2.0', method: 'greet', params: { name: 'quiet' } },
      { id: 3, method: 'greet' },
    ]);
    expect(Array.isArray(responses)).toBe(true);
    if (!Array.isArray(responses)) {
      return;
    }
    expect(responses.map(responseId).toSorted()).toEqual([1, 2, 3]);
    expect(responses.find((entry) => responseId(entry) === 2)).toMatchObject({
      error: { code: -32_601 },
    });
    expect(responses.find((entry) => responseId(entry) === 3)).toMatchObject({
      error: { code: -32_600 },
    });
    connection.send('{');
    expect(await connection.next()).toMatchObject({
      error: { code: -32_700 },
      id: null,
    });
  });

const discoverCase = (host: RpcConformanceHost): Promise<void> =>
  withServer(host, { resolvePermit: resolveBearer }, async (server) => {
    const anonymous = await server.connect();
    const open = await call(anonymous, {
      id: 1,
      jsonrpc: '2.0',
      method: 'trails.discover',
    });
    expect(open).toMatchObject({
      result: {
        capabilities: { progress: host.pushes !== false },
        methods:
          host.pushes === false
            ? ['trails.discover', 'trails.cancel']
            : ['trails.discover', 'trails.cancel', 'trails.progress'],
        protocol: RPC_SUBPROTOCOL,
      },
    });
    expect(discoveredTrailIds(open)).not.toContain('record.update');

    const scoped = await server.connect({
      headers: { authorization: 'Bearer writer' },
    });
    const scopedDiscover = await call(scoped, {
      id: 1,
      jsonrpc: '2.0',
      method: 'trails.discover',
    });
    expect(discoveredTrailIds(scopedDiscover)).toContain('record.update');
  });

const identityCase = (host: RpcConformanceHost): Promise<void> =>
  withServer(host, { resolvePermit: resolveBearer }, async (server) => {
    const accepted = await server.connect({
      headers: { authorization: 'Bearer writer' },
    });
    expect(
      await call(accepted, {
        id: 1,
        jsonrpc: '2.0',
        method: 'record.update',
        params: {},
      })
    ).toEqual({ id: 1, jsonrpc: '2.0', result: { ok: true } });
    const refused = await server.connect({
      headers: { authorization: 'Bearer nope' },
    });
    expect(await closeCode(refused)).toBe(1008);
  });

/** A host never takes identity from `createContext`. */
const seededPermitCase = (host: RpcConformanceHost): Promise<void> =>
  withServer(
    host,
    { createContext: () => createTrailContext({ permit: writer }) },
    async (server) => {
      const anonymous = await server.connect();
      expect(
        await call(anonymous, {
          id: 1,
          jsonrpc: '2.0',
          method: 'record.update',
          params: {},
        })
      ).toMatchObject({ error: { data: { category: 'permission' } }, id: 1 });
      expect(
        discoveredTrailIds(
          await call(anonymous, {
            id: 2,
            jsonrpc: '2.0',
            method: 'trails.discover',
          })
        )
      ).not.toContain('record.update');
    }
  );

/**
 * Start a server the host must refuse; one that starts anyway is closed so
 * the failing assertion does not leak it.
 */
const startRefused = async (
  host: RpcConformanceHost,
  graph: Topo
): Promise<boolean> => {
  let server: RpcConformanceServer;
  try {
    server = await host.start(graph, {});
  } catch {
    return true;
  }
  await server.close();
  return false;
};

/** An in-process host with no verifier starts, and still guards its protected trails. */
const expectProtectedCallRefused = async (
  host: RpcConformanceHost
): Promise<void> => {
  const server = await host.start(createRpcConformanceTopo(), {});
  try {
    expect(
      await call(await server.connect(), {
        id: 1,
        jsonrpc: '2.0',
        method: 'record.update',
        params: {},
      })
    ).toMatchObject({ error: { data: { category: 'permission' } }, id: 1 });
  } finally {
    await server.close();
  }
};

/** Without a verifier: protected trails stay refused, and a presented credential is never anonymous. */
const missingVerifierCase = async (host: RpcConformanceHost): Promise<void> => {
  if (host.posture === 'in-process') {
    await expectProtectedCallRefused(host);
  } else {
    expect(await startRefused(host, createRpcConformanceTopo())).toBe(true);
  }
  const server = await host.start(
    topo('rpc-conformance-public', { greet }),
    {}
  );
  try {
    const presented = await server.connect({
      headers: { authorization: 'Bearer writer' },
    });
    expect(await closeCode(presented)).toBe(1008);
    const anonymous = await server.connect();
    expect(
      await call(anonymous, {
        id: 1,
        jsonrpc: '2.0',
        method: 'greet',
        params: { name: 'Ada' },
      })
    ).toMatchObject({ id: 1, result: { greeting: 'Hello, Ada!' } });
  } finally {
    await server.close();
  }
};

const cancelCase = (host: RpcConformanceHost): Promise<void> =>
  withServer(host, {}, async (server) => {
    const connection = await server.connect();
    connection.send(
      JSON.stringify({ id: 'w', jsonrpc: '2.0', method: 'wait', params: {} })
    );
    connection.send(
      JSON.stringify({
        jsonrpc: '2.0',
        method: 'trails.cancel',
        params: { id: 'w' },
      })
    );
    expect(await connection.next()).toMatchObject({
      error: { data: { name: 'CancelledError' } },
      id: 'w',
    });
  });

const progressCase = (host: RpcConformanceHost): Promise<void> =>
  withServer(host, {}, async (server) => {
    const connection = await server.connect();
    connection.send(
      JSON.stringify({ id: 'p', jsonrpc: '2.0', method: 'report', params: {} })
    );
    if (host.pushes === false) {
      // A host without push support answers directly and never advertises
      // or emits progress.
      expect(await connection.next()).toMatchObject({
        id: 'p',
        result: { ok: true },
      });
      return;
    }
    expect(await connection.next()).toEqual({
      jsonrpc: '2.0',
      method: 'trails.progress',
      params: {
        event: { current: 1, total: 1, ts: 't', type: 'progress' },
        id: 'p',
      },
    });
    expect(await connection.next()).toMatchObject({
      id: 'p',
      result: { ok: true },
    });
  });

/** What the transport rejects before the kernel sees a message. */
const expectFramingEnforced = async (
  host: RpcConformanceHost,
  server: RpcConformanceServer
): Promise<void> => {
  // 0xff never appears in UTF-8, so no transport can read this as text.
  const notText = new Uint8Array([1, 2, 255]);
  if (host.framing === 'lines') {
    const garbled = await server.connect();
    garbled.send(notText);
    expect(await garbled.next()).toMatchObject({
      error: { code: -32_700 },
      id: null,
    });
    return;
  }
  const wrong = await server.connect({ protocols: ['other.v1'] });
  expect(await closeCode(wrong)).toBe(1002);

  const binary = await server.connect();
  binary.send(notText);
  expect(await closeCode(binary)).toBe(1002);
};

const closeCodesCase = (host: RpcConformanceHost): Promise<void> =>
  withServer(host, { maxFrameBytes: 256 }, async (server) => {
    await expectFramingEnforced(host, server);

    const oversize = await server.connect();
    oversize.send(
      JSON.stringify({
        id: 1,
        jsonrpc: '2.0',
        method: 'greet',
        params: { name: 'x'.repeat(1024) },
      })
    );
    expect(await closeCode(oversize)).toBe(1009);

    const draining = await server.connect();
    server.drain();
    expect(await draining.next()).toEqual({
      jsonrpc: '2.0',
      method: 'trails.draining',
    });
    expect(await closeCode(draining)).toBe(1001);
  });

/**
 * Kernel-level case: a host's wake path is host-specific (Durable Object
 * alarms, process restarts), so the suite proves the kernel contract every
 * host must call into (`admit` records ids, `recover` answers them with
 * `data.outcome: 'unknown'` and never re-runs). A host adds its own wake test
 * on top; the Bun host keeps state in memory and has no wake.
 */
const recoveryCase = async (): Promise<void> => {
  const handler = createRpcHandler(createRpcConformanceTopo()).unwrap();
  let runs = 0;
  const counted = trail('count', {
    implementation: () => {
      runs += 1;
      return Result.ok({ runs });
    },
    input: z.object({}),
    output: z.object({ runs: z.number() }),
  });
  const counting = createRpcHandler(topo('recovery', { counted })).unwrap();
  const admitted = counting.admit(
    counting.createState(),
    JSON.stringify({ id: 'r1', jsonrpc: '2.0', method: 'count', params: {} })
  );
  expect(admitted.state.inFlight).toEqual(['r1']);
  const recovered = counting.recover(structuredClone(admitted.state));
  expect(recovered.state.inFlight).toEqual([]);
  expect(recovered.frames).toEqual([
    {
      error: {
        code: -32_603,
        data: { outcome: 'unknown' },
        message:
          'Request outcome unknown: the connection was interrupted before this request settled',
      },
      id: 'r1',
      jsonrpc: '2.0',
    },
  ]);
  expect(runs).toBe(0);
  expect(handler.methods.subprotocol).toBe(RPC_SUBPROTOCOL);
  await Promise.resolve();
};

const reservedPrefixCase = (): Promise<void> => {
  const reserved = trail('trails.ping', {
    implementation: () => Result.ok({ ok: true }),
    input: z.object({}),
    output: z.object({ ok: z.boolean() }),
  });
  const result = deriveRpcMethods(topo('reserved', { greet, reserved }));
  expect(result.isErr()).toBe(true);
  return Promise.resolve();
};

/**
 * The shared RPC conformance cases.
 *
 * @example
 * ```ts
 * import { createRpcConformanceCases, runRpcConformance } from '@ontrails/rpc/testing';
 *
 * runRpcConformance(myHost, createRpcConformanceCases());
 * ```
 */
export const createRpcConformanceCases = (): readonly RpcConformanceCase[] => [
  {
    check: invocationCase,
    name: 'runs trails as methods with HTTP-identical error facts',
  },
  {
    check: batchCase,
    name: 'answers batches, reserved rpc.* methods and parse failures per JSON-RPC 2.0',
  },
  {
    check: discoverCase,
    name: 'scopes trails.discover to the permit and the host capabilities',
  },
  {
    check: identityCase,
    name: 'resolves identity before the first call and closes 1008 on failure',
  },
  {
    check: seededPermitCase,
    name: 'discards a createContext permit instead of lending it to callers',
  },
  {
    check: missingVerifierCase,
    name: 'without a verifier, refuses protected trails and closes 1008 on a presented credential',
  },
  { check: cancelCase, name: 'trails.cancel aborts an in-flight request' },
  {
    check: progressCase,
    name: 'pushes trails.progress before the response',
  },
  {
    check: closeCodesCase,
    name: 'refuses frames that are not text, closes 1009 on oversize frames and 1001 after draining',
  },
  {
    check: reservedPrefixCase,
    name: 'rejects trail ids under the reserved trails. prefix',
  },
  {
    check: recoveryCase,
    name: 'kernel: answers in-flight ids after a wake with outcome unknown and never re-runs',
  },
];

/**
 * Register the conformance cases as a `bun:test` suite for one host.
 *
 * @example
 * ```ts
 * import { runRpcConformance } from '@ontrails/rpc/testing';
 *
 * runRpcConformance(myHost);
 * ```
 */
export const runRpcConformance = (
  host: RpcConformanceHost,
  cases: readonly RpcConformanceCase[] = createRpcConformanceCases()
): void => {
  describe(`${host.name} RPC host conformance`, () => {
    for (const conformanceCase of cases) {
      test(conformanceCase.name, async () => {
        await conformanceCase.check(host);
      });
    }
  });
};
