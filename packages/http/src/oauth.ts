import { ValidationError } from '@ontrails/core';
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
  routes: readonly HttpRouteDefinition[]
): HttpOAuthRuntime | undefined => {
  if (options === undefined) {
    return undefined;
  }

  const directRoutes = routes.filter(
    (route) => route.inputSource !== 'webhook'
  );
  const exposedTrails = directRoutes.map((route) => route.trail);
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
  const directPaths = new Set(directRoutes.map(({ path }) => path));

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
      const url = new URL(request.url);
      if (request.method !== 'GET' || url.origin !== origin) {
        return;
      }
      if (request.url === configured.value.resourceMetadataUrl) {
        return Response.json(configured.value.metadata, {
          headers: renderAuthCacheHeaders('public-metadata'),
        });
      }

      const path = url.pathname.slice(metadataPrefix.length);
      if (
        !url.pathname.startsWith(`${metadataPrefix}/`) ||
        !directPaths.has(path)
      ) {
        return;
      }
      const resource =
        origin + request.url.slice(origin.length + metadataPrefix.length);
      if (challengeMetadataUrl(new URL(resource)) !== request.url) {
        return;
      }
      return Response.json(
        { ...configured.value.metadata, resource },
        {
          headers: renderAuthCacheHeaders('public-metadata'),
        }
      );
    },
    metadataUrl: (request) => {
      const url = new URL(request.url);
      if (url.origin !== origin || !directPaths.has(url.pathname)) {
        return;
      }
      return challengeMetadataUrl(url);
    },
  };
};
