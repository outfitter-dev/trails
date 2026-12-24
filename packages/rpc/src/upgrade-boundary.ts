import { Result, ValidationError } from '@ontrails/core';

/** Which browser origins and hostnames may open a connection, independent of permit policy. */
export interface RpcUpgradeBoundaryOptions {
  /**
   * Hostnames that accept upgrades, without a port. Omit to accept any
   * hostname the server is reachable on.
   */
  readonly allowedHosts?: readonly string[] | undefined;
  /**
   * Origins a browser page may connect from, as `scheme://host[:port]`.
   * Defaults to none. Requests without an `Origin` header are unaffected.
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

const parseOrigin = (value: string): URL | undefined => {
  const match = /^https?:\/\/([^/?#]+)$/i.exec(value);
  if (match?.[1] === undefined) {
    return undefined;
  }
  return parseAuthority(
    match[1],
    value.slice(0, value.indexOf(':') + 1).toLowerCase()
  );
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
 * A request passes when its `Host` header names the authority it was sent
 * to, that hostname is allowed, and its `Origin` header is either absent or
 * listed in `allowedOrigins`.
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
    (value) => parseOrigin(value)?.origin,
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
    const parsed = parseOrigin(origin);
    return parsed !== undefined && allowedOrigins.has(parsed.origin)
      ? undefined
      : forbidden();
  });
};
