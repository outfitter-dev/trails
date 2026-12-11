import { setTimeout as delay } from 'node:timers/promises';

import {
  createTrailContext,
  drainResources,
  Result,
  ValidationError,
} from '@ontrails/core';
import type { AnyResource, Topo } from '@ontrails/core';
import { deriveProtectedResourceMetadataUrl } from '@ontrails/permits';

import { createFetchHandler } from './fetch.js';
import type { CreateMcpFetchHandlerOptions } from './fetch.js';

/**
 * Value returned by a custom health check callback for `@ontrails/mcp/bun`.
 *
 * @example
 * ```ts
 * const status: McpBunHealthCheckResult = { ok: true, service: 'operator-mcp' };
 * ```
 */
export type McpBunHealthCheckResult =
  | boolean
  | Readonly<Record<string, unknown>>
  | Response;

/**
 * Callback run on `GET` / `HEAD` requests to the configured `/health` path.
 *
 * @example
 * ```ts
 * const check: McpBunHealthCheck = async (request) => ({
 *   ok: request.headers.get('x-probe') !== 'fail',
 * });
 * ```
 */
export type McpBunHealthCheck = (
  request: Request
) => McpBunHealthCheckResult | Promise<McpBunHealthCheckResult>;

/**
 * Detailed configuration for the optional `/health` endpoint in `@ontrails/mcp/bun`.
 *
 * @example
 * ```ts
 * const health: McpBunHealthOptions = {
 *   path: '/healthz',
 *   check: () => ({ ok: true }),
 * };
 * ```
 */
export interface McpBunHealthOptions {
  /** Custom health check callback. Defaults to returning `{ ok: true }`. */
  readonly check?: McpBunHealthCheck | undefined;
  /** Route path for the health probe. Defaults to `'/health'`. */
  readonly path?: string | undefined;
}

/**
 * Options for building a Bun-hosted MCP HTTP app with {@link createApp}.
 *
 * @example
 * ```ts
 * import { createStaticBearerAdapter } from '@ontrails/permits';
 * import { createApp } from '@ontrails/mcp/bun';
 *
 * const app = createApp(graph, {
 *   bearerAuth: createStaticBearerAdapter({ token: 'operator-secret' }),
 *   health: true,
 *   path: '/mcp',
 * });
 * ```
 */
export interface CreateMcpBunAppOptions extends CreateMcpFetchHandlerOptions {
  /** Maximum milliseconds to wait for active MCP requests to settle during shutdown. Defaults to 5000. */
  readonly drainTimeoutMs?: number | undefined;
  /** Enable an unauthenticated health endpoint (`true` for `/health`, a custom path string, or options). */
  readonly health?: boolean | McpBunHealthOptions | string | undefined;
  /** HTTP route path for MCP requests. Defaults to `'/mcp'`. */
  readonly path?: string | undefined;
}

/**
 * Options for starting a `Bun.serve` MCP HTTP server with {@link surface}.
 *
 * @example
 * ```ts
 * import { createStaticBearerAdapter } from '@ontrails/permits';
 * import { surface } from '@ontrails/mcp/bun';
 *
 * const running = await surface(graph, {
 *   bearerAuth: createStaticBearerAdapter({ token: 'operator-secret' }),
 *   health: true,
 *   hostname: '127.0.0.1',
 *   port: 0,
 * });
 * ```
 */
export interface ServeMcpBunOptions extends CreateMcpBunAppOptions {
  /** Listening hostname. Defaults to `'127.0.0.1'`. */
  readonly hostname?: string | undefined;
  /** Listening port (`0` selects an ephemeral port). Defaults to `3000`. */
  readonly port?: number | undefined;
}

type BunRouteHandler = (request: Request) => Promise<Response>;

type BunRouteRecord = Record<
  string,
  | BunRouteHandler
  | { readonly GET: BunRouteHandler; readonly HEAD: BunRouteHandler }
>;

/**
 * Bun route bundle and lifecycle controller produced by {@link createApp}.
 *
 * @example
 * ```ts
 * const app = createApp(graph, { health: true });
 * const server = Bun.serve({ fetch: app.fetch, port: 0, routes: app.routes });
 * // On shutdown: await app.close(() => server.stop(true));
 * ```
 */
export interface McpBunApp {
  readonly close: (stopServer?: () => Promise<void> | void) => Promise<void>;
  readonly fetch: BunRouteHandler;
  readonly healthPath?: string | undefined;
  readonly mcpPath: string;
  readonly routes: BunRouteRecord;
}

/**
 * Running Bun MCP HTTP server handle returned by {@link surface}.
 *
 * @example
 * ```ts
 * const running = await surface(graph, { port: 0 });
 * // Client connects to running.url; clean shutdown drains active streams and resources:
 * await running.close();
 * ```
 */
export interface SurfaceMcpBunResult {
  readonly close: () => Promise<void>;
  readonly healthUrl?: string | undefined;
  readonly port: number;
  readonly url: string;
}

const DEFAULT_MCP_PATH = '/mcp';
const DEFAULT_HEALTH_PATH = '/health';
const DEFAULT_HOSTNAME = '127.0.0.1';
const DEFAULT_PORT = 3000;
const DEFAULT_DRAIN_TIMEOUT_MS = 5000;

const validateRoutePath = (value: unknown, label: string): string => {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    !value.startsWith('/') ||
    /[?#\s]/u.test(value)
  ) {
    throw new ValidationError(
      `Invalid MCP Bun ${label} path: expected an absolute path starting with "/"`
    );
  }
  return value;
};

const resolveHealthConfig = (
  health: CreateMcpBunAppOptions['health']
): {
  readonly check?: McpBunHealthCheck | undefined;
  readonly path?: string | undefined;
} => {
  if (health === undefined || health === false) {
    return {};
  }
  if (health === true) {
    return { path: DEFAULT_HEALTH_PATH };
  }
  if (typeof health === 'string') {
    return { path: validateRoutePath(health, 'health') };
  }
  if (typeof health === 'object' && health !== null) {
    return {
      ...(health.check === undefined ? {} : { check: health.check }),
      path: validateRoutePath(health.path ?? DEFAULT_HEALTH_PATH, 'health'),
    };
  }
  throw new ValidationError('Invalid MCP Bun health configuration');
};

const resolveOAuthMetadataPath = (
  options: CreateMcpBunAppOptions
): string | undefined => {
  if (options.oauth === undefined) {
    return undefined;
  }
  const derived = deriveProtectedResourceMetadataUrl(options.oauth.resource);
  if (derived.isErr()) {
    throw derived.error;
  }
  return new URL(derived.value).pathname;
};

const bodylessHeadResponse = (response: Response): Response =>
  new Response(null, {
    headers: response.headers,
    status: response.status,
    statusText: response.statusText,
  });

const collectGraphResources = (graph: Topo): readonly AnyResource[] => {
  const resources = new Set<AnyResource>(graph.listResources());
  for (const trailItem of graph.list()) {
    for (const resource of trailItem.resources ?? []) {
      resources.add(resource);
    }
  }
  return [...resources];
};

const toHealthResponse = async (
  request: Request,
  closing: boolean,
  check?: McpBunHealthCheck
): Promise<Response> => {
  if (closing) {
    return Response.json({ ok: false }, { status: 503 });
  }
  if (check === undefined) {
    return Response.json({ ok: true });
  }
  try {
    const result = await check(request);
    if (result instanceof Response) {
      return result;
    }
    if (typeof result === 'boolean') {
      return Response.json({ ok: result }, { status: result ? 200 : 503 });
    }
    return Response.json(result, {
      status: result['ok'] === false ? 503 : 200,
    });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
};

const trackSseResponse = (
  response: Response
): {
  readonly response: Response;
  readonly settled: Promise<unknown>;
} => {
  const contentType = response.headers.get('content-type') ?? '';
  if (
    !contentType.toLowerCase().includes('text/event-stream') ||
    response.body === null
  ) {
    return { response, settled: Promise.resolve() };
  }
  const reader = response.body.getReader();
  const { promise: settled, resolve: markDone } =
    Promise.withResolvers<undefined>();
  const finish = (): void => {
    markDone();
  };
  const trackedBody = new ReadableStream<Uint8Array>({
    cancel: async (reason) => {
      try {
        await reader.cancel(reason);
      } finally {
        finish();
      }
    },
    pull: async (controller) => {
      try {
        const chunk = await reader.read();
        if (chunk.done) {
          controller.close();
          finish();
          return;
        }
        controller.enqueue(chunk.value);
      } catch (error) {
        controller.error(error);
        finish();
      }
    },
  });
  return {
    response: new Response(trackedBody, {
      headers: response.headers,
      status: response.status,
      statusText: response.statusText,
    }),
    settled,
  };
};

const toThrownError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

const waitWithDrainTimeout = async (
  inFlight: ReadonlySet<Promise<unknown>>,
  drainTimeoutMs: number
): Promise<void> => {
  const ac = new AbortController();
  const sleepUntilDeadline = async (): Promise<void> => {
    try {
      await delay(drainTimeoutMs, undefined, { signal: ac.signal });
    } catch {
      // Timer aborted cleanly once all in-flight operations settled.
    }
  };
  try {
    await Promise.race([Promise.allSettled(inFlight), sleepUntilDeadline()]);
  } finally {
    ac.abort();
  }
};

const methodNotAllowedResponse = (request: Request, path: string): Response =>
  Response.json(
    {
      error: {
        category: 'validation',
        code: 'MethodNotAllowed',
        message: `HTTP method not allowed: ${request.method.toUpperCase()} ${path}`,
      },
    },
    { headers: { Allow: 'GET, HEAD' }, status: 405 }
  );

/**
 * Build Bun HTTP routes, optional `/health` probe, Bearer auth gating, and
 * `drainResources()` shutdown handling from a topo without opening a socket.
 *
 * @example
 * ```ts
 * import { createStaticBearerAdapter } from '@ontrails/permits';
 * import { createApp } from '@ontrails/mcp/bun';
 *
 * const app = createApp(graph, {
 *   bearerAuth: createStaticBearerAdapter({ token: 'operator-secret' }),
 *   health: true,
 * });
 * ```
 */
export const createApp = (
  graph: Topo,
  options: CreateMcpBunAppOptions = {}
): McpBunApp => {
  const mcpPath = validateRoutePath(options.path ?? DEFAULT_MCP_PATH, 'route');
  const health = resolveHealthConfig(options.health);
  if (health.path === mcpPath) {
    throw new ValidationError(
      `MCP Bun health path "${health.path}" cannot collide with the MCP endpoint path "${mcpPath}"`
    );
  }
  const drainTimeoutMs = options.drainTimeoutMs ?? DEFAULT_DRAIN_TIMEOUT_MS;
  if (!Number.isFinite(drainTimeoutMs) || drainTimeoutMs < 0) {
    throw new ValidationError(
      'Invalid MCP Bun drainTimeoutMs: expected a non-negative finite number'
    );
  }

  const oauthMetadataPath = resolveOAuthMetadataPath(options);
  if (oauthMetadataPath !== undefined && oauthMetadataPath === mcpPath) {
    throw new ValidationError(
      `MCP Bun endpoint path "${mcpPath}" cannot collide with OAuth metadata path "${oauthMetadataPath}"`
    );
  }
  if (oauthMetadataPath !== undefined && oauthMetadataPath === health.path) {
    throw new ValidationError(
      `MCP Bun health path "${health.path}" cannot collide with OAuth metadata path "${oauthMetadataPath}"`
    );
  }

  const mcp = createFetchHandler(graph, options);
  const inFlight = new Set<Promise<unknown>>();
  let closing = false;
  let closePromise: Promise<void> | undefined;

  const runMcp: BunRouteHandler = async (request) => {
    if (closing) {
      return Response.json(
        { error: { message: 'Server is shutting down' } },
        { status: 503 }
      );
    }
    const { promise: tracked, resolve: resolveTracked } =
      Promise.withResolvers<undefined>();
    inFlight.add(tracked);
    let responseHandledByStream = false;
    try {
      const raw = await mcp.fetch(request);
      const { response, settled } = trackSseResponse(raw);
      if (response !== raw) {
        responseHandledByStream = true;
        const awaitStreamCompletion = async (): Promise<void> => {
          try {
            await settled;
          } finally {
            inFlight.delete(tracked);
            resolveTracked();
          }
        };
        void awaitStreamCompletion();
      }
      return response;
    } finally {
      if (!responseHandledByStream) {
        inFlight.delete(tracked);
        resolveTracked();
      }
    }
  };

  const handleHealth: BunRouteHandler = async (request) => {
    const method = request.method.toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      return methodNotAllowedResponse(
        request,
        health.path ?? DEFAULT_HEALTH_PATH
      );
    }
    const response = await toHealthResponse(request, closing, health.check);
    return method === 'HEAD' ? bodylessHeadResponse(response) : response;
  };

  const routes: BunRouteRecord = {
    [mcpPath]: runMcp,
  };
  if (health.path !== undefined) {
    routes[health.path] = { GET: handleHealth, HEAD: handleHealth };
  }
  if (oauthMetadataPath !== undefined) {
    routes[oauthMetadataPath] = { GET: runMcp, HEAD: runMcp };
  }

  const fetch: BunRouteHandler = async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === mcpPath) {
      return await runMcp(request);
    }
    if (health.path !== undefined && pathname === health.path) {
      return await handleHealth(request);
    }
    if (oauthMetadataPath !== undefined && pathname === oauthMetadataPath) {
      return await runMcp(request);
    }
    const response = new Response('Not found', { status: 404 });
    return request.method.toUpperCase() === 'HEAD'
      ? bodylessHeadResponse(response)
      : response;
  };

  const performClose = async (
    stopServer?: () => Promise<void> | void
  ): Promise<void> => {
    closing = true;
    let outcome: Result<null, Error> = Result.ok(null);
    const capture = (error: unknown): void => {
      if (outcome.isOk()) {
        outcome = Result.err(toThrownError(error));
      }
    };
    if (inFlight.size > 0 && drainTimeoutMs > 0) {
      await waitWithDrainTimeout(inFlight, drainTimeoutMs);
    }
    try {
      await mcp.close();
    } catch (error) {
      capture(error);
    }
    if (stopServer !== undefined) {
      try {
        await stopServer();
      } catch (error) {
        capture(error);
      }
    }
    const declaredResources = collectGraphResources(graph);
    if (declaredResources.length > 0) {
      try {
        const seed = options.createContext
          ? await options.createContext()
          : undefined;
        const drainCtx =
          seed === undefined
            ? createTrailContext()
            : (() => {
                const { permit: _discarded, ...rest } = seed;
                return createTrailContext(rest);
              })();
        const drained = await drainResources(
          declaredResources,
          drainCtx,
          options.configValues
        );
        if (drained.isErr()) {
          capture(drained.error);
        }
      } catch (error) {
        capture(error);
      }
    }
    if (outcome.isErr()) {
      throw outcome.error;
    }
  };

  const close = (stopServer?: () => Promise<void> | void): Promise<void> => {
    closePromise ??= performClose(stopServer);
    return closePromise;
  };

  return {
    close,
    fetch,
    ...(health.path === undefined ? {} : { healthPath: health.path }),
    mcpPath,
    routes,
  };
};

/**
 * Start a Bun HTTP server hosting the MCP surface with optional `/health`,
 * Bearer authentication gating, and graceful shutdown (`drainResources()`).
 *
 * @example
 * ```ts
 * import { createStaticBearerAdapter } from '@ontrails/permits';
 * import { surface } from '@ontrails/mcp/bun';
 *
 * const running = await surface(graph, {
 *   bearerAuth: createStaticBearerAdapter({ token: 'operator-secret' }),
 *   health: true,
 *   port: 3000,
 * });
 * // On shutdown: await running.close();
 * ```
 */
export const surface = async (
  graph: Topo,
  options: ServeMcpBunOptions = {}
): Promise<SurfaceMcpBunResult> => {
  const hostname = options.hostname ?? DEFAULT_HOSTNAME;
  if (
    typeof hostname !== 'string' ||
    hostname.length === 0 ||
    /\s/u.test(hostname)
  ) {
    throw new ValidationError('Invalid MCP Bun hostname');
  }
  const port = options.port ?? DEFAULT_PORT;
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new ValidationError(
      'Invalid MCP Bun port: expected an integer between 0 and 65535'
    );
  }

  const app = createApp(graph, options);
  let server: ReturnType<typeof Bun.serve>;
  try {
    server = Bun.serve({
      fetch: app.fetch,
      hostname,
      port,
      routes: app.routes,
    });
  } catch (error) {
    try {
      await app.close();
    } catch {
      // Preserve the Bun.serve startup failure if cleanup also fails.
    }
    throw error;
  }

  const boundPort = server.port ?? Number(new URL(server.url).port);
  return {
    close: () => app.close(() => server.stop(true)),
    ...(app.healthPath === undefined
      ? {}
      : { healthUrl: String(new URL(app.healthPath, server.url)) }),
    port: boundPort,
    url: String(new URL(app.mcpPath, server.url)),
  };
};
