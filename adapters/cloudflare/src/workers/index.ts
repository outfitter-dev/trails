/**
 * Cloudflare Workers materializer for Trails HTTP routes.
 *
 * Produces the `{ fetch(request, env, ctx) }` Worker export by delegating to
 * the shared HTTP fetch kernel (`createFetchHandler` from `@ontrails/http`),
 * making Workers the kernel's third consumer after Bun and Hono.
 *
 * The env bridge: bindings arrive per-request on `env`, so the kernel handler
 * is materialized per env identity — a request carrying a new `env` object
 * re-resolves every env-bound resource before it executes. Resource overrides
 * are checked before core's singleton resource cache, so no resource instance
 * can serve a request with a stale env.
 */

import {
  renderErrorDiagnostics,
  renderPublicSurfaceError,
} from '@ontrails/core';
import { normalizeCron } from '../cron.js';
import type {
  BaseSurfaceOptions,
  Layer,
  ResourceOverrideMap,
  Topo,
  TrailContextInit,
} from '@ontrails/core';
import { createFetchHandler } from '@ontrails/http';
import type {
  HttpOAuthOptions,
  ResolveHttpPermit,
  ResolveHttpPermitInput,
} from '@ontrails/http';

import { buildEnvResourceOverrides } from '../env.js';
import type { WorkersEnv } from '../env.js';
import { createQueueHandler } from '../queues/index.js';
import type { CloudflareQueueBatch } from '../queues/index.js';
import { createScheduledHandler } from '../schedules/index.js';
import type { CloudflareScheduledController } from '../schedules/index.js';
import { createAnalyticsContext } from './analytics.js';
import { createAssetsFallback } from './assets.js';
import { parseWorkersHostConfig } from './host.js';
import type { WorkersHostConfig } from './host.js';
import { createWorkersMcpHost } from './mcp.js';
import type { WorkersMcpFactory } from './mcp.js';

/**
 * Pure typed host configuration; runtime routing and future facts share one value.
 * @example
 * ```ts
 * const host = workersHostConfigSchema.parse({ mcp: { path: '/mcp' } });
 * ```
 */
export { workersHostConfigSchema } from './host.js';
/**
 * Host data and structural MCP factory contracts.
 * @example
 * ```ts
 * const host: WorkersHostConfig = { mcp: { path: '/mcp' } };
 * ```
 */
export type { WorkersHostConfig } from './host.js';
/**
 * Runtime MCP input/handler types, without an SDK dependency.
 * @example
 * ```ts
 * const mcp: WorkersMcpFactory = () => async () => new Response('test double');
 * ```
 */
export type {
  WorkersMcpContext,
  WorkersMcpFactory,
  WorkersMcpHandler,
} from './mcp.js';

export {
  buildEnvResourceOverrides,
  getEnvBinding,
  registerEnvBinding,
} from '../env.js';
export type {
  BuildEnvResourceOverridesOptions,
  EnvBindingSpec,
  WorkersEnv,
} from '../env.js';

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

/**
 * Resource overrides for the Workers surface.
 *
 * A static map is applied as-is. A function receives the per-request Worker
 * env and is re-invoked whenever a new env object arrives, so overrides that
 * read bindings stay as fresh as the env bridge itself.
 */
export type WorkersResourceOverrides =
  | ResourceOverrideMap
  | ((env: WorkersEnv) => ResourceOverrideMap);

/**
 * HTTP credential candidates together with this request's Worker bindings.
 * @example
 * ```ts
 * const resolve: ResolveWorkersPermit = ({ env, bearerToken }) =>
 *   verifyToken(bearerToken, env['AUTH_ISSUER']);
 * ```
 */
export interface ResolveWorkersPermitInput extends ResolveHttpPermitInput {
  readonly env: WorkersEnv;
}

/**
 * Resolve a permit using request-local Worker bindings and HTTP credentials.
 * @remarks Bindings stay in the adapter and are never added to trail context.
 * @example
 * ```ts
 * const resolve: ResolveWorkersPermit = ({ env, bearerToken }) =>
 *   verifyToken(bearerToken, env['AUTH_ISSUER']);
 * ```
 */
export type ResolveWorkersPermit = (
  input: ResolveWorkersPermitInput
) => ReturnType<ResolveHttpPermit>;

/**
 * Options for building a Trails Worker handler.
 */
export interface CreateWorkersHandlerOptions extends BaseSurfaceOptions {
  /** One pure authored host value; MCP path matching is exact. */
  readonly host?: WorkersHostConfig | undefined;
  /** Required with host.mcp; materialized lazily per env identity. */
  readonly mcp?: WorkersMcpFactory | undefined;
  readonly basePath?: string | undefined;
  readonly createContext?:
    | (() => TrailContextInit | Promise<TrailContextInit>)
    | undefined;
  readonly layers?: readonly Layer[] | undefined;
  /** Maximum JSON request body size in bytes. Defaults to 1 MiB. */
  readonly maxJsonBodyBytes?: number | undefined;
  readonly oauth?: HttpOAuthOptions | undefined;
  readonly resolvePermit?: ResolveWorkersPermit | undefined;
  readonly resources?: WorkersResourceOverrides | undefined;
}

/**
 * The `ExecutionContext` shape the Workers runtime passes as the third
 * `fetch` argument. Declared structurally so the adapter does not require
 * `@cloudflare/workers-types` at runtime.
 */
export interface WorkersExecutionContext {
  passThroughOnException(): void;
  waitUntil(promise: Promise<unknown>): void;
}

/**
 * The Worker module export produced by {@link createWorkersHandler}.
 */
export interface CloudflareWorker {
  fetch(
    request: Request,
    env?: WorkersEnv | undefined,
    executionCtx?: WorkersExecutionContext | undefined
  ): Promise<Response>;
  queue(
    batch: CloudflareQueueBatch,
    env?: WorkersEnv | undefined,
    executionCtx?: WorkersExecutionContext | undefined
  ): Promise<void>;
  scheduled(
    controller: CloudflareScheduledController,
    env?: WorkersEnv | undefined,
    executionCtx?: WorkersExecutionContext | undefined
  ): Promise<void>;
}

// ---------------------------------------------------------------------------
// Error mapping
// ---------------------------------------------------------------------------

/**
 * Map a materialization failure (route derivation, env bridge resolution) to
 * a rendered HTTP error response. Route execution errors never reach this
 * path — the fetch kernel maps those itself.
 */
const mapCaughtError = (error: unknown, request: Request): Response => {
  const err = error instanceof Error ? error : new Error(String(error));
  // Materialization failures are host bootstrap problems; surface their
  // diagnostics to the Worker log while the response stays redacted.
  console.error(
    '[ontrails:cloudflare/workers] Failed to materialize request handler',
    renderErrorDiagnostics(err)
  );
  const rendering = renderPublicSurfaceError('http', err);
  const requestId = request.headers.get('X-Request-ID');
  return Response.json(
    {
      error: {
        category: rendering.category,
        code: rendering.name,
        message: rendering.message,
      },
    },
    {
      headers: requestId === null ? {} : { 'X-Request-ID': requestId },
      status: rendering.code,
    }
  );
};

const mapCaughtQueueError = (
  error: unknown,
  batch: CloudflareQueueBatch
): void => {
  const err = error instanceof Error ? error : new Error(String(error));
  console.error(
    '[ontrails:cloudflare/workers] Failed to materialize queue handler',
    renderErrorDiagnostics(err)
  );
  batch.retryAll();
};

// ---------------------------------------------------------------------------
// createWorkersHandler
// ---------------------------------------------------------------------------

const resolveResourceOverrides = (
  graph: Topo,
  env: WorkersEnv,
  options: CreateWorkersHandlerOptions,
  entrypoint: 'fetch' | 'mcp' | 'queue' | 'scheduled',
  queueName?: string,
  cron?: string
): ResourceOverrideMap => {
  // Explicit overrides are the documented escape hatch, so they resolve
  // first: an overridden resource never requires its env binding. Surface
  // filters are forwarded so trails the handler does not expose never
  // require theirs either.
  const userOverrides =
    typeof options.resources === 'function'
      ? options.resources(env)
      : (options.resources ?? {});
  const envOverrides = buildEnvResourceOverrides(graph, env, {
    entrypoint,
    except: Object.keys(userOverrides),
    exclude: options.exclude,
    include: options.include,
    intent: options.intent,
    queue: queueName,
    ...(cron === undefined ? {} : { cron }),
  });
  if (envOverrides.isErr()) {
    throw envOverrides.error;
  }
  return { ...envOverrides.value, ...userOverrides };
};

interface MaterializedHandler {
  readonly env: WorkersEnv | undefined;
  readonly handle: (request: Request) => Promise<Response>;
}

interface MaterializedScheduledHandler {
  readonly env: WorkersEnv | undefined;
  readonly handle: (controller: CloudflareScheduledController) => Promise<void>;
}

interface MaterializedQueueHandler {
  readonly env: WorkersEnv | undefined;
  readonly handle: (batch: CloudflareQueueBatch) => Promise<void>;
  readonly queue: string;
}

/**
 * Build the `{ fetch }` Worker export for a topo.
 *
 * @remarks The kernel fetch handler is materialized lazily per env identity.
 * The Workers runtime keeps `env` stable within an isolate, so steady-state
 * requests reuse one materialization. When assets are configured, HTTP
 * bindings are resolved on route execution, so assets do not require them.
 *
 * @example
 * ```ts
 * import { createWorkersHandler } from '@ontrails/cloudflare/workers';
 * import { graph } from './app.js';
 *
 * export default createWorkersHandler(graph, { basePath: '/api' });
 * ```
 */
export const createWorkersHandler = (
  graph: Topo,
  options: CreateWorkersHandlerOptions = {}
): CloudflareWorker => {
  let materialized: MaterializedHandler | undefined;
  let materializedQueue: MaterializedQueueHandler | undefined;
  // One materialization per firing cron: a schedule only needs the bindings
  // of the trails on its own cron, so an unrelated schedule's missing binding
  // never blocks it.
  const materializedScheduled = new Map<string, MaterializedScheduledHandler>();
  const host = parseWorkersHostConfig(options.host);
  const createContextFor = createAnalyticsContext(
    host.analytics,
    options.createContext
  );
  const mcp = createWorkersMcpHost(
    graph,
    { ...options, createContextFor, host },
    (env) => resolveResourceOverrides(graph, env ?? {}, options, 'mcp')
  );

  const handlerFor = (
    env: WorkersEnv | undefined
  ): ((request: Request) => Promise<Response>) => {
    if (materialized !== undefined && materialized.env === env) {
      return materialized.handle;
    }
    let resources: ResourceOverrideMap | undefined;
    const resolveResources = () =>
      (resources ??= resolveResourceOverrides(
        graph,
        env ?? {},
        options,
        'fetch'
      ));
    const { resolvePermit } = options;
    const handle = createFetchHandler(graph, {
      basePath: options.basePath,
      configValues: options.configValues,
      createContext: createContextFor(env),
      exclude: options.exclude,
      include: options.include,
      intent: options.intent,
      layers: options.layers,
      maxJsonBodyBytes: options.maxJsonBodyBytes,
      oauth: options.oauth,
      onUnmatched: createAssetsFallback(host.assets, env),
      resolvePermit:
        resolvePermit === undefined
          ? undefined
          : (input) => resolvePermit({ ...input, env: env ?? {} }),
      resources:
        host.assets === undefined ? resolveResources() : resolveResources,
      validate: options.validate,
    });
    materialized = { env, handle };
    return handle;
  };

  const queueHandlerFor = (
    env: WorkersEnv | undefined,
    queueName: string
  ): ((batch: CloudflareQueueBatch) => Promise<void>) => {
    if (
      materializedQueue !== undefined &&
      materializedQueue.env === env &&
      materializedQueue.queue === queueName
    ) {
      return materializedQueue.handle;
    }
    const handle = createQueueHandler(graph, {
      configValues: options.configValues,
      createContext: createContextFor(env),
      exclude: options.exclude,
      include: options.include,
      intent: options.intent,
      layers: options.layers,
      queue: queueName,
      resources: resolveResourceOverrides(
        graph,
        env ?? {},
        options,
        'queue',
        queueName
      ),
      validate: options.validate,
    });
    materializedQueue = { env, handle, queue: queueName };
    return handle;
  };

  const scheduledHandlerFor = (
    env: WorkersEnv | undefined,
    cron: string
  ): ((controller: CloudflareScheduledController) => Promise<void>) => {
    const key = normalizeCron(cron);
    const cached = materializedScheduled.get(key);
    if (cached !== undefined && cached.env === env) {
      return cached.handle;
    }
    const handle = createScheduledHandler(graph, {
      configValues: options.configValues,
      createContext: createContextFor(env),
      cron: key,
      exclude: options.exclude,
      include: options.include,
      intent: options.intent,
      layers: options.layers,
      resources: resolveResourceOverrides(
        graph,
        env ?? {},
        options,
        'scheduled',
        undefined,
        key
      ),
      validate: options.validate,
    });
    materializedScheduled.set(key, { env, handle });
    return handle;
  };

  return {
    fetch: async (request, env, _executionCtx) => {
      try {
        if (mcp !== undefined && new URL(request.url).pathname === mcp.path) {
          return await mcp.handlerFor(env)(request);
        }
        return await handlerFor(env)(request);
      } catch (error: unknown) {
        return mapCaughtError(error, request);
      }
    },
    queue: async (batch, env, _executionCtx) => {
      try {
        await queueHandlerFor(env, batch.queue)(batch);
      } catch (error: unknown) {
        mapCaughtQueueError(error, batch);
      }
    },
    scheduled: async (controller, env, _executionCtx) => {
      // A schedule that cannot materialize (non-UTC timezone, env bridge
      // failure) must fail the invocation loudly; Cron Triggers have no
      // response body to carry a rendered error.
      try {
        await scheduledHandlerFor(env, controller.cron)(controller);
      } catch (error: unknown) {
        const err = error instanceof Error ? error : new Error(String(error));
        console.error(
          '[ontrails:cloudflare/workers] Scheduled invocation failed',
          renderErrorDiagnostics(err)
        );
        throw err;
      }
    },
  };
};
