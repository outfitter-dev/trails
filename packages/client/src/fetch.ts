import {
  CancelledError,
  ConflictError,
  NetworkError,
  isPlainObject,
  Result,
  ValidationError,
} from '@ontrails/core';
import type { TrailsError } from '@ontrails/core';
import {
  HTTP_DRY_RUN_HEADER,
  HTTP_DRY_RUN_PARAM,
} from '@ontrails/http/protocol';

import { resolveTransportUrl } from './url.js';
import { decodeRemoteError } from './errors.js';
import { acceptsNoValue } from './schema.js';
import type { ClientTransport, ClientTransportRequest } from './types.js';

/**
 * A bearer token, `undefined` for an anonymous call, or a Result whose error
 * is returned to the caller unchanged (for example a stored-credential
 * source asking the user to sign in again).
 */
export type FetchCredential =
  | string
  | undefined
  | Result<string | undefined, TrailsError>;

/**
 * Options for `fetchTransport`: server address, credential source and fetch
 * function.
 */
export interface FetchTransportOptions {
  readonly baseUrl: string | URL;
  /**
   * Read once per call. Trails the lock declares public are called without
   * it, so a signed-in caller stays anonymous where no permit is needed.
   */
  readonly credential?:
    | ((signal?: AbortSignal) => FetchCredential | Promise<FetchCredential>)
    | undefined;
  readonly fetch?:
    | ((url: URL, init: RequestInit) => Promise<Response>)
    | undefined;
}

const invalid = (
  message: string,
  context: Record<string, unknown>
): Result<never, TrailsError> =>
  Result.err(new ValidationError(message, { context }));

const safeTrailPath = (path: string): boolean => {
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('\\') ||
    path.includes('?') ||
    path.includes('#')
  ) {
    return false;
  }
  try {
    return !decodeURIComponent(path)
      .split('/')
      .some((segment) => segment === '.' || segment === '..');
  } catch {
    return false;
  }
};

const requestUrl = (
  baseUrl: string | URL,
  path: string,
  request: ClientTransportRequest
): Result<URL, TrailsError> => {
  const base = resolveTransportUrl(baseUrl, 'http');
  if (base.isErr()) {
    return base;
  }
  if (!safeTrailPath(path)) {
    return invalid('Generated HTTP trail path is unsafe', {
      path,
      reason: 'unsafe_trail_path',
    });
  }
  const url = new URL(base.value.toString());
  const basePath = url.pathname === '/' ? '' : url.pathname.replace(/\/$/u, '');
  url.pathname = `${basePath}${path}`;
  if (request.dryRun === true) {
    url.searchParams.set(HTTP_DRY_RUN_PARAM, 'true');
  }
  return Result.ok(url);
};

const isQueryPrimitive = (value: unknown): value is boolean | number | string =>
  typeof value === 'boolean' ||
  Number.isFinite(value) ||
  typeof value === 'string';

const isValidCredential = (credential: string): boolean =>
  /^[\u0021-\u007E]+$/u.test(credential);

const appendQuery = (
  url: URL,
  input: Readonly<Record<string, unknown>>
): Result<void, TrailsError> => {
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) {
      continue;
    }
    const values = Array.isArray(value) ? value : [value];
    if (!values.length || !values.every(isQueryPrimitive)) {
      return invalid(
        'HTTP query input contains a value with no lossless URL encoding',
        {
          field: key,
          reason: 'unsupported_query_value',
        }
      );
    }
    for (const item of values) {
      url.searchParams.append(key, String(item));
    }
  }
  return Result.ok();
};

const parseEnvelope = async (
  response: Response,
  request: ClientTransportRequest
): Promise<Result<unknown, TrailsError>> => {
  const { signal } = request;
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    if (signal?.aborted === true) {
      return Result.err(new CancelledError('Client call was cancelled'));
    }
    return invalid('HTTP surface returned invalid JSON', {
      reason: 'invalid_http_json',
      status: response.status,
    });
  }
  if (!isPlainObject(body)) {
    return invalid('HTTP surface returned an invalid envelope', {
      reason: 'invalid_http_envelope',
      status: response.status,
    });
  }
  if (response.ok) {
    if ('data' in body && !('error' in body)) {
      return Result.ok(body['data']);
    }
    // JSON drops an undefined `data`, so a trail whose output is no value
    // answers with an empty envelope.
    return !('error' in body) && acceptsNoValue(request.trail.output)
      ? Result.ok()
      : invalid('HTTP success response omitted data', {
          reason: 'invalid_http_success_envelope',
          status: response.status,
        });
  }
  const remote = body['error'];
  if (!isPlainObject(remote) || 'data' in body) {
    return invalid('HTTP failure response omitted Trails error data', {
      reason: 'invalid_http_error_envelope',
      status: response.status,
    });
  }
  return Result.err(
    decodeRemoteError({
      category: remote['category'],
      code: response.status,
      message: remote['message'],
      name: remote['name'] ?? remote['code'],
      retryable: remote['retryable'],
      surface: 'http',
    })
  );
};

/**
 * A server that predates dry run ignores the parameter and writes for real, so
 * only its evidence header proves that nothing changed. The error is not
 * retryable, because sending the request again could write a second time.
 */
const unconfirmedDryRun = (
  trailId: string,
  response: Response | undefined,
  outcome: Result<unknown, TrailsError>
): Result<never, TrailsError> =>
  Result.err(
    new ConflictError(
      `The server did not confirm the dry run of "${trailId}", so the write may have happened`,
      {
        ...(outcome.isErr() ? { cause: outcome.error } : {}),
        context: {
          reason: 'dry_run_unconfirmed',
          ...(response === undefined ? {} : { status: response.status }),
          trailId,
        },
      }
    )
  );

/** The request may have reached the server even though no reply did. */
const failedRequest = (
  request: ClientTransportRequest
): Result<never, TrailsError> => {
  if (request.signal?.aborted === true) {
    return Result.err(new CancelledError('Client call was cancelled'));
  }
  const failed = Result.err(new NetworkError('HTTP client request failed'));
  return request.dryRun === true
    ? unconfirmedDryRun(request.trail.id, undefined, failed)
    : failed;
};

const readCredential = async (
  options: FetchTransportOptions,
  request: ClientTransportRequest
): Promise<Result<string | undefined, TrailsError>> => {
  if (request.trail.permit === 'public' || options.credential === undefined) {
    return Result.ok();
  }
  let provided: FetchCredential;
  try {
    provided = await options.credential(request.signal);
  } catch {
    return request.signal?.aborted === true
      ? Result.err(new CancelledError('Client call was cancelled'))
      : Result.err(new NetworkError('Client credential provider failed'));
  }
  // A source that gives up because the caller aborted reports its own
  // error; the caller asked to cancel, so report cancellation instead.
  if (request.signal?.aborted === true) {
    return Result.err(new CancelledError('Client call was cancelled'));
  }
  return typeof provided === 'string' || provided === undefined
    ? Result.ok(provided)
    : provided;
};

/** Create the browser-safe transport for the Trails HTTP surface. */
export const fetchTransport = (
  options: FetchTransportOptions
): ClientTransport => ({
  async call(request: ClientTransportRequest) {
    if (request.signal?.aborted === true) {
      return Result.err(new CancelledError('Client call was cancelled'));
    }
    const binding = request.trail.http;
    if (binding === undefined) {
      return invalid('Trail has no generated HTTP binding', {
        reason: 'missing_http_binding',
        trailId: request.trail.id,
      });
    }
    const resolvedUrl = requestUrl(options.baseUrl, binding.path, request);
    if (resolvedUrl.isErr()) {
      return resolvedUrl;
    }
    const url = resolvedUrl.value;
    const headers = new Headers({ Accept: 'application/json' });
    let body: string | undefined;
    if (binding.inputSource === 'query') {
      const appended = appendQuery(url, request.input);
      if (appended.isErr()) {
        return appended;
      }
    } else {
      try {
        body = JSON.stringify(request.input);
      } catch {
        return invalid('HTTP body input is not JSON serializable', {
          reason: 'invalid_http_body',
          trailId: request.trail.id,
        });
      }
      headers.set('Content-Type', 'application/json');
    }

    const resolved = await readCredential(options, request);
    if (resolved.isErr()) {
      return resolved;
    }
    const credential = resolved.value;
    if (credential !== undefined) {
      if (!isValidCredential(credential)) {
        return invalid('Client credential is invalid', {
          reason: 'invalid_credential',
        });
      }
      headers.set('Authorization', `Bearer ${credential}`);
    }

    const fetchImpl = options.fetch ?? globalThis.fetch;
    let response: Response;
    try {
      response = await fetchImpl(url, {
        ...(body === undefined ? {} : { body }),
        headers,
        method: binding.method,
        redirect: 'error',
        ...(request.signal === undefined ? {} : { signal: request.signal }),
      });
    } catch {
      return failedRequest(request);
    }
    if (response.redirected) {
      return invalid('HTTP surface redirected the client request', {
        reason: 'http_redirect_refused',
        status: response.status,
      });
    }
    const outcome = await parseEnvelope(response, request);
    return request.dryRun === true &&
      response.headers.get(HTTP_DRY_RUN_HEADER) !== 'true'
      ? unconfirmedDryRun(request.trail.id, response, outcome)
      : outcome;
  },
  dryRun: true,
  surface: 'http',
});
