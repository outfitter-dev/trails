/**
 * Credential policy for stash's stdio MCP surface.
 *
 * Stdio transports carry no per-request HTTP `Authorization` header, so an
 * operator may supply an explicit host token through `STASH_MCP_TOKEN`.
 * Request credentials (`authorization` / `bearerToken`) and explicit host tokens
 * are both verified against stash's token store on every request and fail closed
 * (`AuthError`) when malformed, empty, unknown, or revoked. Untrusted `_meta`
 * fields are never promoted into credentials.
 */

import { AuthError, Result } from '@ontrails/core';
import type { BasePermit } from '@ontrails/core';
import type { ResolveMcpPermit, ResolveMcpPermitInput } from '@ontrails/mcp';
import type { AuthAdapter } from '@ontrails/permits';

export const STASH_MCP_TOKEN_ENV = 'STASH_MCP_TOKEN';

const BEARER_HEADER_PATTERN = /^Bearer\s+(.+)$/i;

const extractExplicitRequestToken = (
  input: Pick<ResolveMcpPermitInput, 'authorization' | 'bearerToken'>
): Result<string | null, AuthError> => {
  if (input.authorization !== undefined) {
    const match = BEARER_HEADER_PATTERN.exec(input.authorization);
    const headerToken = match?.[1]?.trim();
    if (headerToken === undefined || headerToken.length === 0) {
      return Result.err(
        new AuthError('Malformed MCP authorization; expected Bearer token')
      );
    }
    if (
      input.bearerToken !== undefined &&
      (input.bearerToken.trim().length === 0 ||
        input.bearerToken !== headerToken)
    ) {
      return Result.err(
        new AuthError('Conflicting or empty MCP bearer credential')
      );
    }
    return Result.ok(headerToken);
  }
  if (input.bearerToken !== undefined) {
    if (input.bearerToken.trim().length === 0) {
      return Result.err(new AuthError('MCP bearer token must not be empty'));
    }
    return Result.ok(input.bearerToken);
  }
  return Result.ok(null);
};

const authenticateExplicitToken = async (
  adapter: AuthAdapter,
  token: string,
  emptyMessage: string
): Promise<Result<BasePermit, AuthError>> => {
  if (token.trim().length === 0) {
    return Result.err(new AuthError(emptyMessage));
  }
  const authed = await adapter.authenticate({
    bearerToken: token,
    requestId: 'stash-mcp',
    surface: 'mcp',
  });
  if (authed.isErr()) {
    return Result.err(new AuthError(authed.error.message));
  }
  if (authed.value === null) {
    return Result.err(new AuthError('Invalid or revoked MCP token'));
  }
  return Result.ok(authed.value);
};

/**
 * Verify the optional operator-configured `STASH_MCP_TOKEN` against `adapter`.
 *
 * When `envToken` is `undefined`, the server starts anonymously (`Result.ok(null)`).
 * When `envToken` is set — including to an empty string — it must resolve to an
 * active permit or fail closed with `AuthError`.
 */
export const verifyConfiguredStashMcpToken = async (
  adapter: AuthAdapter,
  envToken?: string | undefined
): Promise<Result<BasePermit | null, AuthError>> => {
  if (envToken === undefined) {
    return Result.ok(null);
  }
  return authenticateExplicitToken(
    adapter,
    envToken,
    `${STASH_MCP_TOKEN_ENV} is set but empty`
  );
};

export interface StashMcpResolvePermitOptions {
  /** Explicit stdio host token override (defaults to `process.env.STASH_MCP_TOKEN` at call sites). */
  readonly envToken?: string | undefined;
}

/**
 * Build the per-request `resolvePermit` handler for stash's stdio MCP server.
 *
 * - Explicit request credentials (`authorization` / `bearerToken`) always take
 *   precedence and fail closed on syntax errors or unknown/revoked tokens, never
 *   falling back to `envToken` or anonymous execution.
 * - When no request credential is presented and `envToken` is defined, `envToken`
 *   is re-authenticated against `adapter` on each request so revocations take
 *   effect immediately.
 * - `_meta` is never consulted as a credential source.
 */
export const createStashMcpResolvePermit = (
  adapter: AuthAdapter,
  options?: StashMcpResolvePermitOptions
): ResolveMcpPermit => {
  const envToken = options?.envToken;
  return async ({ authorization, bearerToken }) => {
    const requestToken = extractExplicitRequestToken({
      authorization,
      bearerToken,
    });
    if (requestToken.isErr()) {
      return requestToken;
    }
    if (requestToken.value !== null) {
      return authenticateExplicitToken(
        adapter,
        requestToken.value,
        'MCP bearer token must not be empty'
      );
    }
    return verifyConfiguredStashMcpToken(adapter, envToken);
  };
};
