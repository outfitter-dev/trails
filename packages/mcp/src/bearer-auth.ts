import {
  isJsonContentType,
  readRequestBody,
} from '@modelcontextprotocol/server';
import {
  AuthError,
  basePermitSchema,
  isTrailsError,
  renderPublicSurfaceError,
  Result,
  ValidationError,
} from '@ontrails/core';
import type { BasePermit } from '@ontrails/core';
import {
  authErrorSchema,
  permitSchema,
  renderAuthCacheHeaders,
} from '@ontrails/permits';
import type { AuthAdapter } from '@ontrails/permits';

import type { ResolveMcpPermit } from './build.js';

/**
 * Object-form configuration for non-OAuth HTTP Bearer auth gating in {@link createFetchHandler}.
 *
 * @example
 * ```ts
 * import { createStaticBearerAdapter } from '@ontrails/permits';
 * import { createFetchHandler } from '@ontrails/mcp/fetch';
 *
 * const mcp = createFetchHandler(graph, {
 *   bearerAuth: {
 *     adapter: createStaticBearerAdapter({ token: 'operator-secret' }),
 *     realm: 'operator',
 *   },
 * });
 * ```
 */
export interface McpBearerAuthConfig {
  /** Auth adapter from `@ontrails/permits` used to verify Bearer credentials. */
  readonly adapter?: AuthAdapter | undefined;
  /** Optional `realm` attribute rendered in `WWW-Authenticate: Bearer` challenges. */
  readonly realm?: string | undefined;
  /** Verification callback; defaults to top-level `resolvePermit` when omitted. */
  readonly resolvePermit?: ResolveMcpPermit | undefined;
}

/**
 * Enable non-OAuth HTTP Bearer authentication gating on an MCP fetch handler.
 *
 * Accepts `true` (using top-level `resolvePermit`), an `AuthAdapter` from
 * `@ontrails/permits` (such as `createStaticBearerAdapter`), a `ResolveMcpPermit`
 * callback, or a {@link McpBearerAuthConfig} object. Missing or invalid Bearer
 * credentials are rejected with HTTP `401` and `WWW-Authenticate: Bearer`
 * across every MCP method (`initialize`, `server/discover`, `tools/list`,
 * `tools/call`, and resource requests), while verified permits flow directly
 * into execution without verifying twice.
 *
 * @example
 * ```ts
 * import { createStaticBearerAdapter } from '@ontrails/permits';
 * import { createFetchHandler } from '@ontrails/mcp/fetch';
 *
 * const mcp = createFetchHandler(graph, {
 *   bearerAuth: createStaticBearerAdapter({
 *     token: 'operator-secret',
 *     permit: { id: 'operator', scopes: ['ops:read'] },
 *   }),
 * });
 * ```
 */
export type McpBearerAuthOptions =
  | boolean
  | AuthAdapter
  | McpBearerAuthConfig
  | ResolveMcpPermit;

export interface PreparedBearerRequest {
  readonly admission?: Result<BasePermit | undefined, Error>;
  readonly body?: unknown;
  readonly response?: Response;
}

export interface McpBearerAuthRuntime {
  readonly prepare: (request: Request) => Promise<PreparedBearerRequest>;
  readonly resolvePermit: ResolveMcpPermit;
}

type ParsedBearerHeader =
  | { readonly kind: 'absent' }
  | { readonly kind: 'malformed' }
  | {
      readonly authorization: string;
      readonly kind: 'token';
      readonly token: string;
    };

type ResolvedBearerVerifier =
  | {
      readonly adapter: AuthAdapter;
      readonly kind: 'adapter';
      readonly resolvePermit: ResolveMcpPermit;
    }
  | {
      readonly kind: 'callback';
      readonly resolvePermit: ResolveMcpPermit;
    };

const BEARER_PREFIX = /^\s*Bearer(?:\s|$)/i;
const BEARER_HEADER = /^Bearer +([\u0021-\u007E]+)$/i;

const hasUnsafeRealmChar = (value: string): boolean => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.codePointAt(index);
    const ch = value[index];
    if (
      (code !== undefined && (code < 32 || code === 127)) ||
      ch === '"' ||
      ch === '\\'
    ) {
      return true;
    }
  }
  return false;
};

const fallbackRequestId = (): string => {
  const randomUUID = globalThis.crypto?.randomUUID;
  if (typeof randomUUID === 'function') {
    return randomUUID.call(globalThis.crypto);
  }
  return `mcp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
};

const isAuthAdapter = (value: unknown): value is AuthAdapter =>
  typeof value === 'object' &&
  value !== null &&
  'authenticate' in value &&
  typeof (value as { readonly authenticate?: unknown }).authenticate ===
    'function';

const isPlainBearerConfig = (value: unknown): value is McpBearerAuthConfig =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const validateRealm = (realm: unknown): string | undefined => {
  if (realm === undefined) {
    return undefined;
  }
  if (
    typeof realm !== 'string' ||
    realm.length === 0 ||
    hasUnsafeRealmChar(realm)
  ) {
    throw new ValidationError(
      'Invalid MCP Bearer realm; expected a non-empty header-safe string'
    );
  }
  return realm;
};

const formatBearerChallenge = (
  realm: string | undefined,
  errorCode?: 'invalid_token'
): string => {
  const parameters: string[] = [];
  if (realm !== undefined) {
    parameters.push(`realm="${realm}"`);
  }
  if (errorCode !== undefined) {
    parameters.push(`error="${errorCode}"`);
  }
  return parameters.length === 0 ? 'Bearer' : `Bearer ${parameters.join(', ')}`;
};

const unauthorizedResponse = (
  realm: string | undefined,
  errorCode: 'invalid_token' | undefined,
  error: AuthError
): Response => {
  const rendered = renderPublicSurfaceError('mcp', error);
  return Response.json(
    { error: { message: rendered.message } },
    {
      headers: {
        ...renderAuthCacheHeaders('permit-filtered'),
        'WWW-Authenticate': formatBearerChallenge(realm, errorCode),
      },
      status: 401,
    }
  );
};

const internalErrorResponse = (): Response =>
  Response.json(
    { error: { message: 'Internal server error' } },
    {
      headers: renderAuthCacheHeaders('permit-filtered'),
      status: 500,
    }
  );

const parseBearerHeader = (
  authorization: string | null
): ParsedBearerHeader => {
  if (authorization === null || authorization.length === 0) {
    return { kind: 'absent' };
  }
  if (!BEARER_PREFIX.test(authorization)) {
    return { kind: 'absent' };
  }
  const match = BEARER_HEADER.exec(authorization);
  const token = match?.[1];
  if (token === undefined) {
    return { kind: 'malformed' };
  }
  return { authorization, kind: 'token', token };
};

const adapterToResolvePermit =
  (adapter: AuthAdapter): ResolveMcpPermit =>
  async (input) => {
    try {
      const outcome = await adapter.authenticate({
        ...(input.authorization === undefined
          ? {}
          : { authorization: input.authorization }),
        ...(input.bearerToken === undefined
          ? {}
          : { bearerToken: input.bearerToken }),
        requestId: fallbackRequestId(),
        surface: 'mcp',
      });
      if (outcome.isErr()) {
        const parsedError = authErrorSchema.safeParse(outcome.error);
        const { code, message } = parsedError.success
          ? parsedError.data
          : {
              code: 'invalid_token' as const,
              message: 'Auth adapter returned a malformed error',
            };
        return Result.err(new AuthError(message, { context: { code } }));
      }
      if (outcome.value === null) {
        return Result.ok(null);
      }
      const parsedPermit = permitSchema.safeParse(outcome.value);
      if (!parsedPermit.success) {
        return Result.err(
          new AuthError('Auth adapter returned a malformed permit', {
            context: {
              code: 'invalid_token',
              issues: parsedPermit.error.issues,
            },
          })
        );
      }
      return Result.ok(parsedPermit.data);
    } catch (error) {
      return Result.err(
        new AuthError('Auth adapter threw while authenticating credentials', {
          ...(error instanceof Error ? { cause: error } : {}),
          context: { code: 'invalid_token' },
        })
      );
    }
  };

const normalizeBearerConfiguration = (options: {
  readonly bearerAuth?: McpBearerAuthOptions | undefined;
  readonly oauth?: unknown;
  readonly resolvePermit?: ResolveMcpPermit | undefined;
}):
  | {
      readonly realm: string | undefined;
      readonly verifier: ResolvedBearerVerifier;
    }
  | undefined => {
  const { bearerAuth } = options;
  if (bearerAuth === undefined || bearerAuth === false) {
    return undefined;
  }
  if (options.oauth !== undefined) {
    throw new ValidationError(
      'Cannot combine oauth and bearerAuth on createFetchHandler; configure only one authentication mode'
    );
  }

  let realm: string | undefined;
  let adapter: AuthAdapter | undefined;
  let explicitCallback: ResolveMcpPermit | undefined;

  if (bearerAuth === true) {
    // Use top-level resolvePermit directly.
  } else if (typeof bearerAuth === 'function') {
    explicitCallback = bearerAuth;
  } else if (isAuthAdapter(bearerAuth)) {
    adapter = bearerAuth;
  } else if (isPlainBearerConfig(bearerAuth)) {
    realm = validateRealm(bearerAuth.realm);
    ({ adapter } = bearerAuth);
    explicitCallback = bearerAuth.resolvePermit;
    if (adapter !== undefined && explicitCallback !== undefined) {
      throw new ValidationError(
        'Configure either bearerAuth.adapter or bearerAuth.resolvePermit, not both'
      );
    }
  } else {
    throw new ValidationError('Invalid MCP bearerAuth configuration');
  }

  if (
    (adapter !== undefined || explicitCallback !== undefined) &&
    options.resolvePermit !== undefined
  ) {
    throw new ValidationError(
      'Configure either a bearerAuth verifier or top-level resolvePermit, not both'
    );
  }

  if (adapter !== undefined) {
    return {
      realm,
      verifier: {
        adapter,
        kind: 'adapter',
        resolvePermit: adapterToResolvePermit(adapter),
      },
    };
  }

  const callback = explicitCallback ?? options.resolvePermit;
  if (callback === undefined) {
    throw new ValidationError(
      'MCP bearerAuth requires a verifier: pass an AuthAdapter, a resolvePermit callback, or configure top-level resolvePermit'
    );
  }

  return {
    realm,
    verifier: {
      kind: 'callback',
      resolvePermit: callback,
    },
  };
};

const verifyViaAdapter = async (
  adapter: AuthAdapter,
  request: Request,
  authorization: string,
  token: string,
  realm: string | undefined
): Promise<Result<BasePermit, Response>> => {
  let outcome: Awaited<ReturnType<AuthAdapter['authenticate']>>;
  try {
    outcome = await adapter.authenticate({
      authorization,
      bearerToken: token,
      headers: request.headers,
      requestId: request.headers.get('x-request-id') ?? fallbackRequestId(),
      surface: 'mcp',
    });
  } catch {
    return Result.err(internalErrorResponse());
  }

  if (outcome.isErr()) {
    const parsedError = authErrorSchema.safeParse(outcome.error);
    const { code, message } = parsedError.success
      ? parsedError.data
      : {
          code: 'invalid_token' as const,
          message: 'Invalid bearer token',
        };
    return Result.err(
      unauthorizedResponse(
        realm,
        code === 'missing_credentials' ? undefined : 'invalid_token',
        new AuthError(message, { context: { code } })
      )
    );
  }

  if (outcome.value === null) {
    return Result.err(
      unauthorizedResponse(
        realm,
        'invalid_token',
        new AuthError('Invalid bearer token', {
          context: { code: 'invalid_token' },
        })
      )
    );
  }

  const parsedPermit = permitSchema.safeParse(outcome.value);
  if (!parsedPermit.success) {
    return Result.err(
      unauthorizedResponse(
        realm,
        'invalid_token',
        new AuthError('Auth adapter returned a malformed permit', {
          context: { code: 'invalid_token' },
        })
      )
    );
  }

  return Result.ok(parsedPermit.data);
};

const verifyViaCallback = async (
  resolvePermit: ResolveMcpPermit,
  authorization: string,
  token: string,
  realm: string | undefined
): Promise<Result<BasePermit, Response>> => {
  let outcome: Result<BasePermit | null | undefined, Error>;
  try {
    outcome = await resolvePermit({
      authorization,
      bearerToken: token,
    });
  } catch {
    return Result.err(internalErrorResponse());
  }

  if (outcome.isErr()) {
    const { error } = outcome;
    if (error instanceof AuthError) {
      return Result.err(
        unauthorizedResponse(
          realm,
          error.context?.['code'] === 'missing_credentials'
            ? undefined
            : 'invalid_token',
          error
        )
      );
    }
    if (isTrailsError(error) && error.category === 'auth') {
      return Result.err(
        unauthorizedResponse(
          realm,
          'invalid_token',
          new AuthError(error.message)
        )
      );
    }
    return Result.err(internalErrorResponse());
  }

  if (outcome.value === null || outcome.value === undefined) {
    return Result.err(
      unauthorizedResponse(
        realm,
        'invalid_token',
        new AuthError('Invalid bearer token', {
          context: { code: 'invalid_token' },
        })
      )
    );
  }

  const parsedPermit = basePermitSchema.safeParse(outcome.value);
  if (!parsedPermit.success) {
    return Result.err(
      unauthorizedResponse(
        realm,
        'invalid_token',
        new AuthError('Invalid execution permit', {
          context: { code: 'invalid_token' },
        })
      )
    );
  }

  return Result.ok(parsedPermit.data);
};

const readJsonBodyIfApplicable = async (request: Request): Promise<unknown> => {
  if (
    request.method.toUpperCase() !== 'POST' ||
    !isJsonContentType(request.headers.get('content-type'))
  ) {
    return undefined;
  }
  try {
    const read = await readRequestBody(request.clone());
    if (read.tooLarge) {
      return undefined;
    }
    return JSON.parse(read.text);
  } catch {
    return undefined;
  }
};

/** Prepare non-OAuth HTTP Bearer gating and single-pass request admission. */
export const createMcpBearerAuth = (options: {
  readonly bearerAuth?: McpBearerAuthOptions | undefined;
  readonly oauth?: unknown;
  readonly resolvePermit?: ResolveMcpPermit | undefined;
}): McpBearerAuthRuntime | undefined => {
  const configured = normalizeBearerConfiguration(options);
  if (configured === undefined) {
    return undefined;
  }

  const { realm, verifier } = configured;
  return {
    prepare: async (request: Request): Promise<PreparedBearerRequest> => {
      const parsedHeader = parseBearerHeader(
        request.headers.get('authorization')
      );
      if (parsedHeader.kind === 'absent') {
        return {
          response: unauthorizedResponse(
            realm,
            undefined,
            new AuthError('Missing Bearer credential', {
              context: { code: 'missing_credentials' },
            })
          ),
        };
      }
      if (parsedHeader.kind === 'malformed') {
        return {
          response: unauthorizedResponse(
            realm,
            'invalid_token',
            new AuthError('Malformed Bearer credential', {
              context: { code: 'invalid_authorization_header' },
            })
          ),
        };
      }

      const verified =
        verifier.kind === 'adapter'
          ? await verifyViaAdapter(
              verifier.adapter,
              request,
              parsedHeader.authorization,
              parsedHeader.token,
              realm
            )
          : await verifyViaCallback(
              verifier.resolvePermit,
              parsedHeader.authorization,
              parsedHeader.token,
              realm
            );

      if (verified.isErr()) {
        return { response: verified.error };
      }

      // Pre-parse POST JSON once so SDK legacy classification never clones the
      // request and changes `context.requestInfo` identity.
      const body = await readJsonBodyIfApplicable(request);
      return {
        admission: Result.ok(verified.value),
        ...(body === undefined ? {} : { body }),
      };
    },
    resolvePermit: verifier.resolvePermit,
  };
};
