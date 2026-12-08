import { PermitError, Result } from '@ontrails/core';
import { z } from 'zod';

import type { AuthResourceConfig } from '../auth-resource.js';
import { selectLoginFlow } from './flow.js';
import type { LoginTerminal } from './flow.js';
import { listenForLoginCode } from './loopback.js';
import { discoverLoginIssuer, requestLoginJson } from './protocol.js';
import type { LoginFetch } from './protocol.js';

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

export interface BrowserLoginOptions {
  /** The same resolved configuration used by the app's auth resource. */
  readonly auth: AuthResourceConfig;
  readonly credentials: LoginCredentialWriter;
  readonly fetch?: LoginFetch;
  readonly openBrowser: (authorizationUrl: URL) => Promise<void>;
  readonly abortSignal?: AbortSignal;
  readonly terminal: LoginTerminal;
}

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

const randomSecret = (): string =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');

const storeLoginToken = async ({
  body,
  credentials,
  key,
  requestedScopes,
  status,
}: {
  readonly body: unknown;
  readonly credentials: LoginCredentialWriter;
  readonly key: Parameters<LoginCredentialWriter['set']>[0];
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
      : Date.now() + token.expires_in * 1000;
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

/**
 * Complete a public native client's S256 loopback sign-in and persist its token.
 * The CLI host supplies browser opening explicitly. This runtime does not add
 * auth trails to a graph; CLI-only derivation remains a separate integration.
 */
export const loginWithBrowser = async ({
  auth,
  credentials,
  fetch: fetcher = globalThis.fetch,
  openBrowser,
  abortSignal: callerAbortSignal,
  terminal,
}: BrowserLoginOptions): Promise<Result<LoginReceipt, PermitError>> => {
  if (auth.adapter !== 'jwt' || !auth.issuer || !auth.audience || !auth.login) {
    return Result.err(
      new PermitError(
        'Configure the auth resource with an issuer, audience and public native login client.',
        { context: { code: 'login_not_configured' } }
      )
    );
  }
  if (!terminal.interactive) {
    return Result.err(
      new PermitError(
        'Browser login requires an interactive terminal with a usable browser and loopback callback.',
        { context: { code: 'browser_login_unavailable' } }
      )
    );
  }
  const abortSignal = callerAbortSignal
    ? AbortSignal.any([callerAbortSignal, AbortSignal.timeout(300_000)])
    : AbortSignal.timeout(300_000);
  try {
    abortSignal.throwIfAborted();
    const issuer = await discoverLoginIssuer(auth.issuer, fetcher, abortSignal);
    const selected = selectLoginFlow({ auth, issuer, terminal });
    if (selected.isErr()) {
      return selected;
    }
    if (
      selected.value.flow !== 'authorization_code' ||
      !issuer.authorization_endpoint
    ) {
      return Result.err(
        new PermitError('This request cannot use browser loopback login.', {
          context: { code: 'browser_login_unavailable' },
        })
      );
    }
    const state = randomSecret();
    const verifier = randomSecret();
    const challenge = Buffer.from(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
    ).toString('base64url');
    const callback = await listenForLoginCode({
      abortSignal,
      issuer: auth.issuer,
      redirectUris: selected.value.redirectUris,
      requireIssuer:
        issuer.authorization_response_iss_parameter_supported === true,
      state,
    });
    try {
      const url = new URL(issuer.authorization_endpoint);
      url.searchParams.set('client_id', auth.login.clientId);
      url.searchParams.set('code_challenge', challenge);
      url.searchParams.set('code_challenge_method', 'S256');
      url.searchParams.set('redirect_uri', callback.redirectUri);
      url.searchParams.set('resource', auth.login.resource);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('state', state);
      if (auth.login.scopes.length > 0) {
        url.searchParams.set('scope', auth.login.scopes.join(' '));
      }
      const opening = (async () => {
        try {
          await openBrowser(url);
        } catch {
          throw new PermitError('Unable to open the browser for login.', {
            context: { code: 'browser_open_failed' },
          });
        }
      })();
      // Cancellation rejects callback.code even when the host's browser opener hangs.
      await Promise.race([
        opening,
        (async () => {
          await callback.code;
        })(),
      ]);
      const code = await callback.code;
      const response = await requestLoginJson(
        issuer.token_endpoint,
        fetcher,
        abortSignal,
        auth.issuer,
        new URLSearchParams({
          client_id: auth.login.clientId,
          code,
          code_verifier: verifier,
          grant_type: 'authorization_code',
          redirect_uri: callback.redirectUri,
          resource: auth.login.resource,
        })
      );
      return await storeLoginToken({
        ...response,
        credentials,
        key: {
          audience: auth.audience,
          clientId: auth.login.clientId,
          issuer: auth.issuer,
        },
        requestedScopes: auth.login.scopes,
      });
    } finally {
      await callback.close();
    }
  } catch (error) {
    // Provider bodies, browser failures, and store errors can carry credentials.
    return Result.err(
      error instanceof PermitError
        ? error
        : new PermitError(
            'Browser login failed. Check the issuer, client registration and credential store, then retry.',
            {
              context: {
                code: abortSignal.aborted
                  ? 'login_cancelled'
                  : 'browser_login_failed',
              },
            }
          )
    );
  }
};
