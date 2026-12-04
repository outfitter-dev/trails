import type { AnyTrail, BasePermit } from '@ontrails/core';
import {
  AuthError,
  basePermitSchema,
  PermitError,
  Result,
  ValidationError,
} from '@ontrails/core';

import {
  renderAuthCacheHeaders,
  renderBearerChallenge,
} from './oauth-challenge.js';

/** A selected operation after the surface's existing credential admission. */
export interface ResolveSurfaceAuthorizationOptions {
  readonly trail: AnyTrail;
  /** The result of the host's existing reconciliation, before user code runs. */
  readonly permit: Result<BasePermit | undefined, Error>;
  readonly resourceMetadataUrl: string;
}

/** Transport-independent outcome rendered before the selected implementation. */
export type SurfaceAuthorization =
  | { readonly kind: 'authorized'; readonly permit: BasePermit | undefined }
  | {
      readonly kind: 'challenge';
      readonly status: 401 | 403;
      readonly error: AuthError | PermitError;
      readonly headers: Readonly<Record<string, string>>;
      readonly requiredScopes: readonly string[];
      readonly missingScopes: readonly string[];
    };

const challenge = (
  options: ResolveSurfaceAuthorizationOptions,
  status: 401 | 403,
  error: AuthError | PermitError,
  requiredScopes: readonly string[],
  missingScopes: readonly string[],
  code?: 'invalid_token' | 'insufficient_scope'
): Result<SurfaceAuthorization, Error> => {
  const rendered = renderBearerChallenge({
    error: code,
    resourceMetadataUrl: options.resourceMetadataUrl,
    scopes: requiredScopes,
  });
  return rendered.map((header) => ({
    error,
    headers: {
      ...renderAuthCacheHeaders('permit-filtered'),
      'WWW-Authenticate': header,
    },
    kind: 'challenge' as const,
    missingScopes,
    requiredScopes,
    status,
  }));
};

/**
 * Derive a selected operation's auth outcome from an already admitted permit.
 *
 * The surface normalizes credentials into PermitExtractionInput and calls its
 * existing reconcilePermit path once. Pass only that admission result here,
 * before application code runs. Authentication failures become 401 challenges;
 * other admission failures retain their error. Missing credentials for protected
 * operations become 401, while an admitted permit missing scopes becomes 403.
 * Challenges advertise the full required scope set for a replacement token;
 * missingScopes and the permission error retain the missing subset.
 *
 * Scope matching intentionally mirrors the literal membership check in
 * packages/core/src/execute.ts:344–383. Core still enforces the requirement during
 * execution, including for composed trails. Undeclared and public requirements
 * retain the current core behavior.
 *
 * @example
 * const outcome = resolveSurfaceAuthorization({
 *   trail: selectedTrail,
 *   permit: admission,
 *   resourceMetadataUrl: 'https://api.example/.well-known/oauth-protected-resource/task',
 * });
 * // Render outcome.value.headers for a challenge, or execute with its permit.
 */
export const resolveSurfaceAuthorization = (
  options: ResolveSurfaceAuthorizationOptions
): Result<SurfaceAuthorization, Error> => {
  const requirement = options.trail.permit;
  const requiredScopes =
    requirement === undefined || requirement === 'public'
      ? []
      : requirement.scopes;
  const admitted = options.permit;
  if (admitted.isErr()) {
    return admitted.error instanceof AuthError
      ? challenge(
          options,
          401,
          admitted.error,
          requiredScopes,
          [],
          admitted.error.context?.['code'] === 'missing_credentials'
            ? undefined
            : 'invalid_token'
        )
      : admitted;
  }
  const permit = admitted.value;
  if (permit !== undefined) {
    const parsed = basePermitSchema.safeParse(permit);
    if (!parsed.success) {
      return Result.err(
        new ValidationError('Invalid execution permit', {
          context: { issues: parsed.error.issues },
        })
      );
    }
  }
  if (requirement === undefined || requirement === 'public') {
    return Result.ok({ kind: 'authorized', permit });
  }
  if (permit === undefined) {
    return challenge(
      options,
      401,
      new AuthError('No credential provided', {
        context: { required: requiredScopes, trailId: options.trail.id },
      }),
      requiredScopes,
      []
    );
  }
  const missingScopes = requiredScopes.filter(
    (scope) => !permit.scopes.includes(scope)
  );
  return missingScopes.length === 0
    ? Result.ok({ kind: 'authorized', permit })
    : challenge(
        options,
        403,
        new PermitError(`Missing scopes: ${missingScopes.join(', ')}`, {
          context: {
            missing: missingScopes,
            required: requiredScopes,
            trailId: options.trail.id,
          },
        }),
        requiredScopes,
        missingScopes,
        'insufficient_scope'
      );
};
