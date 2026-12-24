import { PermitError, Result } from '@ontrails/core';

import type { AuthResourceConfig } from '../auth-resource.js';
import { selectLoginFlow } from './flow.js';
import type { LoginTerminal } from './flow.js';
import { listenForLoginCode } from './loopback.js';
import { discoverLoginIssuer, requestLoginJson } from './protocol.js';
import type { LoginFetch } from './protocol.js';
import { storeLoginToken } from './token.js';
import type { LoginCredentialWriter, LoginReceipt } from './token.js';
export type { LoginCredentialWriter, LoginReceipt } from './token.js';

/** Options for `loginWithBrowser`, including how to open the browser. */
export interface BrowserLoginOptions {
  /** The same resolved configuration used by the app's auth resource. */
  readonly auth: AuthResourceConfig;
  readonly credentials: LoginCredentialWriter;
  readonly fetch?: LoginFetch;
  readonly openBrowser: (authorizationUrl: URL) => Promise<void>;
  readonly abortSignal?: AbortSignal;
  readonly terminal: LoginTerminal;
}

const randomSecret = (): string =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');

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
