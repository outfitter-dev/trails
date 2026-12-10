import type { PermitError } from '@ontrails/core';
import { z } from 'zod';

/** A credential belongs to exactly one issuer, registered client and resource. */
export const credentialKeySchema = z
  .object({
    audience: z.string().min(1),
    clientId: z.string().min(1),
    issuer: z.url(),
  })
  .strict()
  .readonly();

/** The supported OAuth bearer credential persisted by the CLI. */
export const storedCredentialSchema = z
  .object({
    accessToken: z.string().min(1),
    expiresAt: z.number().finite().nonnegative().optional(),
    refreshToken: z.string().min(1).optional(),
    scopes: z.array(z.string()).readonly().optional(),
    tokenType: z.literal('Bearer'),
  })
  .strict()
  .readonly();

/** Trusted issuer, registered client and target audience for a stored token. */
export type CredentialKey = z.infer<typeof credentialKeySchema>;
/** OAuth token fields. Expiration uses Unix milliseconds, as Permit does. */
export type StoredCredential = z.infer<typeof storedCredentialSchema>;

/** Infrastructure methods reject with sanitized PermitError failures. */
export interface CredentialsStore {
  /** A native write succeeded but its obsolete file credential could not be cleared. */
  readonly cleanupError?: PermitError | undefined;
  /** Active adapter; system stores switch to file only when unavailable. */
  readonly storage: string;
  get(key: CredentialKey): Promise<StoredCredential | null>;
  set(key: CredentialKey, credential: StoredCredential): Promise<void>;
  /** Resolves only when both native and fallback credentials are cleared. */
  delete(key: CredentialKey): Promise<void>;
  /**
   * Read every credential copy slated for removal (native plus fallback, when
   * present) without weakening normal `get(key)` read isolation.
   */
  readonly readForDelete?:
    | ((key: CredentialKey) => Promise<readonly StoredCredential[]>)
    | undefined;
}
