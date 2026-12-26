import { PermitError, Result, isPlainObject } from '@ontrails/core';
import { z } from 'zod';

import type { AuthLogoutOutcome, AuthLogoutReceipt } from '../auth-logout.js';
import type { AuthResourceConfig } from '../auth-resource.js';
import { describeCredentialStorage } from '../auth-storage.js';
import type {
  CredentialKey,
  CredentialsStore,
  StoredCredential,
} from '../credentials/types.js';
import {
  fetchIssuerMetadataDocument,
  loginEndpoint,
  requestLoginResponse,
} from './protocol.js';
import type { LoginFetch } from './protocol.js';

/** Narrow credential store contract required by `logout`. */
export type LogoutCredentialStore = Pick<
  CredentialsStore,
  'cleanupError' | 'delete' | 'get' | 'readForDelete' | 'storage'
>;

/**
 * Options for `logout`: the auth configuration and the credential store to
 * clear.
 */
export interface LogoutOptions {
  readonly abortSignal?: AbortSignal | undefined;
  readonly auth: AuthResourceConfig;
  readonly credentials: LogoutCredentialStore;
  readonly fetch?: LoginFetch | undefined;
}

const revocationMetadataSchema = z.object({
  issuer: z.string(),
  revocation_endpoint: z.unknown().optional(),
  revocation_endpoint_auth_methods_supported: z.unknown().optional(),
});

interface TokenRevocationState {
  readonly attempted: boolean;
  readonly ok: boolean;
  readonly reason?: string | undefined;
  readonly unsupportedTokenType?: boolean | undefined;
}

interface ProviderRevocationOutcome {
  readonly accessRevoked?: boolean | undefined;
  readonly outcome: Exclude<AuthLogoutOutcome, 'not_logged_in'>;
  readonly providerRevoked: boolean;
  readonly refreshRevoked?: boolean | undefined;
  readonly revocationAttempted: boolean;
  readonly revocationEndpoint?: string | undefined;
  readonly revocationError?: string | undefined;
}

class LogoutCancelledError extends Error {
  constructor() {
    super('Logout was cancelled.');
  }
}

const supportsPublicRevocation = (methods: unknown): boolean => {
  if (methods === undefined || methods === null) {
    return true;
  }
  if (!Array.isArray(methods)) {
    return false;
  }
  return methods.some((method) => method === 'none');
};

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

const revokeTokenGroup = async ({
  abortSignal,
  clientId,
  endpoint,
  fetcher,
  hint,
  issuer,
  tokens,
}: {
  readonly abortSignal: AbortSignal;
  readonly clientId: string;
  readonly endpoint: string;
  readonly fetcher: LoginFetch;
  readonly hint: 'access_token' | 'refresh_token';
  readonly issuer: string;
  readonly tokens: readonly string[];
}): Promise<TokenRevocationState> => {
  if (tokens.length === 0) {
    return { attempted: false, ok: true };
  }
  for (const token of tokens) {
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
        issuer,
        body
      );
      if (!response.ok) {
        if (await isUnsupportedTokenTypeResponse(response)) {
          return {
            attempted: true,
            ok: false,
            reason:
              hint === 'access_token'
                ? 'The issuer does not support access-token revocation.'
                : 'The issuer rejected token revocation.',
            unsupportedTokenType: true,
          };
        }
        return {
          attempted: true,
          ok: false,
          reason: 'The issuer rejected token revocation.',
        };
      }
    } catch (error) {
      if (abortSignal.aborted) {
        throw new LogoutCancelledError();
      }
      const isTimeout =
        error instanceof PermitError &&
        isPlainObject(error.context) &&
        error.context['code'] === 'issuer_request_timeout';
      return {
        attempted: true,
        ok: false,
        reason: isTimeout
          ? 'The issuer revocation request timed out.'
          : 'The issuer revocation request failed.',
      };
    }
  }
  return { attempted: true, ok: true };
};

const discoverRevocationEndpoint = async (
  issuer: string,
  fetcher: LoginFetch,
  abortSignal: AbortSignal
): Promise<{ readonly endpoint: string } | ProviderRevocationOutcome> => {
  let response: { readonly body: unknown; readonly status: number };
  try {
    response = await fetchIssuerMetadataDocument(issuer, fetcher, abortSignal);
  } catch {
    if (abortSignal.aborted) {
      throw new LogoutCancelledError();
    }
    return {
      outcome: 'local_only',
      providerRevoked: false,
      revocationAttempted: false,
      revocationError:
        'The OAuth server request failed while checking logout revocation metadata.',
    };
  }

  const parsed = revocationMetadataSchema.safeParse(response.body);
  if (
    response.status !== 200 ||
    !parsed.success ||
    parsed.data.issuer !== issuer
  ) {
    return {
      outcome: 'local_only',
      providerRevoked: false,
      revocationAttempted: false,
      revocationError:
        'OAuth discovery did not return valid metadata for the configured issuer.',
    };
  }

  const rawEndpoint = parsed.data.revocation_endpoint;
  if (rawEndpoint === undefined || rawEndpoint === null) {
    return {
      outcome: 'local_only',
      providerRevoked: false,
      revocationAttempted: false,
    };
  }
  if (typeof rawEndpoint !== 'string' || rawEndpoint.length === 0) {
    return {
      outcome: 'local_only',
      providerRevoked: false,
      revocationAttempted: false,
      revocationError: 'The issuer revocation endpoint metadata is invalid.',
    };
  }

  try {
    loginEndpoint(rawEndpoint, issuer);
  } catch {
    return {
      outcome: 'local_only',
      providerRevoked: false,
      revocationAttempted: false,
      revocationError: 'The issuer revocation endpoint is invalid.',
    };
  }

  if (
    !supportsPublicRevocation(
      parsed.data.revocation_endpoint_auth_methods_supported
    )
  ) {
    return {
      outcome: 'local_only',
      providerRevoked: false,
      revocationAttempted: false,
      revocationEndpoint: rawEndpoint,
      revocationError:
        'The issuer revocation endpoint requires client authentication.',
    };
  }

  return { endpoint: rawEndpoint };
};

const collectUniqueTokens = (
  credentialsList: readonly StoredCredential[]
): {
  readonly accessTokens: readonly string[];
  readonly refreshTokens: readonly string[];
} => {
  const refreshTokens: string[] = [];
  const seenRefresh = new Set<string>();
  const accessTokens: string[] = [];
  const seenAccess = new Set<string>();

  for (const stored of credentialsList) {
    if (stored.refreshToken && !seenRefresh.has(stored.refreshToken)) {
      seenRefresh.add(stored.refreshToken);
      refreshTokens.push(stored.refreshToken);
    }
  }
  for (const stored of credentialsList) {
    if (
      stored.accessToken &&
      !seenRefresh.has(stored.accessToken) &&
      !seenAccess.has(stored.accessToken)
    ) {
      seenAccess.add(stored.accessToken);
      accessTokens.push(stored.accessToken);
    }
  }
  return { accessTokens, refreshTokens };
};

const buildRevocationOutcome = ({
  accessState,
  endpoint,
  hasAccess,
  hasRefresh,
  refreshState,
}: {
  readonly accessState: TokenRevocationState;
  readonly endpoint: string;
  readonly hasAccess: boolean;
  readonly hasRefresh: boolean;
  readonly refreshState: TokenRevocationState;
}): ProviderRevocationOutcome => {
  const refreshFlag = hasRefresh ? { refreshRevoked: refreshState.ok } : {};
  const accessFlag = hasAccess ? { accessRevoked: accessState.ok } : {};

  if (refreshState.ok && accessState.ok) {
    return {
      ...accessFlag,
      ...refreshFlag,
      outcome: 'revoked',
      providerRevoked: true,
      revocationAttempted: true,
      revocationEndpoint: endpoint,
    };
  }

  if (hasRefresh && refreshState.ok && hasAccess && !accessState.ok) {
    return {
      ...accessFlag,
      ...refreshFlag,
      outcome: 'partial',
      providerRevoked: false,
      revocationAttempted: true,
      revocationEndpoint: endpoint,
      revocationError: accessState.unsupportedTokenType
        ? 'Refresh token revoked at provider, but the issuer does not support access-token revocation; local credentials were cleared.'
        : 'Refresh token revoked at provider, but access token revocation did not succeed; local credentials were cleared.',
    };
  }

  if (hasAccess && accessState.ok && hasRefresh && !refreshState.ok) {
    return {
      ...accessFlag,
      ...refreshFlag,
      outcome: 'partial',
      providerRevoked: false,
      revocationAttempted: true,
      revocationEndpoint: endpoint,
      revocationError: `Access token revoked at provider, but refresh token revocation did not succeed (${refreshState.reason ?? 'The issuer rejected token revocation.'}); local credentials were cleared.`,
    };
  }

  return {
    ...accessFlag,
    ...refreshFlag,
    outcome: 'local_only',
    providerRevoked: false,
    revocationAttempted: refreshState.attempted || accessState.attempted,
    revocationEndpoint: endpoint,
    revocationError:
      refreshState.reason ??
      accessState.reason ??
      'The issuer rejected token revocation.',
  };
};

const revokeStoredTokensAtProvider = async ({
  abortSignal,
  clientId,
  credentialsList,
  fetcher,
  issuer,
}: {
  readonly abortSignal: AbortSignal;
  readonly clientId: string;
  readonly credentialsList: readonly StoredCredential[];
  readonly fetcher: LoginFetch;
  readonly issuer: string;
}): Promise<ProviderRevocationOutcome> => {
  const discovered = await discoverRevocationEndpoint(
    issuer,
    fetcher,
    abortSignal
  );
  if (!('endpoint' in discovered)) {
    return discovered;
  }

  const { accessTokens, refreshTokens } = collectUniqueTokens(credentialsList);
  if (refreshTokens.length === 0 && accessTokens.length === 0) {
    return {
      outcome: 'local_only',
      providerRevoked: false,
      revocationAttempted: false,
      revocationEndpoint: discovered.endpoint,
    };
  }

  const refreshState = await revokeTokenGroup({
    abortSignal,
    clientId,
    endpoint: discovered.endpoint,
    fetcher,
    hint: 'refresh_token',
    issuer,
    tokens: refreshTokens,
  });
  const accessState = await revokeTokenGroup({
    abortSignal,
    clientId,
    endpoint: discovered.endpoint,
    fetcher,
    hint: 'access_token',
    issuer,
    tokens: accessTokens,
  });

  return buildRevocationOutcome({
    accessState,
    endpoint: discovered.endpoint,
    hasAccess: accessTokens.length > 0,
    hasRefresh: refreshTokens.length > 0,
    refreshState,
  });
};

const readCredentialsForLogout = async (
  credentials: LogoutCredentialStore,
  key: CredentialKey
): Promise<Result<readonly StoredCredential[], PermitError>> => {
  try {
    if (credentials.readForDelete !== undefined) {
      return Result.ok(await credentials.readForDelete(key));
    }
    const stored = await credentials.get(key);
    return Result.ok(stored === null ? [] : [stored]);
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

const buildClearedLogoutReceipt = (
  credentials: LogoutCredentialStore,
  revocation: ProviderRevocationOutcome
): AuthLogoutReceipt => ({
  ...(revocation.accessRevoked === undefined
    ? {}
    : { accessRevoked: revocation.accessRevoked }),
  ...(credentials.cleanupError === undefined
    ? {}
    : { cleanupWarning: credentials.cleanupError.message }),
  cleared: true,
  outcome: revocation.outcome,
  providerRevoked: revocation.providerRevoked,
  ...(revocation.refreshRevoked === undefined
    ? {}
    : { refreshRevoked: revocation.refreshRevoked }),
  revocationAttempted: revocation.revocationAttempted,
  ...(revocation.revocationEndpoint === undefined
    ? {}
    : { revocationEndpoint: revocation.revocationEndpoint }),
  ...(revocation.revocationError === undefined
    ? {}
    : { revocationError: revocation.revocationError }),
  storage: credentials.storage,
  storageDetail: describeCredentialStorage(credentials.storage),
});

const tryRevokeAtProvider = async ({
  abortSignal,
  clientId,
  credentialsList,
  fetcher,
  issuer,
}: {
  readonly abortSignal: AbortSignal;
  readonly clientId: string;
  readonly credentialsList: readonly StoredCredential[];
  readonly fetcher: LoginFetch;
  readonly issuer: string;
}): Promise<Result<ProviderRevocationOutcome, PermitError>> => {
  try {
    return Result.ok(
      await revokeStoredTokensAtProvider({
        abortSignal,
        clientId,
        credentialsList,
        fetcher,
        issuer,
      })
    );
  } catch (error) {
    if (error instanceof LogoutCancelledError) {
      return Result.err(
        new PermitError(error.message, {
          context: { code: 'logout_cancelled' },
        })
      );
    }
    return Result.ok({
      outcome: 'local_only',
      providerRevoked: false,
      revocationAttempted: false,
      revocationError: 'Provider revocation could not complete.',
    });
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

  const storedResult = await readCredentialsForLogout(options.credentials, key);
  if (storedResult.isErr()) {
    return storedResult;
  }
  const credentialsList = storedResult.value;

  if (credentialsList.length === 0) {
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

  const revocation = await tryRevokeAtProvider({
    abortSignal,
    clientId: auth.login.clientId,
    credentialsList,
    fetcher: options.fetch ?? globalThis.fetch,
    issuer: auth.issuer,
  });
  if (revocation.isErr()) {
    return revocation;
  }

  const deleted = await clearStoredCredential(options.credentials, key);
  if (deleted.isErr()) {
    return deleted;
  }

  return Result.ok(
    buildClearedLogoutReceipt(options.credentials, revocation.value)
  );
};
