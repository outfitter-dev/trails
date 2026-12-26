import { PermitError, Result } from '@ontrails/core';

import type { AuthResourceConfig } from '../auth-resource.js';

/** What the current terminal can do, used to choose a sign-in flow. */
export interface LoginTerminal {
  readonly canListenOnLoopback: boolean;
  readonly canOpenBrowser: boolean;
  readonly interactive: boolean;
}

/** Public metadata discovered from the configured issuer. */
export interface LoginIssuerMetadata {
  readonly authorization_endpoint?: string | undefined;
  readonly authorization_response_iss_parameter_supported?: boolean | undefined;
  readonly code_challenge_methods_supported?: readonly string[] | undefined;
  readonly device_authorization_endpoint?: string | undefined;
  readonly grant_types_supported?: readonly string[] | undefined;
  readonly issuer: string;
  readonly response_types_supported?: readonly string[] | undefined;
  readonly token_endpoint: string;
  readonly token_endpoint_auth_methods_supported?:
    | readonly string[]
    | undefined;
}

/**
 * Sign-in flow chosen by `selectLoginFlow`: browser redirect or device code.
 */
export type LoginFlow =
  | {
      readonly flow: 'authorization_code';
      readonly redirectUris: readonly string[];
    }
  | { readonly flow: 'device_code' };

/**
 * Auth configuration, issuer metadata and terminal facts for `selectLoginFlow`.
 */
export interface SelectLoginFlowOptions {
  readonly auth: AuthResourceConfig;
  readonly device?: boolean | undefined;
  readonly issuer: LoginIssuerMetadata;
  readonly terminal: LoginTerminal;
}

const responseParameters = new Set([
  'code',
  'state',
  'iss',
  'error',
  'error_description',
  'error_uri',
]);

const deviceGrant = 'urn:ietf:params:oauth:grant-type:device_code';

const deny = (code: string, message: string): Result<never, PermitError> =>
  Result.err(new PermitError(message, { context: { code } }));

/** Registered native redirects use loopback IPs; their port may vary per RFC 8252. */
export const isLoopbackRedirect = (value: string): boolean => {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'http:' &&
      (url.hostname === '127.0.0.1' || url.hostname === '[::1]') &&
      !url.username &&
      !url.password &&
      !value.includes('#') &&
      /^[\u0021\u0023-\u005B\u005D-\u007E]+$/u.test(value) &&
      [...url.searchParams.keys()].every(
        (name) => !responseParameters.has(name)
      )
    );
  } catch {
    return false;
  }
};

type LoginRegistration = NonNullable<
  Extract<AuthResourceConfig, { readonly adapter: 'jwt' }>['login']
>;

const selectDeviceFlow = (
  registration: LoginRegistration,
  issuer: LoginIssuerMetadata
): Result<LoginFlow, PermitError> => {
  const registeredDevice = registration.grantTypes.includes(deviceGrant);
  const issuerDevice =
    issuer.grant_types_supported?.includes(deviceGrant) &&
    Boolean(issuer.device_authorization_endpoint);
  if (!registeredDevice) {
    return deny(
      'client_grant_unavailable',
      'This client is not registered for device authorization. Register that grant or run auth login on a machine with a usable browser and loopback callback.'
    );
  }
  if (!issuerDevice) {
    return deny(
      'issuer_grant_unavailable',
      'The issuer does not advertise device authorization. Run auth login with a usable browser or configure a supported issuer.'
    );
  }
  return Result.ok({ flow: 'device_code' });
};

const selectBrowserFlow = (
  registration: LoginRegistration,
  issuer: LoginIssuerMetadata
): Result<LoginFlow, PermitError> => {
  const issuerGrants = issuer.grant_types_supported ?? ['authorization_code'];
  if (!registration.grantTypes.includes('authorization_code')) {
    return deny(
      'client_grant_unavailable',
      'This client is not registered for authorization code login. Register that grant or explicitly request auth login --device when supported.'
    );
  }
  if (
    !issuerGrants.includes('authorization_code') ||
    !issuer.authorization_endpoint ||
    !issuer.code_challenge_methods_supported?.includes('S256') ||
    (issuer.response_types_supported !== undefined &&
      !issuer.response_types_supported.includes('code'))
  ) {
    return deny(
      'issuer_grant_unavailable',
      'The issuer does not advertise authorization code login with S256 PKCE. Configure that flow or explicitly request auth login --device when supported.'
    );
  }
  const redirectUris = registration.redirectUris.filter(isLoopbackRedirect);
  if (redirectUris.length === 0) {
    return deny(
      'client_redirect_unavailable',
      'Register a native loopback IP redirect URI for this client, or explicitly request auth login --device when supported.'
    );
  }
  return Result.ok({ flow: 'authorization_code', redirectUris });
};

/**
 * Select using the issuer, the app's registered public native client, and this
 * invocation. Discovery alone cannot authorize a grant for a particular client.
 */
export const selectLoginFlow = ({
  auth,
  device = false,
  issuer,
  terminal,
}: SelectLoginFlowOptions): Result<LoginFlow, PermitError> => {
  if (auth.adapter !== 'jwt' || !auth.issuer || !auth.audience || !auth.login) {
    return deny(
      'login_not_configured',
      'Configure the auth resource with an issuer, audience and public native login client.'
    );
  }
  if (issuer.issuer !== auth.issuer) {
    return deny(
      'issuer_mismatch',
      'Discovered login metadata does not match the configured issuer.'
    );
  }
  if (!terminal.interactive) {
    return deny(
      'interactive_login_required',
      'Login requires a person. Supply a workload credential for unattended execution.'
    );
  }
  if (
    issuer.token_endpoint_auth_methods_supported !== undefined &&
    !issuer.token_endpoint_auth_methods_supported.includes('none')
  ) {
    return deny(
      'issuer_client_auth_unavailable',
      'The issuer advertises no public-client token authentication. Configure support for this public native client before auth login.'
    );
  }
  const usableBrowser = terminal.canOpenBrowser && terminal.canListenOnLoopback;
  if (device || !usableBrowser) {
    return selectDeviceFlow(auth.login, issuer);
  }
  return selectBrowserFlow(auth.login, issuer);
};
