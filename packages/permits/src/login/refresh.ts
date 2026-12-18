import { PermitError, Result } from '@ontrails/core';

import { storedCredentialExpiresAt } from '../auth-status.js';
import type {
  CredentialKey,
  CredentialsStore,
  StoredCredential,
} from '../credentials/types.js';
import { discoverLoginIssuer, requestLoginJson } from './protocol.js';
import type { LoginFetch } from './protocol.js';
import { storeLoginToken } from './token.js';

/** Refresh this long before `expiresAt` so a request never leaves with a dying token. */
export const DEFAULT_REFRESH_SKEW_MS = 60_000;

/** Options for {@link createStoredCredentialSource}. */
export interface StoredCredentialSourceOptions {
  /** The `credentials` resource's store. */
  readonly credentials: Pick<CredentialsStore, 'get' | 'set' | 'storage'>;
  /** Issuer, registered client and audience of the current profile. */
  readonly key: CredentialKey;
  /** Protected-resource URI sent with the refresh request, as at login. */
  readonly resource?: string | undefined;
  /** Command named in errors that need a fresh sign-in, e.g. `myapp auth login`. */
  readonly loginCommand?: string | undefined;
  readonly fetch?: LoginFetch | undefined;
  readonly now?: (() => number) | undefined;
  readonly refreshSkewMs?: number | undefined;
}

/**
 * Returns the access token to send, `undefined` when signed out, or a
 * `PermitError` when the stored credential can no longer be used.
 */
export type StoredCredentialSource = (
  abortSignal?: AbortSignal
) => Promise<Result<string | undefined, PermitError>>;

const signInAgain = (
  options: StoredCredentialSourceOptions,
  code: string,
  reason: string
): PermitError =>
  new PermitError(
    `${reason} Sign in again with \`${options.loginCommand ?? 'auth login'}\`.`,
    { context: { code } }
  );

// The recorded expiry, or the access token's JWT `exp` when the issuer sent
// no `expires_in`; an opaque token without either is treated as unexpiring.
const needsRefresh = (
  credential: StoredCredential,
  now: number,
  skew: number
): boolean => {
  const expiresAt = storedCredentialExpiresAt(credential);
  return expiresAt !== undefined && expiresAt - skew <= now;
};

const isExpired = (credential: StoredCredential, now: number): boolean => {
  const expiresAt = storedCredentialExpiresAt(credential);
  return expiresAt !== undefined && expiresAt <= now;
};

const refreshCredential = async (
  options: StoredCredentialSourceOptions,
  stored: StoredCredential & { readonly refreshToken: string },
  abortSignal: AbortSignal
): Promise<Result<string, PermitError>> => {
  const fetcher = options.fetch ?? globalThis.fetch;
  const { issuer } = options.key;
  const metadata = await discoverLoginIssuer(issuer, fetcher, abortSignal);
  if (
    metadata.grant_types_supported !== undefined &&
    !metadata.grant_types_supported.includes('refresh_token')
  ) {
    return Result.err(
      signInAgain(
        options,
        'refresh_unsupported',
        'The issuer does not offer token refresh and the credential is expiring.'
      )
    );
  }
  const response = await requestLoginJson(
    metadata.token_endpoint,
    fetcher,
    abortSignal,
    issuer,
    new URLSearchParams({
      client_id: options.key.clientId,
      grant_type: 'refresh_token',
      refresh_token: stored.refreshToken,
      ...(options.resource === undefined ? {} : { resource: options.resource }),
    })
  );
  let accessToken: string | undefined;
  let superseded: StoredCredential | null | undefined;
  // RFC 6749 §6: the issuer may keep the old refresh token. Preserve it
  // unless a rotated one arrives, so the next refresh still works.
  const persisted = await storeLoginToken({
    ...response,
    credentials: {
      set: async (key, value) => {
        // The store may have changed while the token request was in flight.
        // A logout must not be undone, and a credential another process
        // already refreshed must not be overwritten with this result.
        const latest = await options.credentials.get(key);
        if (latest === null || latest.refreshToken !== stored.refreshToken) {
          superseded = latest;
          return;
        }
        ({ accessToken } = value);
        await options.credentials.set(key, {
          ...value,
          refreshToken: value.refreshToken ?? stored.refreshToken,
        });
      },
      storage: options.credentials.storage,
    },
    key: options.key,
    now: options.now,
    requestedScopes: stored.scopes ?? [],
    status: response.status,
  });
  if (superseded === null) {
    return Result.err(
      signInAgain(
        options,
        'credential_missing',
        'The stored credential was removed.'
      )
    );
  }
  if (superseded !== undefined) {
    return Result.ok(superseded.accessToken);
  }
  if (persisted.isErr() || accessToken === undefined) {
    return Result.err(
      signInAgain(
        options,
        'refresh_failed',
        'The issuer did not refresh the stored credential.'
      )
    );
  }
  return Result.ok(accessToken);
};

const abortedError = (): PermitError =>
  new PermitError('The credential request was aborted.', {
    context: { code: 'credential_aborted' },
  });

const untilAborted = async (
  pending: Promise<Result<string, PermitError>>,
  abortSignal: AbortSignal
): Promise<Result<string, PermitError>> => {
  if (abortSignal.aborted) {
    return Result.err(abortedError());
  }
  const aborted = Promise.withResolvers<Result<string, PermitError>>();
  const onAbort = (): void => aborted.resolve(Result.err(abortedError()));
  abortSignal.addEventListener('abort', onAbort, { once: true });
  try {
    return await Promise.race([pending, aborted.promise]);
  } finally {
    abortSignal.removeEventListener('abort', onAbort);
  }
};

/**
 * Read the profile's stored credential for remote calls, refreshing it
 * through the issuer's token endpoint before it expires.
 *
 * Credentials are read by their exact issuer, client and audience key, so a
 * profile that switches issuers never forwards another issuer's token. No
 * stored credential is anonymous (`undefined`), not an error: public
 * operations keep working while signed out. Refreshes are single-flight per
 * source and not tied to any one caller's abort signal; a caller whose
 * signal aborts stops waiting with a `PermitError`. A refresh that fails while the current token is still valid falls
 * back to that token; once it has expired the caller gets a `PermitError`
 * naming the login command.
 *
 * @example
 * ```ts
 * import { createStoredCredentialSource } from '@ontrails/permits';
 *
 * const credential = createStoredCredentialSource({
 *   credentials,
 *   key: { audience, clientId, issuer },
 *   loginCommand: 'myapp auth login',
 * });
 * const token = await credential();
 * ```
 */
export const createStoredCredentialSource = (
  options: StoredCredentialSourceOptions
): StoredCredentialSource => {
  const now = options.now ?? Date.now;
  const skew = options.refreshSkewMs ?? DEFAULT_REFRESH_SKEW_MS;
  let inflight: Promise<Result<string, PermitError>> | undefined;

  // Read the credential again inside the shared flight: a caller whose read
  // finished before an earlier refresh stored a rotated refresh token must
  // not replay the old one.
  const refreshLatest = async (): Promise<Result<string, PermitError>> => {
    const current = await options.credentials.get(options.key);
    if (current === null) {
      return Result.err(
        signInAgain(
          options,
          'credential_missing',
          'The stored credential was removed.'
        )
      );
    }
    if (!needsRefresh(current, now(), skew)) {
      return Result.ok(current.accessToken);
    }
    const { refreshToken } = current;
    if (refreshToken === undefined) {
      return Result.err(
        signInAgain(
          options,
          'credential_expired',
          'The stored credential has expired and cannot be refreshed.'
        )
      );
    }
    return await refreshCredential(
      options,
      { ...current, refreshToken },
      new AbortController().signal
    );
  };

  // The shared refresh belongs to no single caller: one caller aborting must
  // not fail the others waiting on it, so each caller stops waiting on its
  // own signal instead.
  const refreshOnce = (
    abortSignal: AbortSignal
  ): Promise<Result<string, PermitError>> => {
    inflight ??= (async () => {
      try {
        return await refreshLatest();
      } catch (error) {
        return Result.err(
          error instanceof PermitError
            ? error
            : signInAgain(
                options,
                'refresh_failed',
                'Refreshing the stored credential failed.'
              )
        );
      } finally {
        inflight = undefined;
      }
    })();
    return untilAborted(inflight, abortSignal);
  };

  return async (abortSignal = new AbortController().signal) => {
    let stored: StoredCredential | null;
    try {
      stored = await options.credentials.get(options.key);
    } catch (error) {
      return Result.err(
        error instanceof PermitError
          ? error
          : new PermitError('Unable to read the stored credential.', {
              context: { code: 'credential_read_failed' },
            })
      );
    }
    if (stored === null) {
      return Result.ok();
    }
    const at = now();
    if (!needsRefresh(stored, at, skew)) {
      return Result.ok(stored.accessToken);
    }
    if (stored.refreshToken === undefined) {
      return isExpired(stored, at)
        ? Result.err(
            signInAgain(
              options,
              'credential_expired',
              'The stored credential has expired and cannot be refreshed.'
            )
          )
        : Result.ok(stored.accessToken);
    }
    const refreshed = await refreshOnce(abortSignal);
    if (
      refreshed.isOk() ||
      refreshed.error.context?.['code'] === 'credential_missing'
    ) {
      return refreshed;
    }
    // Fall back to a still-valid token, but only the one the store holds now:
    // a logout or another process's refresh during this one must win.
    let latest: StoredCredential | null;
    try {
      latest = await options.credentials.get(options.key);
    } catch {
      return refreshed;
    }
    if (latest === null) {
      return Result.err(
        signInAgain(
          options,
          'credential_missing',
          'The stored credential was removed.'
        )
      );
    }
    return isExpired(latest, now()) ? refreshed : Result.ok(latest.accessToken);
  };
};
