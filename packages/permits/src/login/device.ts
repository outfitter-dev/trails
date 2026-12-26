import { PermitError, Result } from '@ontrails/core';
import { z } from 'zod';

import type { AuthResourceConfig } from '../auth-resource.js';
import {
  checkDeviceLifetime,
  deviceExpired,
  deviceLifetime,
  loginCancelled,
  pollDeviceToken,
} from './device-poll.js';
import { selectLoginFlow } from './flow.js';
import type { LoginTerminal } from './flow.js';
import {
  discoverLoginIssuer,
  loginEndpoint,
  requestLoginJson,
} from './protocol.js';
import type { LoginFetch } from './protocol.js';
import { storeLoginToken } from './token.js';
import type { LoginCredentialWriter, LoginReceipt } from './token.js';

/** Code and verification link to show someone approving a device login. */
export interface DeviceAuthorizationPrompt {
  readonly expiresAt: number;
  readonly userCode: string;
  readonly verificationUri: string;
  readonly verificationUriComplete?: string;
}

/** Options for `loginWithDevice`, including how to show the approval prompt. */
export interface DeviceLoginOptions {
  readonly abortSignal?: AbortSignal;
  readonly auth: AuthResourceConfig;
  readonly credentials: LoginCredentialWriter;
  readonly fetch?: LoginFetch;
  /** Present this public challenge once. Tokens and device_code stay inside the runtime. */
  readonly onAuthorization: (
    prompt: DeviceAuthorizationPrompt
  ) => Promise<void> | void;
  readonly terminal: LoginTerminal;
}

const displayText = z
  .string()
  .min(1)
  .regex(/^[^\p{C}\p{Zl}\p{Zp}]+$/u);
const deviceResponseSchema = z.object({
  device_code: z.string().min(1),
  expires_in: z.number().int().positive(),
  interval: z.number().int().nonnegative().optional(),
  user_code: displayText,
  verification_uri: displayText,
  verification_uri_complete: displayText.optional(),
});

const verificationUri = (value: string, issuer: string): string => {
  const url = new URL(value);
  const withoutFragment = new URL(url);
  withoutFragment.hash = '';
  loginEndpoint(withoutFragment.href, issuer);
  return url.href;
};

const presentAuthorization = async (
  options: DeviceLoginOptions,
  prompt: DeviceAuthorizationPrompt,
  abortSignal: AbortSignal
): Promise<void> => {
  const interrupted = Promise.withResolvers<never>();
  const onAbort = () =>
    interrupted.reject(
      options.abortSignal?.aborted ? loginCancelled() : deviceExpired()
    );
  abortSignal.addEventListener('abort', onAbort, { once: true });
  try {
    checkDeviceLifetime(prompt.expiresAt, options.abortSignal);
    const showing = (async () => {
      try {
        await options.onAuthorization(prompt);
      } catch {
        throw new PermitError(
          'Unable to display the device approval instructions.',
          { context: { code: 'device_display_failed' } }
        );
      }
    })();
    await Promise.race([showing, interrupted.promise]);
    checkDeviceLifetime(prompt.expiresAt, options.abortSignal);
  } finally {
    abortSignal.removeEventListener('abort', onAbort);
  }
};

const readDeviceAuthorization = (
  response: { readonly body: unknown; readonly status: number },
  issuer: string
) => {
  const parsed = deviceResponseSchema.safeParse(response.body);
  if (response.status !== 200 || !parsed.success) {
    throw new PermitError(
      'The issuer did not return usable device approval instructions.',
      { context: { code: 'device_response_invalid' } }
    );
  }
  const device = parsed.data;
  const expiresAt = Date.now() + device.expires_in * 1000;
  if (!Number.isSafeInteger(expiresAt)) {
    throw new PermitError('The device approval expiration is invalid.', {
      context: { code: 'device_response_invalid' },
    });
  }
  let prompt: DeviceAuthorizationPrompt;
  try {
    prompt = {
      expiresAt,
      userCode: device.user_code,
      verificationUri: verificationUri(device.verification_uri, issuer),
      ...(device.verification_uri_complete === undefined
        ? {}
        : {
            verificationUriComplete: verificationUri(
              device.verification_uri_complete,
              issuer
            ),
          }),
    };
  } catch {
    throw new PermitError(
      'The issuer returned an unsafe device verification URI.',
      { context: { code: 'device_response_invalid' } }
    );
  }

  return {
    deviceCode: device.device_code,
    interval: Math.max(1, device.interval ?? 5) * 1000,
    prompt,
  };
};

/** Complete one device approval without launching a browser or revealing private device credentials. */
export const loginWithDevice = async (
  options: DeviceLoginOptions
): Promise<Result<LoginReceipt, PermitError>> => {
  const {
    auth,
    credentials,
    terminal,
    fetch: fetcher = globalThis.fetch,
  } = options;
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
        'Login requires a person. Supply a workload credential for unattended execution.',
        { context: { code: 'interactive_login_required' } }
      )
    );
  }
  const callerAbortSignal = options.abortSignal ?? new AbortController().signal;
  try {
    if (callerAbortSignal.aborted) {
      throw loginCancelled();
    }
    const issuer = await discoverLoginIssuer(
      auth.issuer,
      fetcher,
      callerAbortSignal
    );
    const selected = selectLoginFlow({ auth, device: true, issuer, terminal });
    if (selected.isErr()) {
      return selected;
    }
    if (!issuer.device_authorization_endpoint) {
      throw new PermitError(
        'The issuer does not advertise device authorization.',
        { context: { code: 'issuer_grant_unavailable' } }
      );
    }
    const body = new URLSearchParams({
      client_id: auth.login.clientId,
      resource: auth.login.resource,
    });
    if (auth.login.scopes.length > 0) {
      body.set('scope', auth.login.scopes.join(' '));
    }
    const started = await requestLoginJson(
      issuer.device_authorization_endpoint,
      fetcher,
      callerAbortSignal,
      auth.issuer,
      body
    );
    const { deviceCode, interval, prompt } = readDeviceAuthorization(
      started,
      auth.issuer
    );
    const { expiresAt } = prompt;
    const lifetime = deviceLifetime(expiresAt, callerAbortSignal);
    let token: { readonly body: unknown; readonly status: number };
    try {
      await presentAuthorization(options, prompt, lifetime.abortSignal);
      token = await pollDeviceToken({
        abortSignal: lifetime.abortSignal,
        callerAbortSignal,
        clientId: auth.login.clientId,
        deviceCode,
        expiresAt,
        fetcher,
        interval,
        issuer: auth.issuer,
        resource: auth.login.resource,
        tokenEndpoint: issuer.token_endpoint,
      });
    } catch (error) {
      checkDeviceLifetime(expiresAt, callerAbortSignal);
      throw error;
    } finally {
      lifetime.close();
    }
    if (callerAbortSignal.aborted) {
      throw loginCancelled();
    }
    return await storeLoginToken({
      ...token,
      credentials,
      key: {
        audience: auth.audience,
        clientId: auth.login.clientId,
        issuer: auth.issuer,
      },
      requestedScopes: auth.login.scopes,
    });
  } catch (error) {
    if (callerAbortSignal.aborted) {
      return Result.err(loginCancelled());
    }
    if (error instanceof PermitError) {
      return Result.err(error);
    }
    return Result.err(
      new PermitError(
        'Device login failed. Check the issuer and client registration, then retry.',
        { context: { code: 'device_login_failed' } }
      )
    );
  }
};
