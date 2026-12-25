import { Result, ValidationError } from '@ontrails/core';

/** Which browser origins and hostnames may open a connection, independent of permit policy. */
export interface RpcUpgradeBoundaryOptions {
  /**
   * Hostnames that accept upgrades, without a port. Omit to accept any
   * hostname the server is reachable on.
   */
  readonly allowedHosts?: readonly string[] | undefined;
  /**
   * Origins a page may connect from. An `http` or `https` origin is written
   * `scheme://host[:port]` and compares by scheme, hostname and effective
   * port. An origin with any other scheme, such as `tauri://localhost` or
   * `chrome-extension://<id>`, must equal the request's `Origin` header
   * exactly. Defaults to none. Requests without an `Origin` header are
   * unaffected.
   */
  readonly allowedOrigins?: readonly string[] | undefined;
}

/** Answer for a refused upgrade request, or `undefined` to continue. */
type RpcUpgradeBoundary = (request: Request) => Response | undefined;

const invalidAuthority = /[\s/\\?#@,%*]/;

const parseAuthority = (
  authority: string,
  protocol: string
): URL | undefined => {
  if (
    authority.length === 0 ||
    invalidAuthority.test(authority) ||
    authority.endsWith(':')
  ) {
    return undefined;
  }
  try {
    return new URL(`${protocol}//${authority}`);
  } catch {
    return undefined;
  }
};

const httpOrigin = /^https?:\/\/([^/?#]+)$/i;
/** `scheme://authority` with no path, query or fragment; the authority may be empty. */
const serializedOrigin = /^[a-z][a-z0-9+.-]*:\/\/[^\s/\\?#@,%*]*$/;

/**
 * The form an origin is compared in, or `undefined` when it is not one.
 *
 * An `http` or `https` origin is normalized by the URL parser. Any other
 * scheme is kept as written, so it matches only the identical string.
 */
const comparableOrigin = (value: string): string | undefined => {
  if (/^https?:/i.test(value)) {
    const [, authority] = httpOrigin.exec(value) ?? [];
    return authority === undefined
      ? undefined
      : parseAuthority(
          authority,
          value.slice(0, value.indexOf(':') + 1).toLowerCase()
        )?.origin;
  }
  return serializedOrigin.test(value) ? value : undefined;
};

const effectivePort = (url: URL): string =>
  url.port || (url.protocol === 'https:' ? '443' : '80');

const parseAllowedHost = (value: string): string | undefined => {
  const url = parseAuthority(value, 'http:');
  const hasPort = value.startsWith('[')
    ? !value.endsWith(']')
    : value.includes(':');
  return url === undefined ||
    hasPort ||
    url.hostname === '0.0.0.0' ||
    url.hostname === '[::]'
    ? undefined
    : url.hostname;
};

const collect = (
  values: readonly string[],
  parse: (value: string) => string | undefined,
  label: string
): Result<Set<string>, ValidationError> => {
  const parsed = new Set<string>();
  for (const value of values) {
    const entry = parse(value);
    if (entry === undefined) {
      return Result.err(
        new ValidationError(`Invalid RPC WebSocket allowed ${label}: ${value}`)
      );
    }
    parsed.add(entry);
  }
  return Result.ok(parsed);
};

/**
 * The hostname to publish for a listener: its own when `allowedHosts` accepts
 * it, otherwise the first allowed one, so the published URL passes the check.
 */
export const publishedHostname = (
  listener: string,
  allowedHosts: readonly string[] | undefined
): string => {
  const allowed = (allowedHosts ?? []).map(parseAllowedHost);
  return allowed.includes(listener) ? listener : (allowed[0] ?? listener);
};

const forbidden = (): Response => new Response('Forbidden', { status: 403 });

const hostHeaderMatches = (request: Request, url: URL): boolean => {
  const host = request.headers.get('host');
  if (host === null) {
    return true;
  }
  const authority = parseAuthority(host, url.protocol);
  return (
    authority !== undefined &&
    authority.hostname === url.hostname &&
    effectivePort(authority) === effectivePort(url)
  );
};

/**
 * Validate the configuration once and check each upgrade request before
 * credentials are read.
 *
 * A request passes when its hostname is allowed, its `Host` header agrees
 * with the request URL, and its `Origin` header is either absent or listed
 * in `allowedOrigins`. A runtime that builds the request URL from the `Host`
 * header, as `Bun.serve` does, makes the two agree by construction, so
 * `allowedHosts` is the setting that limits hostnames there.
 */
export const createRpcUpgradeBoundary = (
  options: RpcUpgradeBoundaryOptions
): Result<RpcUpgradeBoundary, ValidationError> => {
  const hosts =
    options.allowedHosts === undefined
      ? Result.ok()
      : collect(options.allowedHosts, parseAllowedHost, 'hostname');
  if (hosts.isErr()) {
    return hosts;
  }
  const origins = collect(
    options.allowedOrigins ?? [],
    comparableOrigin,
    'origin'
  );
  if (origins.isErr()) {
    return origins;
  }
  const allowedHosts = hosts.value;
  const allowedOrigins = origins.value;

  return Result.ok((request) => {
    const url = new URL(request.url);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      allowedHosts?.has(url.hostname) === false ||
      !hostHeaderMatches(request, url)
    ) {
      return forbidden();
    }
    const origin = request.headers.get('origin');
    if (origin === null) {
      return;
    }
    const comparable = comparableOrigin(origin);
    return comparable !== undefined && allowedOrigins.has(comparable)
      ? undefined
      : forbidden();
  });
};
