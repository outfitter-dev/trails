import {
  matchWebhookPath,
  parseWebhookPathParams,
  ValidationError,
} from '@ontrails/core';
import {
  deriveProtectedResourceMetadata,
  deriveProtectedResourceMetadataUrl,
  renderAuthCacheHeaders,
} from '@ontrails/permits';

import type { HttpRouteDefinition } from './build.js';

const metadataPrefix = '/.well-known/oauth-protected-resource';

/**
 * Public OAuth configuration. The permit resolver separately verifies token audience.
 *
 * @example
 * const oauth = { issuer: 'https://issuer.example', resource: 'https://api.example' };
 * const handle = createFetchHandler(graph, { oauth, resolvePermit });
 */
export interface HttpOAuthOptions {
  readonly issuer: string;
  /** Additional issuers in discovery order after the primary issuer. */
  readonly authorizationServers?: readonly string[] | undefined;
  /** Trusted external HTTPS resource identifier for direct discovery. */
  readonly resource: string;
  /** Use the configured resource origin when the listener sits behind trusted TLS termination. */
  readonly useConfiguredOrigin?: boolean | undefined;
}

/**
 * Discovery and challenge URL rendering for a materialized HTTP route table.
 *
 * @example
 * const response = createHttpOAuth(options, routes)?.metadata(request);
 */
export interface HttpOAuthRuntime {
  readonly metadata: (request: Request) => Response | undefined;
  readonly metadataUrl: (request: Request) => string | undefined;
}

/**
 * Prepare the shared HTTP OAuth renderer from the final exposed route table.
 *
 * @example
 * const oauth = createHttpOAuth({
 *   issuer: 'https://issuer.example',
 *   resource: 'https://api.example',
 * }, routes);
 * const metadata = oauth?.metadata(request);
 */
export const createHttpOAuth = (
  options: HttpOAuthOptions | undefined,
  routes: readonly HttpRouteDefinition[],
  routePath: (request: Request) => string = (request) =>
    new URL(request.url).pathname
): HttpOAuthRuntime | undefined => {
  if (options === undefined) {
    return undefined;
  }

  const exposedTrails = routes.flatMap(
    (route) => route.webhookTrails ?? [route.trail]
  );
  const configured = deriveProtectedResourceMetadata({
    config: {
      ...(options.authorizationServers === undefined
        ? {}
        : { authorizationServers: options.authorizationServers }),
      issuer: options.issuer,
    },
    exposedTrails,
    resource: options.resource,
  });
  if (configured.isErr()) {
    throw configured.error;
  }
  if (
    routes.some(
      ({ path }) =>
        path === metadataPrefix || path.startsWith(`${metadataPrefix}/`)
    )
  ) {
    throw new ValidationError(
      'An HTTP route overlaps the OAuth protected-resource metadata namespace'
    );
  }

  const { origin } = new URL(options.resource);
  const externalUrl = (request: Request): URL | undefined => {
    const received = new URL(request.url);
    if (received.origin === origin) {
      return received;
    }
    return options.useConfiguredOrigin === true
      ? new URL(origin + received.href.slice(received.origin.length))
      : undefined;
  };
  const exactPaths = new Set(routes.map(({ path }) => path));
  const webhookPatterns = routes
    .filter(
      (route) =>
        route.inputSource === 'webhook' &&
        parseWebhookPathParams(route.path).length > 0
    )
    .map(({ path }) => path);
  const matchesRoute = (request: Request): boolean => {
    const path = routePath(request);
    return (
      exactPaths.has(path) ||
      webhookPatterns.some(
        (pattern) => matchWebhookPath(pattern, path) !== undefined
      )
    );
  };

  // The canonical root identifier and an exact challenged root URL can differ
  // by a slash. Use a separate challenge endpoint so each resolves exactly.
  const challengeMetadataUrl = (url: URL): string | undefined => {
    const linked = deriveProtectedResourceMetadataUrl(url.href);
    if (linked.isErr()) {
      return;
    }
    return url.pathname === '/' && url.href !== options.resource
      ? `${origin}${metadataPrefix}/${url.href.slice(origin.length + 1)}`
      : linked.value;
  };

  return {
    metadata: (request) => {
      const url = externalUrl(request);
      if (request.method !== 'GET' || url === undefined) {
        return;
      }
      if (url.href === configured.value.resourceMetadataUrl) {
        return Response.json(configured.value.metadata, {
          headers: renderAuthCacheHeaders('public-metadata'),
        });
      }

      if (!url.pathname.startsWith(`${metadataPrefix}/`)) {
        return;
      }
      const resource =
        origin + url.href.slice(origin.length + metadataPrefix.length);
      const resourceRequest = new Request(resource);
      if (
        !matchesRoute(resourceRequest) ||
        challengeMetadataUrl(new URL(resourceRequest.url)) !== url.href
      ) {
        return;
      }
      return Response.json(
        { ...configured.value.metadata, resource },
        { headers: renderAuthCacheHeaders('public-metadata') }
      );
    },
    metadataUrl: (request) => {
      const url = externalUrl(request);
      if (url === undefined || !matchesRoute(request)) {
        return;
      }
      return challengeMetadataUrl(url);
    },
  };
};
