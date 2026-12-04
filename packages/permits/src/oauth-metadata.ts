import { Result, ValidationError } from '@ontrails/core';
import type { AnyTrail } from '@ontrails/core';

import type { JwtAdapterOptions } from './adapters/jwt.js';
import { deriveOAuthScopes, parseOAuthUrl } from './oauth-format.js';

/** Public RFC 9728 document; audience remains a separate verification setting. */
export interface ProtectedResourceMetadata {
  readonly authorization_servers: readonly string[];
  readonly resource: string;
  readonly scopes_supported?: readonly string[];
}

/** The host supplies its chosen identifier and already-resolved exposed trails. */
export interface DeriveProtectedResourceMetadataOptions {
  readonly config: Pick<JwtAdapterOptions, 'issuer'> & {
    readonly authorizationServers?: readonly string[];
  };
  readonly exposedTrails: readonly AnyTrail[];
  readonly resource: string;
}

/** Public document and discovery URL derived from the same exact identifier. */
export interface DerivedProtectedResourceMetadata {
  readonly metadata: ProtectedResourceMetadata;
  readonly resourceMetadataUrl: string;
}

/**
 * Derive the RFC 9728 discovery URL for an exact HTTPS resource identifier.
 *
 * The identifier is validated without silently normalizing its spelling.
 * @example
 * const url = deriveProtectedResourceMetadataUrl('https://api.example/tasks');
 * // Result.ok('https://api.example/.well-known/oauth-protected-resource/tasks')
 */
export const deriveProtectedResourceMetadataUrl = (
  resource: string
): Result<string, ValidationError> => {
  const parsed = parseOAuthUrl(resource, 'protected resource');
  if (parsed.isErr()) {
    return parsed;
  }
  // RFC 9728 section 3.1 inserts the well-known path before path/query.
  const suffix = resource.slice(parsed.value.origin.length);
  let pathAndQuery = suffix;
  if (suffix === '/') {
    pathAndQuery = '';
  } else if (suffix.startsWith('/?')) {
    pathAndQuery = suffix.slice(1);
  }
  return Result.ok(
    `${parsed.value.origin}/.well-known/oauth-protected-resource${pathAndQuery}`
  );
};

/**
 * Derive RFC 9728 metadata from existing issuer config and exposed trail scopes.
 *
 * The host owns the trusted external identifier and discovery routing. Challenge
 * discovery requires metadata.resource to equal the original requested URL;
 * direct discovery may use a configured family identifier. This helper never
 * broadens the supplied exposed population or chooses an audience as an origin.
 * URL forms that would silently normalize are rejected, except a root with no
 * trailing slash, whose exact identifier is retained in the document.
 *
 * @example
 * const result = deriveProtectedResourceMetadata({
 *   config: { issuer: 'https://issuer.example' },
 *   exposedTrails: [readTrail], resource: 'https://api.example/mcp',
 * });
 */
export const deriveProtectedResourceMetadata = (
  options: DeriveProtectedResourceMetadataOptions
): Result<DerivedProtectedResourceMetadata, ValidationError> => {
  const metadataUrl = deriveProtectedResourceMetadataUrl(options.resource);
  if (metadataUrl.isErr()) {
    return metadataUrl;
  }
  const { issuer } = options.config;
  if (issuer === undefined || issuer.includes('?')) {
    return Result.err(
      new ValidationError(
        'Protected resource metadata requires an HTTPS issuer'
      )
    );
  }
  const authorizationServers = [
    ...new Set([issuer, ...(options.config.authorizationServers ?? [])]),
  ];
  for (const server of authorizationServers) {
    const parsedServer = parseOAuthUrl(server, 'authorization server');
    if (parsedServer.isErr()) {
      return parsedServer;
    }
    if (parsedServer.value.search !== '') {
      return Result.err(
        new ValidationError('Authorization servers cannot contain a query')
      );
    }
  }

  const scopes = deriveOAuthScopes(
    options.exposedTrails.flatMap((entry) => {
      const { permit } = entry;
      return permit === undefined || permit === 'public' ? [] : permit.scopes;
    })
  );
  if (scopes.isErr()) {
    return scopes;
  }

  return Result.ok({
    metadata: {
      authorization_servers: authorizationServers,
      resource: options.resource,
      ...(scopes.value.length === 0 ? {} : { scopes_supported: scopes.value }),
    },
    resourceMetadataUrl: metadataUrl.value,
  });
};
