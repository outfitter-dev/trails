import { createMcpHandler } from '@modelcontextprotocol/server';
import type { Server } from '@modelcontextprotocol/server';
import type { BasePermit, Result, Topo } from '@ontrails/core';

import { renderAuthCacheHeaders } from '@ontrails/permits';

import { createMcpBearerAuth } from './bearer-auth.js';
import type {
  McpBearerAuthConfig,
  McpBearerAuthOptions,
  McpBearerVerifyToken,
  McpBearerVerifyTokenInput,
} from './bearer-auth.js';
import { createMcpFetchBoundary } from './fetch-boundary.js';
import type { McpFetchBoundaryOptions } from './fetch-boundary.js';
import { createServerFactory } from './server.js';
import type { CreateServerOptions } from './server.js';
import { createMcpOAuth } from './oauth.js';
import type { McpOAuthOptions } from './oauth.js';
import { requestAdmission, requestAdmissions } from './request-admission.js';

export type {
  McpBearerAuthConfig,
  McpBearerAuthOptions,
  McpBearerVerifyToken,
  McpBearerVerifyTokenInput,
  McpOAuthOptions,
};

/**
 * Options for the portable MCP HTTP entry, separate from runtime hosting.
 *
 * The entry always builds with the `network` credential posture: identity
 * enters only through `resolvePermit` or `bearerAuth`, a `createContext`
 * permit is discarded at runtime, and protected trails without a resolver are
 * refused at build time. The posture is not configurable here.
 */
export interface CreateMcpFetchHandlerOptions
  extends
    Omit<CreateServerOptions, 'credentialPosture'>,
    McpFetchBoundaryOptions {
  /** Require non-OAuth HTTP Bearer auth (`401` + `WWW-Authenticate: Bearer`) across all MCP methods. */
  readonly bearerAuth?: McpBearerAuthOptions | undefined;
  /** Enable protected-resource discovery and HTTP challenges for MCP tools. */
  readonly oauth?: McpOAuthOptions | undefined;
}

/** Portable request handler with teardown of active server instances and streams. */
export interface McpFetchHandler {
  readonly fetch: (request: Request) => Promise<Response>;
  readonly close: () => Promise<void>;
}

type RequestAdmissionEntry =
  | {
      readonly kind: 'per-message';
      readonly map: ReadonlyMap<
        string | number,
        Result<BasePermit | undefined, Error>
      >;
    }
  | {
      readonly kind: 'request';
      readonly result: Result<BasePermit | undefined, Error>;
    };

/**
 * Serve modern MCP and legacy stateless HTTP through one fresh server factory.
 *
 * Host and Origin checks run before SDK dispatch. Raw request authorization
 * reaches the existing permit resolver; this entry never fabricates SDK authInfo.
 *
 * @example
 * ```ts
 * import { createFetchHandler } from '@ontrails/mcp/fetch';
 * const mcp = createFetchHandler(graph);
 * const server = Bun.serve({ fetch: mcp.fetch });
 * // On shutdown: await mcp.close(); server.stop();
 * ```
 */
export const createFetchHandler = (
  graph: Topo,
  options: CreateMcpFetchHandlerOptions = {}
): McpFetchHandler => {
  const guard = createMcpFetchBoundary(options);
  const bearerAuth = createMcpBearerAuth({
    bearerAuth: options.bearerAuth,
    oauth: options.oauth,
    resolvePermit: options.resolvePermit,
  });
  const serverOptions: CreateServerOptions = {
    ...options,
    credentialPosture: 'network',
    ...(bearerAuth === undefined
      ? {}
      : { resolvePermit: bearerAuth.resolvePermit }),
  };
  const factory = createServerFactory(graph, serverOptions);
  const oauth =
    options.oauth === undefined
      ? undefined
      : createMcpOAuth(graph, serverOptions, options.oauth);
  const admissions = new WeakMap<Request, RequestAdmissionEntry>();
  const instances = new Set<Server>();
  let closed = false;
  const handler = createMcpHandler(
    (context) => {
      if (closed) {
        throw new Error('This MCP handler has been closed');
      }
      const authorization = context.requestInfo?.headers.get('authorization');
      const admission =
        context.requestInfo === undefined
          ? undefined
          : admissions.get(context.requestInfo);
      const server = factory({
        ...(authorization === null || authorization === undefined
          ? {}
          : { authorization }),
        ...(admission?.kind === 'request'
          ? { [requestAdmission]: admission.result }
          : {}),
        ...(admission?.kind === 'per-message'
          ? { [requestAdmissions]: admission.map }
          : {}),
      });
      instances.add(server);
      const previousOnClose = server.onclose;
      // oxlint-disable-next-line unicorn/prefer-add-event-listener -- SDK Server exposes onclose rather than EventTarget; preserve its callback.
      server.onclose = () => {
        instances.delete(server);
        previousOnClose?.();
      };
      return server;
    },
    { legacy: 'stateless' }
  );
  const applyPermitFilteredHeaders = (
    res: Response,
    method: string
  ): Response => {
    if (
      (oauth === undefined && bearerAuth === undefined) ||
      method !== 'POST'
    ) {
      return res;
    }
    const headers = new Headers(res.headers);
    for (const [name, value] of Object.entries(
      renderAuthCacheHeaders('permit-filtered')
    )) {
      headers.set(name, value);
    }
    return new Response(res.body, {
      headers,
      status: res.status,
      statusText: res.statusText,
    });
  };

  const prepareRequest = async (
    request: Request
  ): Promise<
    { readonly response: Response } | { readonly parsedBody: unknown }
  > => {
    const metadata = oauth?.metadata(request);
    if (metadata !== undefined) {
      return { response: metadata };
    }
    const bearerPrepared = bearerAuth
      ? await bearerAuth.prepare(request)
      : undefined;
    if (bearerPrepared?.response !== undefined) {
      return { response: bearerPrepared.response };
    }
    const oauthPrepared = oauth ? await oauth.prepare(request) : undefined;
    if (oauthPrepared?.response !== undefined) {
      return { response: oauthPrepared.response };
    }
    if (bearerPrepared?.admission !== undefined) {
      admissions.set(request, {
        kind: 'request',
        result: bearerPrepared.admission,
      });
    } else if (oauthPrepared?.admissions !== undefined) {
      admissions.set(request, {
        kind: 'per-message',
        map: oauthPrepared.admissions,
      });
    }
    return {
      parsedBody: bearerPrepared?.body ?? oauthPrepared?.body,
    };
  };

  return {
    close: async () => {
      closed = true;
      await handler.close();
      // SDK teardown tracks modern exchanges only; legacy instances need the same shutdown.
      await Promise.all([...instances].map((server) => server.close()));
      instances.clear();
    },
    fetch: async (request) => {
      const refused = guard(request);
      if (refused !== undefined) {
        return refused;
      }
      if (closed) {
        throw new Error('This MCP handler has been closed');
      }
      const prepared = await prepareRequest(request);
      if ('response' in prepared) {
        return prepared.response;
      }
      try {
        const response = await handler.fetch(
          request,
          prepared.parsedBody === undefined
            ? undefined
            : { parsedBody: prepared.parsedBody }
        );
        return applyPermitFilteredHeaders(response, request.method);
      } finally {
        admissions.delete(request);
      }
    },
  };
};
