import {
  NotFoundError,
  matchWebhookPath,
  renderPublicSurfaceError,
} from '@ontrails/core';

import type { HttpRouteDefinition } from './build.js';
import { echoRequestId } from './request-id.js';

/** Options for answering requests that match no HTTP route. */
export interface UnmatchedHandlerOptions {
  /**
   * How to read the path that routes are matched against. Defaults to the
   * path of the request URL.
   */
  readonly getPath?: ((request: Request) => string) | undefined;
  /** Whether the host answers `HEAD` on `GET` routes, so `Allow` can say so. */
  readonly servesHead?: boolean | undefined;
}

const urlPath = (request: Request): string => new URL(request.url).pathname;

const notFoundResponse = (path: string): Response => {
  const { category, code, message, name } = renderPublicSurfaceError(
    'http',
    new NotFoundError(`HTTP route not found: ${path}`)
  );
  return Response.json(
    { error: { category, code: name, message } },
    { status: code }
  );
};

const methodNotAllowedResponse = (
  method: string,
  path: string,
  allowed: ReadonlySet<string>
): Response =>
  Response.json(
    {
      error: {
        category: 'validation',
        code: 'MethodNotAllowed',
        message: `HTTP method not allowed: ${method} ${path}`,
      },
    },
    { headers: { Allow: [...allowed].toSorted().join(', ') }, status: 405 }
  );

/**
 * Build the answer for a request that no HTTP route handled.
 *
 * A path that no route has gets a 404. A path that has routes for other
 * methods only gets a 405 with an `Allow` header. Both carry the JSON error
 * envelope and return the caller's `X-Request-ID`, and a `HEAD` request gets
 * no body. Every Trails HTTP host uses this, so an app answers the same
 * whichever one serves it.
 *
 * @example
 * ```ts
 * import { createUnmatchedHandler, deriveHttpRoutes } from '@ontrails/http';
 *
 * const routes = deriveHttpRoutes(graph).unwrap();
 * const unmatched = createUnmatchedHandler(routes);
 * const response = unmatched(new Request('https://example.test/nowhere'));
 * ```
 */
export const createUnmatchedHandler = (
  routes: readonly Pick<HttpRouteDefinition, 'method' | 'path'>[],
  options: UnmatchedHandlerOptions = {}
): ((request: Request) => Response) => {
  const getPath = options.getPath ?? urlPath;

  return (request) => {
    const path = getPath(request);
    const method = request.method.toUpperCase();
    const allowed = new Set<string>(
      routes
        .filter(
          (route) =>
            route.path === path ||
            matchWebhookPath(route.path, path) !== undefined
        )
        .map((route) => route.method)
    );
    if (options.servesHead === true && allowed.has('GET')) {
      allowed.add('HEAD');
    }
    const response =
      allowed.size === 0
        ? notFoundResponse(path)
        : methodNotAllowedResponse(method, path, allowed);
    echoRequestId(request, response);
    return method === 'HEAD' ? new Response(null, response) : response;
  };
};
