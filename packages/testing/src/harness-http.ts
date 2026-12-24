/**
 * HTTP integration test harness.
 *
 * Builds framework-agnostic HTTP routes from a graph and executes them
 * directly, without Hono or a listening server.
 */

import {
  deriveHttpRoutes,
  HTTP_DRY_RUN_PARAM,
  readHttpDryRun,
} from '@ontrails/http';
import type {
  DeriveHttpRoutesOptions,
  HttpHeaderSource,
  HttpMethod,
  HttpRouteDefinition,
} from '@ontrails/http';
import type {
  Result,
  Topo,
  TrailContext,
  TrailContextInit,
} from '@ontrails/core';
import { NotFoundError, renderPublicSurfaceError } from '@ontrails/core';

import { mergeTestContext } from './context.js';

/** Options for creating an HTTP harness. */
export interface HttpHarnessOptions extends DeriveHttpRoutesOptions {
  readonly ctx?: Partial<TrailContext> | undefined;
  readonly graph: Topo;
}

/** A request to run against a topo's routes without starting a server. */
export interface HttpHarnessRequest {
  readonly abortSignal?: AbortSignal | undefined;
  readonly body?: unknown | undefined;
  readonly headers?: HttpHeaderSource | undefined;
  readonly method: HttpMethod;
  readonly path: string;
  readonly query?: Record<string, unknown> | undefined;
  readonly requestId?: string | undefined;
}

/** Extra request settings for harness methods such as `get` and `post`. */
export interface HttpHarnessRequestOptions extends Omit<
  HttpHarnessRequest,
  'body' | 'method' | 'path' | 'query'
> {
  readonly query?: Record<string, unknown> | undefined;
}

/** A test harness for HTTP route renderings. */
export interface HttpHarness {
  /** Read the routes and request schemas exposed by this HTTP rendering. */
  discover(): readonly HttpHarnessRoute[];
  /** Execute a raw HTTP-style harness request. */
  request(request: HttpHarnessRequest): Promise<HttpHarnessResult>;
  /** Execute a GET request, reading input from query params. */
  get(
    path: string,
    query?: Record<string, unknown>,
    options?: HttpHarnessRequestOptions
  ): Promise<HttpHarnessResult>;
  /** Execute a POST request, reading input from the JSON-like body value. */
  post(
    path: string,
    body?: unknown,
    options?: HttpHarnessRequestOptions
  ): Promise<HttpHarnessResult>;
  /** Execute a PUT request. */
  put(
    path: string,
    body?: unknown,
    options?: HttpHarnessRequestOptions
  ): Promise<HttpHarnessResult>;
  /** Execute a PATCH request. */
  patch(
    path: string,
    body?: unknown,
    options?: HttpHarnessRequestOptions
  ): Promise<HttpHarnessResult>;
  /** Execute a DELETE request. */
  delete(
    path: string,
    body?: unknown,
    options?: HttpHarnessRequestOptions
  ): Promise<HttpHarnessResult>;
}

/** A route the HTTP harness can call, with its trail and input schema. */
export interface HttpHarnessRoute {
  readonly inputSchema?: Readonly<Record<string, unknown>> | undefined;
  readonly inputSource: HttpRouteDefinition['inputSource'];
  readonly method: HttpMethod;
  readonly path: string;
  readonly trailId: string;
}

/** Response body of a failed HTTP harness request. */
export interface HttpHarnessErrorBody {
  readonly error: {
    readonly category: string;
    readonly code: string;
    readonly message: string;
  };
}

/** Response body of a successful HTTP harness request. */
export interface HttpHarnessSuccessBody {
  readonly data: unknown;
}

/** The result of an HTTP harness request. */
export interface HttpHarnessResult {
  readonly body: HttpHarnessErrorBody | HttpHarnessSuccessBody;
  readonly data?: unknown | undefined;
  readonly error?: HttpHarnessErrorBody['error'] | undefined;
  readonly ok: boolean;
  readonly status: number;
}

const TEST_ORIGIN = 'http://ontrails.test';

const normalizeMethod = (method: HttpMethod): HttpMethod =>
  method.toUpperCase() as HttpMethod;

const collectQueryParams = (url: URL): Record<string, unknown> => {
  const query: Record<string, unknown> = {};
  const seen = new Set<string>();

  for (const key of url.searchParams.keys()) {
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const values = url.searchParams.getAll(key);
    query[key] = values.length > 1 ? values : values[0];
  }

  return query;
};

const findRoute = (
  routes: readonly HttpRouteDefinition[],
  method: HttpMethod,
  path: string
): HttpRouteDefinition | undefined =>
  routes.find((route) => route.method === method && route.path === path);

const mapError = (error: Error): HttpHarnessResult => {
  const rendering = renderPublicSurfaceError('http', error);
  const body = {
    error: {
      category: rendering.category,
      code: rendering.name,
      message: rendering.message,
    },
  };
  return {
    body,
    error: body.error,
    ok: false,
    status: rendering.code,
  };
};

const mapSuccess = (data: unknown): HttpHarnessResult => ({
  body: { data },
  data,
  ok: true,
  status: 200,
});

const isWebhookParseResult = (
  input: unknown
): input is {
  readonly error?: Error | undefined;
  isErr(): boolean;
  readonly value?: unknown | undefined;
} =>
  typeof input === 'object' &&
  input !== null &&
  'isErr' in input &&
  typeof input.isErr === 'function';

const mergeContextInit = (
  base: TrailContextInit | undefined,
  ctx: Partial<TrailContext> | undefined
): TrailContextInit => ({
  ...base,
  ...mergeTestContext({ ...base, ...ctx }),
});

const createHarnessContextFactory = (
  options: HttpHarnessOptions
): (() => TrailContextInit | Promise<TrailContextInit>) => {
  const { createContext, ctx } = options;
  return async () => {
    const base = await createContext?.();
    return mergeContextInit(base, ctx);
  };
};

const buildInput = (
  route: HttpRouteDefinition,
  url: URL,
  request: HttpHarnessRequest
): unknown => {
  if (route.inputSource === 'query') {
    return {
      ...collectQueryParams(url),
      ...request.query,
    };
  }
  return request.body ?? {};
};

/** Take the dry-run parameter off a request, as the HTTP surface does. */
const splitDryRun = (
  route: HttpRouteDefinition,
  url: URL,
  request: HttpHarnessRequest
): Result<
  {
    readonly dryRun: boolean | undefined;
    readonly request: HttpHarnessRequest;
  },
  Error
> => {
  // The surface reads the parameter, and the trail version that may own it,
  // from the URL. `buildInput` still takes the option's own values.
  for (const [name, option] of Object.entries(request.query ?? {})) {
    if (option !== undefined) {
      url.searchParams.delete(name);
      for (const value of Array.isArray(option) ? option : [option]) {
        url.searchParams.append(name, String(value));
      }
    }
  }
  const { [HTTP_DRY_RUN_PARAM]: _dryRun, ...query } = request.query ?? {};
  const headers = request.headers ?? new Headers();
  return readHttpDryRun(route, url, headers).map((dryRun) => ({
    dryRun,
    // Without a value the parameter is absent or the trail's own field.
    request: dryRun === undefined ? request : { ...request, query },
  }));
};

const executeRouteWithInput = async (
  route: HttpRouteDefinition,
  input: unknown,
  request: HttpHarnessRequest,
  dryRun?: boolean | undefined
): Promise<HttpHarnessResult> => {
  const result = await route.execute(
    input,
    request.requestId,
    request.abortSignal,
    { dryRun, headers: request.headers }
  );

  if (result.isErr()) {
    return mapError(result.error);
  }

  return mapSuccess(result.value);
};

const executeRoute = async (
  route: HttpRouteDefinition,
  url: URL,
  request: HttpHarnessRequest
): Promise<HttpHarnessResult> => {
  const split = splitDryRun(route, url, request);
  if (split.isErr()) {
    return mapError(split.error);
  }
  const { dryRun } = split.value;
  const parsedInput = buildInput(route, url, split.value.request);
  if (route.inputSource === 'webhook' && route.parseWebhookInput) {
    const parsed = route.parseWebhookInput(parsedInput);
    if (isWebhookParseResult(parsed)) {
      if (parsed.isErr()) {
        return mapError(parsed.error ?? new Error('Invalid webhook input'));
      }
      return await executeRouteWithInput(route, parsed.value, request);
    }
    return await executeRouteWithInput(route, parsed, request);
  }

  return await executeRouteWithInput(route, parsedInput, request, dryRun);
};

// ---------------------------------------------------------------------------
// createHttpHarness
// ---------------------------------------------------------------------------

/**
 * Create an HTTP harness for integration testing.
 *
 * @example
 * ```ts
 * import { createHttpHarness } from '@ontrails/testing/http';
 *
 * const http = createHttpHarness({ graph });
 * const result = await http.get('/entity/show', { name: 'Alpha' });
 * expect(result.status).toBe(200);
 * ```
 */
export const createHttpHarness = (
  harnessOptions: HttpHarnessOptions
): HttpHarness => {
  const { ctx: _ctx, graph, ...deriveOptions } = harnessOptions;
  const routesResult = deriveHttpRoutes(graph, {
    ...deriveOptions,
    createContext: createHarnessContextFactory(harnessOptions),
  });
  if (routesResult.isErr()) {
    throw routesResult.error;
  }
  const routes = routesResult.value;
  const discoveredRoutes: readonly HttpHarnessRoute[] = routes.map((route) => ({
    inputSchema: route.inputSchema,
    inputSource: route.inputSource,
    method: route.method,
    path: route.path,
    trailId: route.trailId,
  }));

  const request = async (
    rawRequest: HttpHarnessRequest
  ): Promise<HttpHarnessResult> => {
    const method = normalizeMethod(rawRequest.method);
    const url = new URL(rawRequest.path, TEST_ORIGIN);
    const route = findRoute(routes, method, url.pathname);

    if (!route) {
      return mapError(
        new NotFoundError(`No HTTP route found for ${method} ${url.pathname}`)
      );
    }

    return await executeRoute(route, url, { ...rawRequest, method });
  };

  return {
    delete: async (
      path: string,
      body?: unknown,
      requestOptions?: HttpHarnessRequestOptions
    ) =>
      await request({
        ...requestOptions,
        body,
        method: 'DELETE',
        path,
      }),
    discover: () => discoveredRoutes,
    get: async (
      path: string,
      query?: Record<string, unknown>,
      requestOptions?: HttpHarnessRequestOptions
    ) =>
      await request({
        ...requestOptions,
        method: 'GET',
        path,
        query: {
          ...requestOptions?.query,
          ...query,
        },
      }),
    patch: async (
      path: string,
      body?: unknown,
      requestOptions?: HttpHarnessRequestOptions
    ) =>
      await request({
        ...requestOptions,
        body,
        method: 'PATCH',
        path,
      }),
    post: async (
      path: string,
      body?: unknown,
      requestOptions?: HttpHarnessRequestOptions
    ) =>
      await request({
        ...requestOptions,
        body,
        method: 'POST',
        path,
      }),
    put: async (
      path: string,
      body?: unknown,
      requestOptions?: HttpHarnessRequestOptions
    ) =>
      await request({
        ...requestOptions,
        body,
        method: 'PUT',
        path,
      }),
    request,
  };
};
