import { Result, ValidationError } from '@ontrails/core';

import { deriveOAuthScopes, parseOAuthUrl } from './oauth-format.js';

/** Selected operation's challenge facts, never the entire surface scope union. */
export interface BearerChallengeOptions {
  readonly error?: 'invalid_token' | 'insufficient_scope' | undefined;
  readonly resourceMetadataUrl: string;
  /** Full scope set required by the selected operation for either challenge status. */
  readonly scopes: readonly string[];
}

/**
 * Render a header-safe Bearer challenge without inferring authentication status.
 *
 * Omit error for absent credentials. Supply invalid_token for a failed selected
 * credential, or insufficient_scope with the selected operation's full
 * required scopes. Effective permission calculation belongs to the authorization owner.
 *
 * @example
 * const header = renderBearerChallenge({
 *   resourceMetadataUrl: 'https://api.example/.well-known/oauth-protected-resource/mcp',
 *   scopes: ['entry:read'],
 * });
 */
export const renderBearerChallenge = (
  options: BearerChallengeOptions
): Result<string, ValidationError> => {
  if (
    options.error !== undefined &&
    options.error !== 'invalid_token' &&
    options.error !== 'insufficient_scope'
  ) {
    return Result.err(new ValidationError('Invalid Bearer challenge error'));
  }
  const url = parseOAuthUrl(options.resourceMetadataUrl, 'resource metadata');
  if (url.isErr()) {
    return url;
  }
  const scopes = deriveOAuthScopes(options.scopes);
  if (scopes.isErr()) {
    return scopes;
  }
  const parameters = [`resource_metadata="${options.resourceMetadataUrl}"`];
  if (options.error !== undefined) {
    parameters.push(`error="${options.error}"`);
  }
  if (scopes.value.length > 0) {
    parameters.push(`scope="${scopes.value.join(' ')}"`);
  }
  return Result.ok(`Bearer ${parameters.join(', ')}`);
};

/**
 * Render cache guidance for public static metadata or permit-dependent data.
 *
 * These are defaults for the named response kind, never permission to override
 * a host's stricter policy. Public metadata policy does not apply to challenges.
 *
 * @example
 * const headers = renderAuthCacheHeaders('permit-filtered');
 */
export const renderAuthCacheHeaders = (
  kind: 'public-metadata' | 'permit-filtered'
): Readonly<Record<string, string>> =>
  kind === 'public-metadata'
    ? { 'Cache-Control': 'public' }
    : { 'Cache-Control': 'private, no-store', Vary: 'Authorization, Cookie' };
