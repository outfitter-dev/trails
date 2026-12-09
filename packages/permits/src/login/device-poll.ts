import * as timers from 'node:timers/promises';

import { PermitError } from '@ontrails/core';
import { z } from 'zod';

import { isLoginRequestTimeout, requestLoginResponse } from './protocol.js';
import type { LoginFetch } from './protocol.js';

const maximumTimerDelay = 2_147_483_647;
const pollErrorSchema = z.object({ error: z.string() });

export const deviceExpired = (): PermitError =>
  new PermitError(
    'The device approval expired. Start auth login again when ready to approve.',
    { context: { code: 'device_code_expired' } }
  );
export const loginCancelled = (): PermitError =>
  new PermitError('Login was cancelled.', {
    context: { code: 'login_cancelled' },
  });

/** One issuer-defined deadline covers presentation, waiting and token requests. */
export const deviceLifetime = (
  expiresAt: number,
  callerAbortSignal?: AbortSignal
) => {
  const expiry = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expire = () => {
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) {
      expiry.abort();
    } else {
      timer = setTimeout(expire, Math.min(remaining, maximumTimerDelay));
    }
  };
  expire();
  return {
    abortSignal: callerAbortSignal
      ? AbortSignal.any([callerAbortSignal, expiry.signal])
      : expiry.signal,
    close: () => clearTimeout(timer),
  };
};

export const checkDeviceLifetime = (
  expiresAt: number,
  callerAbortSignal?: AbortSignal
): void => {
  if (callerAbortSignal?.aborted) {
    throw loginCancelled();
  }
  if (Date.now() >= expiresAt) {
    throw deviceExpired();
  }
};

const waitForPoll = async (
  interval: number,
  expiresAt: number,
  abortSignal: AbortSignal
): Promise<void> => {
  const nextPollAt = Math.min(Date.now() + interval, expiresAt);
  while (Date.now() < nextPollAt) {
    await timers.setTimeout(
      Math.min(nextPollAt - Date.now(), maximumTimerDelay),
      undefined,
      { signal: abortSignal }
    );
  }
};

interface DevicePollOptions {
  readonly abortSignal: AbortSignal;
  readonly callerAbortSignal?: AbortSignal;
  readonly clientId: string;
  readonly deviceCode: string;
  readonly expiresAt: number;
  readonly fetcher: LoginFetch;
  readonly interval: number;
  readonly issuer: string;
  readonly resource: string;
  readonly tokenEndpoint: string;
}

/** RFC 8628 polling retains slow-down and timeout backoff until completion. */
export const pollDeviceToken = async (
  options: DevicePollOptions
): Promise<{ readonly body: unknown; readonly status: number }> => {
  let { interval } = options;
  while (true) {
    checkDeviceLifetime(options.expiresAt, options.callerAbortSignal);
    await waitForPoll(interval, options.expiresAt, options.abortSignal);
    checkDeviceLifetime(options.expiresAt, options.callerAbortSignal);
    let response: Response;
    let body: unknown;
    let timeoutSignal: AbortSignal | undefined;
    try {
      const request = await requestLoginResponse(
        options.tokenEndpoint,
        options.fetcher,
        options.abortSignal,
        options.issuer,
        new URLSearchParams({
          client_id: options.clientId,
          device_code: options.deviceCode,
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          resource: options.resource,
        })
      );
      ({ response, timeoutSignal } = request);
      checkDeviceLifetime(options.expiresAt, options.callerAbortSignal);
      try {
        body = await response.json();
      } catch (error) {
        if (isLoginRequestTimeout(error, timeoutSignal)) {
          throw error;
        }
        checkDeviceLifetime(options.expiresAt, options.callerAbortSignal);
        throw new PermitError(
          'The device token endpoint returned an invalid response.',
          { context: { code: 'device_response_invalid' } }
        );
      }
    } catch (error) {
      checkDeviceLifetime(options.expiresAt, options.callerAbortSignal);
      if (
        isLoginRequestTimeout(error, timeoutSignal) ||
        (error instanceof PermitError &&
          error.context?.['code'] === 'issuer_request_timeout')
      ) {
        interval *= 2;
        continue;
      }
      throw error;
    }
    checkDeviceLifetime(options.expiresAt, options.callerAbortSignal);
    if (response.status === 200) {
      return { body, status: response.status };
    }
    const parsed = pollErrorSchema.safeParse(body);
    if (response.status !== 400 || !parsed.success) {
      throw new PermitError(
        'Device authorization could not complete. Check the client registration and retry auth login.',
        { context: { code: 'device_poll_failed' } }
      );
    }
    switch (parsed.data.error) {
      case 'authorization_pending': {
        break;
      }
      case 'slow_down': {
        interval += 5000;
        break;
      }
      case 'access_denied': {
        throw new PermitError('Device authorization was denied.', {
          context: { code: 'authorization_denied' },
        });
      }
      case 'expired_token': {
        throw deviceExpired();
      }
      default: {
        throw new PermitError(
          'Device authorization could not complete. Check the client registration and retry auth login.',
          { context: { code: 'device_poll_failed' } }
        );
      }
    }
  }
};
