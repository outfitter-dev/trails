import { PermitError } from '@ontrails/core';
import { z } from 'zod';

import type { LoginIssuerMetadata } from './flow.js';

export type LoginFetch = typeof globalThis.fetch;

const metadataSchema = z.object({
  authorization_endpoint: z.string().optional(),
  authorization_response_iss_parameter_supported: z.boolean().optional(),
  code_challenge_methods_supported: z.array(z.string()).optional(),
  device_authorization_endpoint: z.string().optional(),
  grant_types_supported: z.array(z.string()).optional(),
  issuer: z.string(),
  response_types_supported: z.array(z.string()).optional(),
  token_endpoint: z.string(),
  token_endpoint_auth_methods_supported: z.array(z.string()).optional(),
});

/** OAuth endpoints permit cleartext only for an explicitly configured loopback issuer. */
export const loginEndpoint = (
  value: string,
  trustedIssuer: string,
  issuer = false
): URL => {
  let url: URL;
  let configured: URL;
  try {
    url = new URL(value);
    configured = new URL(trustedIssuer);
  } catch {
    throw new PermitError('The configured OAuth endpoint is invalid.', {
      context: { code: 'invalid_endpoint' },
    });
  }
  const loopback =
    url.origin === configured.origin &&
    configured.protocol === 'http:' &&
    (configured.hostname === '127.0.0.1' ||
      configured.hostname === '[::1]' ||
      configured.hostname === 'localhost');
  if (
    (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.hash ||
    (issuer && url.search)
  ) {
    throw new PermitError(
      'OAuth endpoints require HTTPS, except on loopback, without credentials or fragments.',
      { context: { code: 'invalid_endpoint' } }
    );
  }
  return url;
};

/** Native fetch implementations expose connection timeouts through different causes. */
export const isLoginRequestTimeout = (
  error: unknown,
  timeoutSignal?: AbortSignal
): boolean => {
  if (timeoutSignal?.aborted) {
    return true;
  }
  if (!(error instanceof Error)) {
    return false;
  }
  const code = 'code' in error ? error.code : undefined;
  const { cause } = error;
  const causeCode =
    cause !== null && typeof cause === 'object' && 'code' in cause
      ? cause.code
      : undefined;
  return (
    error.name === 'TimeoutError' ||
    code === 'ETIMEDOUT' ||
    code === 'UND_ERR_CONNECT_TIMEOUT' ||
    causeCode === 'ETIMEDOUT' ||
    causeCode === 'UND_ERR_CONNECT_TIMEOUT'
  );
};

export const requestLoginResponse = async (
  endpoint: string,
  fetcher: LoginFetch,
  abortSignal: AbortSignal,
  trustedIssuer: string,
  body?: URLSearchParams
): Promise<{
  readonly response: Response;
  readonly timeoutSignal: AbortSignal;
}> => {
  const timeout = AbortSignal.timeout(15_000);
  try {
    const response = await fetcher(loginEndpoint(endpoint, trustedIssuer), {
      ...(body === undefined ? {} : { body }),
      headers: body
        ? {
            accept: 'application/json',
            'content-type': 'application/x-www-form-urlencoded',
          }
        : { accept: 'application/json' },
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.any([abortSignal, timeout]),
    });
    return { response, timeoutSignal: timeout };
  } catch (error) {
    const timedOut =
      !abortSignal.aborted && isLoginRequestTimeout(error, timeout);
    throw new PermitError(
      'The OAuth server request failed. Check the issuer connection and retry auth login.',
      {
        context: {
          code: timedOut ? 'issuer_request_timeout' : 'issuer_request_failed',
        },
      }
    );
  }
};

export const requestLoginJson = async (
  endpoint: string,
  fetcher: LoginFetch,
  abortSignal: AbortSignal,
  trustedIssuer: string,
  body?: URLSearchParams
): Promise<{ readonly body: unknown; readonly status: number }> => {
  try {
    const { response } = await requestLoginResponse(
      endpoint,
      fetcher,
      abortSignal,
      trustedIssuer,
      body
    );
    return {
      body: response.ok ? await response.json() : null,
      status: response.status,
    };
  } catch {
    throw new PermitError(
      'The OAuth server request failed. Check the issuer connection and retry auth login.',
      {
        context: { code: 'issuer_request_failed' },
      }
    );
  }
};

export const fetchIssuerMetadataDocument = async (
  issuer: string,
  fetcher: LoginFetch,
  abortSignal: AbortSignal
): Promise<{ readonly body: unknown; readonly status: number }> => {
  const url = loginEndpoint(issuer, issuer, true);
  let response = await requestLoginJson(
    `${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`,
    fetcher,
    abortSignal,
    issuer
  );
  if (response.status === 404) {
    response = await requestLoginJson(
      `${url.origin}/.well-known/oauth-authorization-server${url.pathname.replace(/\/$/, '')}`,
      fetcher,
      abortSignal,
      issuer
    );
  }
  return response;
};

export const discoverLoginIssuer = async (
  issuer: string,
  fetcher: LoginFetch,
  abortSignal: AbortSignal
): Promise<LoginIssuerMetadata> => {
  const response = await fetchIssuerMetadataDocument(
    issuer,
    fetcher,
    abortSignal
  );
  const parsed = metadataSchema.safeParse(response.body);
  if (
    response.status !== 200 ||
    !parsed.success ||
    parsed.data.issuer !== issuer
  ) {
    throw new PermitError(
      'OAuth discovery did not return metadata for the configured issuer.',
      { context: { code: 'issuer_metadata_invalid' } }
    );
  }
  loginEndpoint(parsed.data.token_endpoint, issuer);
  if (parsed.data.authorization_endpoint) {
    loginEndpoint(parsed.data.authorization_endpoint, issuer);
  }
  if (parsed.data.device_authorization_endpoint) {
    loginEndpoint(parsed.data.device_authorization_endpoint, issuer);
  }
  return parsed.data;
};
