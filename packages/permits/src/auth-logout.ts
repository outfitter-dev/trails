import { PermitError, Result, resource } from '@ontrails/core';
import type { TrailContext } from '@ontrails/core';
import { z } from 'zod';

/** Input for `auth.logout`, which takes no fields. */
export const authLogoutInputSchema = z.object({});

/** Outcome reported by `auth.logout`. */
export const authLogoutOutcomeSchema = z.enum([
  'revoked',
  'partial',
  'local_only',
  'not_logged_in',
]);

/**
 * Result of a logout: how far the issuer revoked credentials, or that there was
 * no login.
 */
export type AuthLogoutOutcome = z.infer<typeof authLogoutOutcomeSchema>;

/** Structured token-free receipt returned by `auth.logout`. */
export const authLogoutReceiptSchema = z.object({
  accessRevoked: z.boolean().optional(),
  cleanupWarning: z.string().optional(),
  cleared: z.boolean(),
  outcome: authLogoutOutcomeSchema,
  providerRevoked: z.boolean(),
  refreshRevoked: z.boolean().optional(),
  revocationAttempted: z.boolean(),
  revocationEndpoint: z.string().optional(),
  revocationError: z.string().optional(),
  storage: z.string(),
  storageDetail: z.string(),
});

/** Token-free record of what a logout revoked and cleared. */
export type AuthLogoutReceipt = z.infer<typeof authLogoutReceiptSchema>;

/** Host capability for `auth.logout`, keeping credential I/O out of portable apps. */
export interface AuthLogoutHost {
  execute(ctx: TrailContext): Promise<Result<AuthLogoutReceipt, PermitError>>;
}

/**
 * The CLI supplies local credential clearing and issuer revocation through this port.
 *
 * @example
 * const mock = authLogoutHostResource.mock!();
 */
export const authLogoutHostResource = resource<AuthLogoutHost>(
  'auth.logout-host',
  {
    create: () =>
      Result.err(new PermitError('The CLI logout host is unavailable.')),
    description: 'Local credential revocation and storage cleanup',
    mock: () => ({
      execute: async () =>
        Result.ok({
          cleared: false,
          outcome: 'not_logged_in',
          providerRevoked: false,
          revocationAttempted: false,
          storage: 'memory',
          storageDetail: 'in-memory credentials mock',
        }),
    }),
  }
);
