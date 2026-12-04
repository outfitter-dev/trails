import {
  classifyInboundRequest,
  isJSONRPCRequest,
  isJsonContentType,
  readRequestBody,
} from '@modelcontextprotocol/server';
import type { JSONRPCRequest } from '@modelcontextprotocol/server';
import { renderPublicSurfaceError } from '@ontrails/core';
import type { AnyTrail, BasePermit, Topo, Result } from '@ontrails/core';
import {
  deriveProtectedResourceMetadata,
  renderAuthCacheHeaders,
  resolveSurfaceAuthorization,
} from '@ontrails/permits';

import { deriveMcpTools } from './build.js';
import type { McpToolDefinition } from './build.js';
import { resolveMcpPermit } from './permit-resolution.js';
import type { CreateServerOptions } from './server.js';

/**
 * Public OAuth metadata for this MCP HTTP endpoint. Token verification remains in resolvePermit.
 *
 * @example
 * const oauth = { issuer: 'https://issuer.example', resource: 'https://api.example/mcp' };
 */
export interface McpOAuthOptions {
  readonly issuer: string;
  readonly authorizationServers?: readonly string[] | undefined;
  readonly resource: string;
}

interface PreparedMcpRequest {
  readonly response?: Response;
  readonly body?: unknown;
  readonly admission?: Result<BasePermit | undefined, Error>;
}

const selectTrail = (
  tool: McpToolDefinition | undefined,
  args: Record<string, unknown> | undefined,
  trails: ReadonlyMap<string, AnyTrail>
): AnyTrail | undefined => {
  const id =
    tool?.trailId ??
    (typeof args?.['trail'] === 'string' &&
    tool?.memberTrailIds?.includes(args['trail'])
      ? args['trail']
      : undefined);
  return id === undefined ? undefined : trails.get(id);
};

const decodedMcpName = (header: string): string | undefined => {
  const value = header.replaceAll(/^[ \t]+|[ \t]+$/gu, '');
  if (!value.startsWith('=?base64?') || !value.endsWith('?=')) {
    return value;
  }
  const encoded = value.slice(9, -2);
  if (
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(
      encoded
    )
  ) {
    return undefined;
  }
  try {
    const bytes = Uint8Array.from(atob(encoded), (character) =>
      character.codePointAt(0)
    );
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
};

const acceptsMcpAdmission = (
  request: Request,
  body: JSONRPCRequest
): boolean => {
  const protocolVersionHeader = request.headers.get('mcp-protocol-version');
  const mcpMethodHeader = request.headers.get('mcp-method');
  const mcpNameHeader = request.headers.get('mcp-name');
  const classification = classifyInboundRequest({
    body,
    httpMethod: request.method,
    ...(mcpMethodHeader === null ? {} : { mcpMethodHeader }),
    ...(mcpNameHeader === null ? {} : { mcpNameHeader }),
    ...(protocolVersionHeader === null ? {} : { protocolVersionHeader }),
  });
  if (classification.kind === 'reject') {
    return false;
  }
  if (classification.kind === 'legacy') {
    const accept = request.headers.get('accept');
    if (
      !accept?.includes('application/json') ||
      !accept.includes('text/event-stream')
    ) {
      return false;
    }
  } else if (
    classification.classification.revision !== '2026-07-28' ||
    protocolVersionHeader === null ||
    mcpMethodHeader === null ||
    (body.method === 'tools/call' &&
      (mcpNameHeader === null ||
        decodedMcpName(mcpNameHeader) !== body.params?.['name']))
  ) {
    // These validation checks are owned by the SDK after its public classifier.
    return false;
  }
  return true;
};

/** Resolve exposed tool identity and shared auth facts before HTTP dispatch. */
export const createMcpOAuth = (
  graph: Topo,
  options: CreateServerOptions,
  config: McpOAuthOptions
) => {
  const tools = deriveMcpTools(graph, options).unwrap();
  const toolMap = new Map(tools.map((tool) => [tool.name, tool]));
  const trails = new Map(graph.list().map((entry) => [entry.id, entry]));
  const exposedIds = new Set(
    tools.flatMap((tool) =>
      tool.trailId === undefined ? (tool.memberTrailIds ?? []) : [tool.trailId]
    )
  );
  const derived = deriveProtectedResourceMetadata({
    config: {
      issuer: config.issuer,
      ...(config.authorizationServers === undefined
        ? {}
        : { authorizationServers: config.authorizationServers }),
    },
    exposedTrails: graph.list().filter((entry) => exposedIds.has(entry.id)),
    resource: config.resource,
  }).unwrap();

  const endpointUrl = new URL(config.resource).href;
  return {
    metadata: (request: Request): Response | undefined =>
      request.method === 'GET' && request.url === derived.resourceMetadataUrl
        ? Response.json(derived.metadata, {
            headers: renderAuthCacheHeaders('public-metadata'),
          })
        : undefined,
    prepare: async (request: Request): Promise<PreparedMcpRequest> => {
      if (request.url !== endpointUrl) {
        return { response: new Response('Not found', { status: 404 }) };
      }
      if (
        request.method !== 'POST' ||
        !isJsonContentType(request.headers.get('content-type'))
      ) {
        return {};
      }
      // The SDK owns the parsing limit and protocol ladder. Preserve its rejection responses.
      let body: unknown;
      try {
        const read = await readRequestBody(request.clone());
        if (read.tooLarge) {
          return {};
        }
        body = JSON.parse(read.text);
      } catch {
        return {};
      }
      if (!isJSONRPCRequest(body) || !acceptsMcpAdmission(request, body)) {
        return { body };
      }
      const selected =
        body.method === 'tools/call'
          ? selectTrail(
              toolMap.get(String(body.params?.['name'])),
              body.params?.['arguments'] as Record<string, unknown> | undefined,
              trails
            )
          : undefined;
      if (selected === undefined) {
        return { body };
      }
      let admission: Result<BasePermit | undefined, Error>;
      try {
        admission = await resolveMcpPermit(options, {
          _meta: body.params?._meta,
          authorization: request.headers.get('authorization') ?? undefined,
        });
      } catch {
        return {
          response: Response.json(
            { error: { message: 'Internal server error' } },
            { headers: renderAuthCacheHeaders('permit-filtered'), status: 500 }
          ),
        };
      }
      const outcome = resolveSurfaceAuthorization({
        permit: admission,
        resourceMetadataUrl: derived.resourceMetadataUrl,
        trail: selected,
      });
      if (outcome.isErr()) {
        return { admission, body };
      }
      if (outcome.value.kind === 'authorized') {
        return { admission, body };
      }
      const { error, headers, status } = outcome.value;
      const rendered = renderPublicSurfaceError('mcp', error);
      return {
        response: Response.json(
          { error: { message: rendered.message } },
          { headers, status }
        ),
      };
    },
  };
};
