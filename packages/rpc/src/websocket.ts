import { AuthError, Result, ValidationError } from '@ontrails/core';
import type { BasePermit, Topo } from '@ontrails/core';
import { reconcilePermit, withoutSeededPermit } from '@ontrails/permits';

import { createRpcHandler } from './kernel.js';
import type {
  CreateRpcHandlerOptions,
  RpcConnectionState,
  RpcHandler,
} from './kernel.js';
import { RPC_SUBPROTOCOL } from './protocol.js';
import type { JsonRpcFrame } from './protocol.js';
import {
  createRpcUpgradeBoundary,
  publishedHostname,
} from './upgrade-boundary.js';
import type { RpcUpgradeBoundaryOptions } from './upgrade-boundary.js';

/**
 * WebSocket close codes for connection-level failures.
 *
 * Trail failures never close the socket; they answer as JSON-RPC errors.
 * These codes settle the connection mapping that ADR-0026 deferred.
 */
export const RPC_CLOSE_CODES = {
  /** Server draining, sent after `trails.draining`. */
  draining: 1001,
  /** Internal failure in the connection kernel. */
  internal: 1011,
  /** Normal close, including client hangup. */
  normal: 1000,
  /** Backpressure or overload; resume from the cursor. */
  overload: 1013,
  /** Authentication or policy failure. */
  policy: 1008,
  /** Unparseable frame (binary, wrong subprotocol). */
  protocol: 1002,
  /** Frame over the configured size limit. */
  tooLarge: 1009,
} as const;

/** WebSocket close codes the RPC host can use. */
export type RpcCloseCode =
  (typeof RPC_CLOSE_CODES)[keyof typeof RPC_CLOSE_CODES];

/** Credentials the host read before upgrade; verification belongs to the resolver. */
export interface ResolveRpcPermitInput {
  readonly authorization?: string | undefined;
  readonly bearerToken?: string | undefined;
  readonly headers: Headers;
  readonly requestId?: string | undefined;
}

/** Function that turns upgrade-request credentials into a connection permit. */
export type ResolveRpcPermit = (
  input: ResolveRpcPermitInput
) =>
  | Promise<Result<BasePermit | null | undefined, Error>>
  | Result<BasePermit | null | undefined, Error>;

/**
 * Options for `createRpcWebSocketHost`: path, permit resolution, size and call
 * limits, and the Host and Origin checks on an upgrade.
 */
export interface RpcWebSocketOptions
  extends CreateRpcHandlerOptions, RpcUpgradeBoundaryOptions {
  /** Request path that accepts upgrades. Defaults to `/rpc`. */
  readonly path?: string | undefined;
  /**
   * Resolve the connection permit from the upgrade request.
   *
   * This is the only way a connection gets a permit: the host is a network
   * surface, so a permit returned by `createContext` is discarded, and a
   * topo that exposes protected trails cannot be hosted without a resolver.
   *
   * Runs for every upgrade, with or without credentials, because the trail a
   * connection will call is unknown at upgrade time. Answer `null` for genuine
   * credential absence (the connection proceeds anonymous and public trails
   * stay reachable); return an error only for a presented credential that
   * fails verification, which closes the socket 1008. When no resolver is
   * configured, an upgrade that presents a credential also closes 1008.
   */
  readonly resolvePermit?: ResolveRpcPermit | undefined;
  /** Largest accepted text frame in bytes. Defaults to 1 MiB. */
  readonly maxFrameBytes?: number | undefined;
  /** Buffered outbound bytes past which the host closes 1013. Defaults to 16 MiB. */
  readonly backpressureHardLimitBytes?: number | undefined;
}

/** Per-socket data Bun carries on `ws.data`. */
export interface RpcSocketData {
  state: RpcConnectionState;
  /** Why the upgrade must close immediately in `open`, if at all. */
  readonly refusal?:
    | { readonly code: RpcCloseCode; readonly reason: string }
    | undefined;
}

/**
 * Bun WebSocket host that upgrades requests, handles frames and drains sockets.
 */
export interface RpcWebSocketHost {
  readonly handler: RpcHandler;
  /**
   * Attempt the upgrade for one request; returns `undefined` when the
   * request is not for this host's path so the caller can serve it.
   */
  upgrade(
    request: Request,
    server: Bun.Server<RpcSocketData>
  ): Promise<Response | undefined>;
  /** The Bun `websocket` handler to spread into `Bun.serve`. */
  readonly websocket: Bun.WebSocketHandler<RpcSocketData>;
  /**
   * Announce `trails.draining` to every open socket and close them 1001.
   * Resolves once every socket has closed or `timeoutMs` has elapsed, so a
   * host can stop its server without cutting the notices off.
   */
  drain(timeoutMs?: number): Promise<void>;
}

/**
 * Options for the WebSocket `surface` function, including where it listens.
 * Defaults to host `0.0.0.0` and port 3000.
 */
export interface SurfaceRpcWebSocketOptions extends RpcWebSocketOptions {
  readonly hostname?: string | undefined;
  readonly port?: number | undefined;
}

/** Running RPC server, with its WebSocket URL and a function to close it. */
export interface SurfaceRpcWebSocketResult {
  readonly close: () => Promise<void>;
  /**
   * The endpoint on the port this server listens on. The hostname is the
   * listener's, or the first entry of `allowedHosts` when that list does not
   * include the listener's.
   */
  readonly url: string;
}

const DEFAULT_PATH = '/rpc';
const DEFAULT_MAX_FRAME_BYTES = 1024 * 1024;
const DEFAULT_BACKPRESSURE_HARD_LIMIT = 16 * 1024 * 1024;

const parseBearerAuthorization = (
  authorization: string | undefined
): Result<string | undefined, Error> => {
  if (authorization === undefined || authorization.length === 0) {
    return Result.ok();
  }
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  if (token === undefined || token.length === 0) {
    return Result.err(
      new AuthError('Malformed Authorization header; expected Bearer token', {
        context: { code: 'invalid_authorization_header' },
      })
    );
  }
  return Result.ok(token);
};

const offersSubprotocol = (request: Request): boolean =>
  (request.headers.get('sec-websocket-protocol') ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .includes(RPC_SUBPROTOCOL);

const SEEDED_PERMIT_DIAGNOSTIC =
  '[ontrails:rpc] A createContext permit was discarded on the WebSocket surface. Identity enters a network surface only through resolvePermit; move the credential into a verifier (see docs/migration/permit-identity.md).';

const MISSING_VERIFIER_MESSAGE =
  'A credential was presented but this WebSocket surface has no permit resolver; configure resolvePermit with a verifier.';

/** Correlation id for a resolver when the upgrade request carried none. */
const fallbackRequestId = (): string =>
  `rpc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;

/**
 * Admit the connection permit through the shared reconciliation on the
 * `network` posture, as the HTTP and MCP network surfaces do: only a
 * credential the resolver verified becomes a permit, and a credential that
 * nobody can verify is an error rather than absence.
 */
const resolveUpgradePermit = async (
  graph: Topo,
  options: RpcWebSocketOptions,
  request: Request
): Promise<Result<BasePermit | undefined, Error>> => {
  const { headers } = request;
  const authorization = headers.get('authorization') ?? undefined;
  const token = parseBearerAuthorization(authorization);
  if (token.isErr()) {
    return token;
  }
  const requestId = headers.get('x-request-id') ?? undefined;
  const resolve = options.resolvePermit;
  return await reconcilePermit({
    candidates: {
      credential: {
        apiKey: headers.get('x-api-key') ?? undefined,
        authToken: headers.get('x-auth-token') ?? undefined,
        authorization,
        bearerToken: token.value,
        headers,
        label: 'A credential',
      },
    },
    graph,
    missingVerifierMessage: MISSING_VERIFIER_MESSAGE,
    posture: 'network',
    requestId: requestId ?? fallbackRequestId(),
    // The credential arrives on the HTTP upgrade request.
    surface: 'http',
    verifierName: 'resolvePermit',
    verify:
      resolve === undefined
        ? undefined
        : async () => {
            const resolved = await resolve({
              authorization,
              bearerToken: token.value,
              headers,
              requestId,
            });
            return resolved.isErr()
              ? resolved
              : Result.ok(resolved.value ?? null);
          },
  });
};

/**
 * A network surface with protected trails and no verifier would refuse every
 * protected call at runtime; refuse at build time so the gap teaches.
 */
const validateNetworkVerifier = (
  handler: RpcHandler,
  options: RpcWebSocketOptions
): Result<void, Error> => {
  if (options.resolvePermit !== undefined) {
    return Result.ok();
  }
  const protectedIds = handler.methods.trails
    .filter((entry) => entry.permit !== undefined && entry.permit !== 'public')
    .map((entry) => entry.trailId);
  if (protectedIds.length === 0) {
    return Result.ok();
  }
  return Result.err(
    new ValidationError(
      `RPC WebSocket surface exposes protected trails without a permit resolver: ${protectedIds.join(', ')}. Configure resolvePermit with a verifier, or exclude those trails from this surface. A createContext permit is not an identity source on a network surface.`,
      {
        context: {
          code: 'network_surface_missing_verifier',
          trailIds: protectedIds,
        },
      }
    )
  );
};

const drainingNotification = (): JsonRpcFrame => ({
  jsonrpc: '2.0',
  method: 'trails.draining',
});

/**
 * Build the Bun WebSocket host for the RPC kernel without starting a server.
 *
 * Identity is resolved before upgrade from `Authorization`; the socket
 * negotiates exactly `trails.v1`; one JSON-RPC message or batch rides per
 * text frame. Connection failures use {@link RPC_CLOSE_CODES}; trail
 * failures stay JSON-RPC errors.
 *
 * The host is a network surface: `resolvePermit` is the only identity
 * source, a `createContext` permit is discarded, and a topo that exposes
 * protected trails without a resolver returns a `ValidationError`.
 *
 * @example
 * ```ts
 * import { createRpcWebSocketHost } from '@ontrails/rpc/websocket';
 *
 * const host = createRpcWebSocketHost(graph, { resolvePermit }).unwrap();
 * Bun.serve({
 *   fetch: (request, server) =>
 *     host.upgrade(request, server).then((upgraded) => upgraded ?? new Response('ok')),
 *   websocket: host.websocket,
 * });
 * ```
 */
export const createRpcWebSocketHost = (
  graph: Topo,
  options: RpcWebSocketOptions = {}
): Result<RpcWebSocketHost, Error> => {
  const created = createRpcHandler(graph, {
    ...options,
    capabilities: { progress: true, ...options.capabilities },
    createContext: withoutSeededPermit(
      options.createContext,
      SEEDED_PERMIT_DIAGNOSTIC
    ),
  });
  if (created.isErr()) {
    return created;
  }
  const handler = created.value;
  const verifier = validateNetworkVerifier(handler, options);
  if (verifier.isErr()) {
    return verifier;
  }
  const boundary = createRpcUpgradeBoundary(options);
  if (boundary.isErr()) {
    return boundary;
  }
  const refuse = boundary.value;
  const path = options.path ?? DEFAULT_PATH;
  const hardLimit =
    options.backpressureHardLimitBytes ?? DEFAULT_BACKPRESSURE_HARD_LIMIT;
  const sockets = new Set<Bun.ServerWebSocket<RpcSocketData>>();

  const send = (
    ws: Bun.ServerWebSocket<RpcSocketData>,
    frame: JsonRpcFrame
  ): void => {
    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }
    ws.send(JSON.stringify(frame));
    if (ws.getBufferedAmount() > hardLimit) {
      ws.close(RPC_CLOSE_CODES.overload, 'backpressure limit exceeded');
    }
  };

  const socketData = async (request: Request): Promise<RpcSocketData> => {
    const permit = await resolveUpgradePermit(graph, options, request);
    if (permit.isErr()) {
      return {
        refusal: {
          code: RPC_CLOSE_CODES.policy,
          reason: 'authentication failed',
        },
        state: handler.createState(),
      };
    }
    if (!offersSubprotocol(request)) {
      return {
        refusal: {
          code: RPC_CLOSE_CODES.protocol,
          reason: `expected subprotocol ${RPC_SUBPROTOCOL}`,
        },
        state: handler.createState(),
      };
    }
    return { state: handler.createState({ permit: permit.value }) };
  };

  const upgrade: RpcWebSocketHost['upgrade'] = async (request, server) => {
    const url = new URL(request.url);
    if (url.pathname !== path) {
      return;
    }
    const refused = refuse(request);
    if (refused !== undefined) {
      return refused;
    }
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket upgrade', { status: 426 });
    }
    const data = await socketData(request);
    const accepted = server.upgrade(request, {
      data,
      headers: offersSubprotocol(request)
        ? { 'Sec-WebSocket-Protocol': RPC_SUBPROTOCOL }
        : {},
    });
    return accepted
      ? undefined
      : new Response('WebSocket upgrade failed', { status: 400 });
  };

  const websocket: Bun.WebSocketHandler<RpcSocketData> = {
    close(ws) {
      sockets.delete(ws);
      handler.disconnect(ws.data.state);
    },
    maxPayloadLength: options.maxFrameBytes ?? DEFAULT_MAX_FRAME_BYTES,
    async message(ws, message) {
      if (typeof message !== 'string') {
        ws.close(RPC_CLOSE_CODES.protocol, 'binary frames are not accepted');
        return;
      }
      try {
        const step = await handler.handle(ws.data.state, message, {
          send: (frame) => send(ws, frame),
        });
        ws.data.state = step.state;
        for (const frame of step.frames) {
          send(ws, frame);
        }
        for (const effect of step.effects) {
          if (effect.type === 'close') {
            ws.close(effect.code, effect.reason);
          }
        }
      } catch {
        ws.close(RPC_CLOSE_CODES.internal, 'connection kernel failure');
      }
    },
    open(ws) {
      if (ws.data.refusal !== undefined) {
        ws.close(ws.data.refusal.code, ws.data.refusal.reason);
        return;
      }
      sockets.add(ws);
    },
  };

  const drain: RpcWebSocketHost['drain'] = async (timeoutMs = 1000) => {
    const closing = [...sockets];
    for (const ws of closing) {
      send(ws, drainingNotification());
      ws.close(RPC_CLOSE_CODES.draining, 'server draining');
    }
    sockets.clear();
    const deadline = Date.now() + timeoutMs;
    while (
      closing.some((ws) => ws.readyState !== WebSocket.CLOSED) &&
      Date.now() < deadline
    ) {
      await Bun.sleep(10);
    }
  };

  return Result.ok({ drain, handler, upgrade, websocket });
};

/**
 * Start a Bun server that hosts the RPC surface over WebSocket.
 *
 * @example
 * ```ts
 * import { surface } from '@ontrails/rpc/websocket';
 *
 * const running = await surface(graph, { port: 0 });
 * // connect with new WebSocket(running.url, ['trails.v1'])
 * await running.close();
 * ```
 */
export const surface = async (
  graph: Topo,
  options: SurfaceRpcWebSocketOptions = {}
): Promise<SurfaceRpcWebSocketResult> => {
  const host = createRpcWebSocketHost(graph, options).unwrap();
  const server = Bun.serve<RpcSocketData>({
    fetch: async (request, bunServer) =>
      (await host.upgrade(request, bunServer)) ??
      new Response('Not found', { status: 404 }),
    hostname: options.hostname ?? '0.0.0.0',
    port: options.port ?? 3000,
    websocket: host.websocket,
  });
  const url = new URL(options.path ?? DEFAULT_PATH, server.url);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.hostname = publishedHostname(url.hostname, options.allowedHosts);
  return {
    close: async () => {
      await host.drain();
      await server.stop(true);
    },
    url: String(url),
  };
};
