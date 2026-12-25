import { z } from 'zod';
import type { Result } from '@ontrails/core';

import type { PermitExtractionInput } from '../extraction.js';
import type { Permit } from '../permit.js';

/** Errors from auth adapters. */
export const authErrorSchema = z
  .object({
    code: z.enum([
      'expired_token',
      'insufficient_scope',
      'invalid_token',
      'missing_credentials',
    ]),
    message: z.string(),
  })
  .readonly();

/** Failure an `AuthAdapter` reports when it cannot accept a credential. */
export type AuthError = z.infer<typeof authErrorSchema>;

/** Schema that checks whether a value has an `authenticate` function. */
export const authAdapterSchema = z
  .object({
    authenticate: z.function(),
  })
  .readonly();

/**
 * Auth adapter port. Given extraction input, produce a permit or an error.
 *
 * The adapter receives the full {@link PermitExtractionInput} — surface,
 * headers, requestId, and credential fields — so it can make richer
 * decisions (e.g., rate-limit by surface or correlate via requestId).
 *
 * Result.ok(null) means no credential was selected from an accepted source.
 * Once selected, an invalid credential or lookup miss must return an error;
 * never fall back to another candidate or anonymous access after failure.
 *
 * Deliberately narrow — no session management, no token refresh.
 */
export interface AuthAdapter {
  readonly authenticate: (
    input: PermitExtractionInput
  ) => Promise<Result<Permit | null, AuthError>>;
}
