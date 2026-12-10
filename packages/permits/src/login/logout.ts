import { PermitError, Result, isPlainObject } from '@ontrails/core';

import type { AuthLogoutReceipt } from '../auth-logout.js';
import type { AuthResourceConfig } from '../auth-resource.js';
import { describeCredentialStorage } from '../auth-storage.js';
import type {
  CredentialKey,
  CredentialsStore,
  StoredCredential,
} from '../credentials/types.js';
import type { LoginIssuerMetadata } from './flow.js';
import {
  discoverLoginIssuer,
  loginEndpoint,
  requestLoginResponse,
} from './protocol.js';
import type { LoginFetch } from './protocol.js';

/** Narrow credential store contract required by `logout`. */
export type LogoutCredentialStore = Pick<
  CredentialsStore,
  'cleanupError' | 'delete' | 'get' | 'storage'
>;

export interface LogoutOptions {
  readonly abortSignal?: AbortSignal | undefined;
  readonly auth: AuthResourceConfig;
  readonly credentials: LogoutCredentialStore;
  readonly fetch?: LoginFetch | undefined;
}

interface SingleRevocationOutcome {
  readonly ok: boolean;
  readonly reason?: string | undefined;
  readonly unsupportedTokenType?: boolean | undefined;
}

interface ProviderRevocationOutcome {
  readonly providerRevoked: boolean;
  readonly revocationAttempted: boolean;
  readonly revocationEndpoint?: string | undefined;
  readonly revocationError?: string | undefined;
}

class LogoutCancelledError extends Error {
  constructor() {
    super('Logout was cancelled.');
  }
}

const supportsPublicRevocation = (metadata: LoginIssuerMetadata): boolean =>
  metadata.revocation_endpoint_auth_methods_supported === undefined
    ? true
    : metadata.revocation_endpoint_auth_methods_supported.includes('none');

const isUnsupportedTokenTypeResponse = async (
  response: Response
): Promise<boolean> => {
  if (response.status !== 400) {
    return false;
  }
  try {
    const body: unknown = await response.json();
    return isPlainObject(body) && body['error'] === 'unsupported_token_type';
  } catch {
    return false;
  }
};

const revokeSingleToken = async ({
  abortSignal,
  clientId,
  endpoint,
  fetcher,
  hint,
  token,
  trustedIssuer,
}: {
  readonly abortSignal: AbortSignal;
  readonly clientId: string;
  readonly endpoint: string;
  readonly fetcher: LoginFetch;
  readonly hint: 'access_token' | 'refresh_token';
  readonly token: string;
  readonly trustedIssuer: string;
}): Promise<SingleRevocationOutcome> => {
  const body = new URLSearchParams({
    client_id: clientId,
    token,
    token_type_hint: hint,
  });
  try {
    const { response } = await requestLoginResponse(
      endpoint,
      fetcher,
      abortSignal,
      trustedIssuer,
      body
    );
    if (response.ok) {
      return { ok: true };
    }
    if (await isUnsupportedTokenTypeResponse(response)) {
      return { ok: false, unsupportedTokenType: true };
    }
    return {
      ok: false,
      reason: 'The issuer rejected token revocation.',
    };
  } catch (error) {
    if (abortSignal.aborted) {
      throw new LogoutCancelledError();
    }
    const isTimeout =
      error instanceof PermitError &&
      isPlainObject(error.context) &&
      error.context['code'] === 'issuer_request_timeout';
    return {
      ok: false,
      reason: isTimeout
        ? 'The issuer revocation request timed out.'
        : 'The issuer revocation request failed.',
    };
  }
};

const discoverRevocationEndpoint = async (
  issuer: string,
  fetcher: LoginFetch,
  abortSignal: AbortSignal
): Promise<
  | { readonly endpoint: string; readonly metadata: LoginIssuerMetadata }
  | ProviderRevocationOutcome
> => {
  let metadata: LoginIssuerMetadata;
  try {
    metadata = await discoverLoginIssuer(issuer, fetcher, abortSignal);
  } catch (error) {
    if (abortSignal.aborted) {
      throw new LogoutCancelledError();
    }
    return {
      providerRevoked: false,
      revocationAttempted: false,
      revocationError:
        error instanceof PermitError
          ? error.message
          : 'Could not discover issuer revocation metadata.',
    };
  }

  if (!metadata.revocation_endpoint) {
    return { providerRevoked: false, revocationAttempted: false };
  }

  try {
    loginEndpoint(metadata.revocation_endpoint, issuer);
  } catch {
    return {
      providerRevoked: false,
      revocationAttempted: false,
      revocationError: 'The issuer revocation endpoint is invalid.',
    };
  }

  if (!supportsPublicRevocation(metadata)) {
    return {
      providerRevoked: false,
      revocationAttempted: false,
      revocationEndpoint: metadata.revocation_endpoint,
      revocationError:
        'The issuer revocation endpoint requires client authentication.',
    };
  }

  return { endpoint: metadata.revocation_endpoint, metadata };
};

const revokeStoredTokensAtProvider = async ({
  abortSignal,
  clientId,
  fetcher,
  issuer,
  stored,
}: {
  readonly abortSignal: AbortSignal;
  readonly clientId: string;
  readonly fetcher: LoginFetch;
  readonly issuer: string;
  readonly stored: StoredCredential;
}): Promise<ProviderRevocationOutcome> => {
  const discovered = await discoverRevocationEndpoint(
    issuer,
    fetcher,
    abortSignal
  );
  if (!('endpoint' in discovered)) {
    return discovered;
  }

  const { endpoint } = discovered;
  const refreshOutcome = stored.refreshToken
    ? await revokeSingleToken({
        abortSignal,
        clientId,
        endpoint,
        fetcher,
        hint: 'refresh_token',
        token: stored.refreshToken,
        trustedIssuer: issuer,
      })
    : undefined;

  const accessToken =
    stored.accessToken && stored.accessToken !== stored.refreshToken
      ? stored.accessToken
      : undefined;
  const accessOutcome = accessToken
    ? await revokeSingleToken({
        abortSignal,
        clientId,
        endpoint,
        fetcher,
        hint: 'access_token',
        token: accessToken,
        trustedIssuer: issuer,
      })
    : undefined;

  if (refreshOutcome !== undefined) {
    const providerRevoked =
      refreshOutcome.ok &&
      (accessOutcome === undefined ||
        accessOutcome.ok ||
        Boolean(accessOutcome.unsupportedTokenType));
    const reason =
      refreshOutcome.reason ??
      (providerRevoked ? undefined : accessOutcome?.reason);
    return {
      providerRevoked,
      revocationAttempted: true,
      revocationEndpoint: endpoint,
      ...(reason === undefined ? {} : { revocationError: reason }),
    };
  }

  if (accessOutcome !== undefined) {
    const reason = accessOutcome.ok
      ? undefined
      : (accessOutcome.reason ?? 'The issuer rejected token revocation.');
    return {
      providerRevoked: accessOutcome.ok,
      revocationAttempted: true,
      revocationEndpoint: endpoint,
      ...(reason === undefined ? {} : { revocationError: reason }),
    };
  }

  return {
    providerRevoked: false,
    revocationAttempted: false,
    revocationEndpoint: endpoint,
  };
};

const readStoredCredential = async (
  credentials: LogoutCredentialStore,
  key: CredentialKey
): Promise<Result<StoredCredential | null, PermitError>> => {
  try {
    return Result.ok(await credentials.get(key));
  } catch (error) {
    if (error instanceof PermitError) {
      return Result.err(error);
    }
    return Result.err(
      new PermitError('Credential storage operation failed.', {
        context: { storage: credentials.storage },
      })
    );
  }
};

const clearStoredCredential = async (
  credentials: LogoutCredentialStore,
  key: CredentialKey
): Promise<Result<void, PermitError>> => {
  try {
    await credentials.delete(key);
    return Result.ok();
  } catch (error) {
    if (error instanceof PermitError) {
      return Result.err(error);
    }
    return Result.err(
      new PermitError('Credential deletion failed.', {
        context: { storage: credentials.storage },
      })
    );
  }
};

/**
 * Revoke stored OAuth tokens at the configured issuer when it advertises a
 * revocation endpoint, then clear the local credential store regardless.
 *
 * @example
 * const result = await logout({ auth, credentials });
 */
export const logout = async (
  options: LogoutOptions
): Promise<Result<AuthLogoutReceipt, PermitError>> => {
  const { auth } = options;
  if (
    auth.adapter !== 'jwt' ||
    !auth.issuer ||
    !auth.audience ||
    !auth.login?.clientId
  ) {
    return Result.err(
      new PermitError(
        'Configure the auth resource with an issuer, audience and public native login client.',
        { context: { code: 'login_not_configured' } }
      )
    );
  }

  const abortSignal = options.abortSignal ?? new AbortController().signal;
  if (abortSignal.aborted) {
    return Result.err(
      new PermitError('Logout was cancelled.', {
        context: { code: 'logout_cancelled' },
      })
    );
  }

  const key: CredentialKey = {
    audience: auth.audience,
    clientId: auth.login.clientId,
    issuer: auth.issuer,
  };

  const storedResult = await readStoredCredential(options.credentials, key);
  if (storedResult.isErr()) {
    return storedResult;
  }
  const stored = storedResult.value;

  if (stored === null) {
    const clearedEmpty = await clearStoredCredential(options.credentials, key);
    if (clearedEmpty.isErr()) {
      return clearedEmpty;
    }
    const { storage } = options.credentials;
    return Result.ok({
      ...(options.credentials.cleanupError === undefined
        ? {}
        : { cleanupWarning: options.credentials.cleanupError.message }),
      cleared: false,
      outcome: 'not_logged_in',
      providerRevoked: false,
      revocationAttempted: false,
      storage,
      storageDetail: describeCredentialStorage(storage),
    });
  }

  const fetcher = options.fetch ?? globalThis.fetch;
  let revocation: ProviderRevocationOutcome;
  try {
    revocation = await revokeStoredTokensAtProvider({
      abortSignal,
      clientId: auth.login.clientId,
      fetcher,
      issuer: auth.issuer,
      stored,
    });
  } catch (error) {
    if (error instanceof LogoutCancelledError) {
      return Result.err(
        new PermitError(error.message, {
          context: { code: 'logout_cancelled' },
        })
      );
    }
    revocation = {
      providerRevoked: false,
      revocationAttempted: false,
      revocationError: 'Provider revocation could not complete.',
    };
  }

  const deleted = await clearStoredCredential(options.credentials, key);
  if (deleted.isErr()) {
    return deleted;
  }

  const { storage } = options.credentials;
  return Result.ok({
    ...(options.credentials.cleanupError === undefined
      ? {}
      : { cleanupWarning: options.credentials.cleanupError.message }),
    cleared: true,
    outcome: revocation.providerRevoked ? 'revoked' : 'local_only',
    providerRevoked: revocation.providerRevoked,
    revocationAttempted: revocation.revocationAttempted,
    ...(revocation.revocationEndpoint === undefined
      ? {}
      : { revocationEndpoint: revocation.revocationEndpoint }),
    ...(revocation.revocationError === undefined
      ? {}
      : { revocationError: revocation.revocationError }),
    storage,
    storageDetail: describeCredentialStorage(storage),
  });
};
