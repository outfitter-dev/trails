import { PermitError, Result } from '@ontrails/core';
import { z } from 'zod';

/** The credential resource supplies this write capability without exposing token values in results. */
export interface LoginCredentialWriter {
  readonly storage: string;
  set(
    key: {
      readonly audience: string;
      readonly clientId: string;
      readonly issuer: string;
    },
    value: {
      readonly accessToken: string;
      readonly expiresAt?: number;
      readonly refreshToken?: string;
      readonly scopes?: readonly string[];
      readonly tokenType: 'Bearer';
    }
  ): Promise<void>;
}

/** Token-free summary of a stored login credential. */
export interface LoginReceipt {
  readonly audience: string;
  readonly clientId: string;
  readonly expiresAt?: number;
  readonly issuer: string;
  readonly scopes: readonly string[];
  readonly storage: string;
}

const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive().optional(),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
  token_type: z.string().refine((value) => value.toLowerCase() === 'bearer'),
});

export const storeLoginToken = async ({
  body,
  credentials,
  key,
  now = Date.now,
  requestedScopes,
  status,
}: {
  readonly body: unknown;
  readonly credentials: LoginCredentialWriter;
  readonly key: Parameters<LoginCredentialWriter['set']>[0];
  /** Clock for `expiresAt`; callers with an injected clock pass the same one. */
  readonly now?: (() => number) | undefined;
  readonly requestedScopes: readonly string[];
  readonly status: number;
}): Promise<Result<LoginReceipt, PermitError>> => {
  const parsed = tokenSchema.safeParse(body);
  if (status !== 200 || !parsed.success) {
    return Result.err(
      new PermitError(
        'The issuer did not return a usable bearer credential. Check this client registration and retry auth login.',
        { context: { code: 'token_exchange_failed' } }
      )
    );
  }
  const token = parsed.data;
  const expiresAt =
    token.expires_in === undefined
      ? undefined
      : now() + token.expires_in * 1000;
  const scopes =
    token.scope === undefined
      ? requestedScopes
      : token.scope.split(/\s+/).filter(Boolean);

  try {
    await credentials.set(key, {
      accessToken: token.access_token,
      ...(expiresAt === undefined ? {} : { expiresAt }),
      ...(token.refresh_token === undefined
        ? {}
        : { refreshToken: token.refresh_token }),
      scopes,
      tokenType: 'Bearer',
    });
  } catch {
    throw new PermitError(
      'Unable to save the login credential. Check the credential store and retry.',
      { context: { code: 'credential_storage_failed' } }
    );
  }
  return Result.ok({
    ...key,
    ...(expiresAt === undefined ? {} : { expiresAt }),
    scopes,
    storage: credentials.storage,
  });
};
