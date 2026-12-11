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
 * Input passed to a non-OAuth HTTP Bearer verification callback in
 * {@link McpBearerAuthConfig} / {@link McpBearerAuthOptions}.
 *
 * @example
 * ```ts
 * import type { McpBearerVerifyTokenInput } from '@ontrails/mcp/fetch';
 *
 * const readToken = (input: McpBearerVerifyTokenInput) => input.bearerToken;
 * ```
 */
export interface McpBearerVerifyTokenInput {
  /** Raw `Authorization` header value (`Bearer ...`). */
  readonly authorization: string;
  /** Extracted printable ASCII Bearer token from the `Authorization` header. */
  readonly bearerToken: string;
  /** Incoming HTTP request undergoing Bearer gating before MCP dispatch. */
  readonly request: Request;
}

/**
 * Callback that verifies an HTTP Bearer token before MCP dispatch and returns a
 * `Result` containing the admitted `BasePermit` (or `null`/`undefined` on rejection).
 *
 * @example
 * ```ts
 * import { Result } from '@ontrails/core';
 * import type { McpBearerVerifyToken } from '@ontrails/mcp/fetch';
 *
 * const verifyToken: McpBearerVerifyToken = ({ bearerToken }) =>
 *   bearerToken === 'operator-secret'
 *     ? Result.ok({ id: 'operator', actors: [], scopes: ['ops:read'] })
 *     : Result.ok(null);
 * ```
 */
export type McpBearerVerifyToken = (
  input: McpBearerVerifyTokenInput
) =>
  | Result<BasePermit | null | undefined, Error>
  | Promise<Result<BasePermit | null | undefined, Error>>;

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
  /** HTTP-level Bearer token verification callback. */
  readonly verifyToken?: McpBearerVerifyToken | undefined;
}

/**
 * Enable non-OAuth HTTP Bearer authentication gating on an MCP fetch handler.
 *
 * Accepts an `AuthAdapter` from `@ontrails/permits` (such as
 * `createStaticBearerAdapter`), a {@link McpBearerVerifyToken} callback, a
 * {@link McpBearerAuthConfig} object, or `false` to disable. Missing or invalid
 * Bearer credentials are rejected with HTTP `401` and `WWW-Authenticate: Bearer`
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
  | false
  | AuthAdapter
  | McpBearerAuthConfig
  | McpBearerVerifyToken;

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
      readonly verifyToken: McpBearerVerifyToken;
    };

const BEARER_PREFIX = /^\s*Bearer(?:\s|$)/i;
const BEARER_HEADER = /^Bearer +([\u0021-\u007E]+)$/i;

const hasUnsafeRealmChar = (value: string): boolean => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.codePointAt(index);
    const ch = value[index];
    if (
      (code !== undefined && (code < 32 || code === 127 || code > 255)) ||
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
  typeof value.authenticate === 'function';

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
  let verifyToken: McpBearerVerifyToken | undefined;

  if (typeof bearerAuth === 'function') {
    verifyToken = bearerAuth;
  } else if (isAuthAdapter(bearerAuth)) {
    adapter = bearerAuth;
  } else if (isPlainBearerConfig(bearerAuth)) {
    realm = validateRealm(bearerAuth.realm);
    ({ adapter, verifyToken } = bearerAuth);
    if (adapter !== undefined && !isAuthAdapter(adapter)) {
      throw new ValidationError(
        'Invalid MCP bearerAuth.adapter; expected an AuthAdapter with authenticate()'
      );
    }
    if (adapter !== undefined && verifyToken !== undefined) {
      throw new ValidationError(
        'Configure either bearerAuth.adapter or bearerAuth.verifyToken, not both'
      );
    }
  } else {
    throw new ValidationError('Invalid MCP bearerAuth configuration');
  }

  if (options.resolvePermit !== undefined) {
    throw new ValidationError(
      'Cannot combine bearerAuth with top-level resolvePermit; configure bearerAuth.adapter or bearerAuth.verifyToken so HTTP Bearer verification stays distinct from per-message resolution'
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

  if (verifyToken === undefined) {
    throw new ValidationError(
      'MCP bearerAuth requires an AuthAdapter or verifyToken callback'
    );
  }

  return {
    realm,
    verifier: {
      kind: 'callback',
      resolvePermit: () =>
        Result.err(
          new AuthError('HTTP Bearer request was not pre-admitted', {
            context: { code: 'missing_credentials' },
          })
        ),
      verifyToken,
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
  verifyToken: McpBearerVerifyToken,
  request: Request,
  authorization: string,
  token: string,
  realm: string | undefined
): Promise<Result<BasePermit, Response>> => {
  let outcome: Result<BasePermit | null | undefined, Error>;
  try {
    outcome = await verifyToken({
      authorization,
      bearerToken: token,
      request,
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
              verifier.verifyToken,
              request,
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
