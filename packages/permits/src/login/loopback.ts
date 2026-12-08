import { once } from 'node:events';
import { createServer } from 'node:http';

import { PermitError } from '@ontrails/core';

export interface LoginCallback {
  readonly redirectUri: string;
  readonly code: Promise<string>;
  close(): Promise<void>;
}

/** Bind only the registered loopback address and release the listener on every exit. */
export const listenForLoginCode = async ({
  issuer,
  redirectUri,
  requireIssuer,
  abortSignal,
  state,
}: {
  readonly issuer: string;
  readonly redirectUri: string;
  readonly requireIssuer: boolean;
  readonly abortSignal: AbortSignal;
  readonly state: string;
}): Promise<LoginCallback> => {
  const registered = new URL(redirectUri);
  const {
    promise: code,
    reject: rejectCode,
    resolve: resolveCode,
  } = Promise.withResolvers<string>();
  // The browser can fail before the caller starts awaiting the callback.
  // oxlint-disable-next-line eslint-plugin-promise/prefer-await-to-then -- attach rejection handling before the caller can await the callback
  void code.catch(() => null);
  const server = createServer((request, response) => {
    let callback: URL;
    try {
      callback = new URL(request.url ?? '/', registered);
    } catch {
      response.writeHead(400).end('Invalid callback URL');
      return;
    }
    if (request.method !== 'GET' || callback.pathname !== registered.pathname) {
      response.writeHead(404).end('Not found');
      return;
    }
    const receivedIssuer = callback.searchParams.get('iss');
    if (
      callback.searchParams.get('state') !== state ||
      (receivedIssuer !== null && receivedIssuer !== issuer) ||
      (requireIssuer && receivedIssuer === null)
    ) {
      response
        .writeHead(400, { 'cache-control': 'no-store' })
        .end('Login callback rejected');
      rejectCode(
        new PermitError(
          'The login callback did not match this authorization request.',
          { context: { code: 'callback_mismatch' } }
        )
      );
      return;
    }
    const receivedCode = callback.searchParams.get('code');
    if (!receivedCode || callback.searchParams.has('error')) {
      response
        .writeHead(400, { 'cache-control': 'no-store' })
        .end('Login was not completed');
      rejectCode(
        new PermitError('Authorization was denied or did not return a code.', {
          context: { code: 'authorization_denied' },
        })
      );
      return;
    }
    response
      .writeHead(200, {
        'cache-control': 'no-store',
        'content-type': 'text/plain; charset=utf-8',
      })
      .end(
        'Authorization received. Return to the terminal to check the login result.'
      );
    resolveCode(receivedCode);
  });
  const abort = () => {
    rejectCode(
      new PermitError('Login was cancelled or timed out.', {
        context: { code: 'login_cancelled' },
      })
    );
    server.closeAllConnections();
    server.close();
  };
  abortSignal.addEventListener('abort', abort, { once: true });
  try {
    abortSignal.throwIfAborted();
    const listening = once(server, 'listening');
    // Native public clients permit dynamic loopback ports (RFC 8252 section 7.3).
    server.listen(
      0,
      registered.hostname === '[::1]' ? '::1' : registered.hostname
    );
    await listening;
  } catch {
    abortSignal.removeEventListener('abort', abort);
    server.close();
    throw new PermitError('Unable to listen for the native login callback.', {
      context: { code: 'loopback_unavailable' },
    });
  }
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new PermitError(
      'The login callback listener has no network address.',
      { context: { code: 'loopback_unavailable' } }
    );
  }
  registered.port = String(address.port);
  return {
    close: async () => {
      abortSignal.removeEventListener('abort', abort);
      if (!server.listening) {
        return;
      }
      const closed = once(server, 'close');
      server.closeAllConnections();
      server.close();
      await closed;
    },
    code,
    redirectUri: registered.href,
  };
};
