import {
  classifyInboundRequest,
  isJSONRPCRequest,
  isInitializeRequest,
  SUPPORTED_PROTOCOL_VERSIONS,
  isJsonContentType,
  readRequestBody,
  deserializeMessage,
  PROTOCOL_VERSION_META_KEY,
  CLIENT_INFO_META_KEY,
  CLIENT_CAPABILITIES_META_KEY,
  LOG_LEVEL_META_KEY,
} from '@modelcontextprotocol/server';
import type { JSONRPCMessage } from '@modelcontextprotocol/server';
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
  readonly admissions?: ReadonlyMap<
    string | number,
    Result<BasePermit | undefined, Error>
  >;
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

const parseAdmissionMessages = (
  body: unknown
): readonly JSONRPCMessage[] | undefined => {
  try {
    const messages = (Array.isArray(body) ? body : [body]).map((message) =>
      deserializeMessage(JSON.stringify(message))
    );
    return messages.length <= 100 &&
      !(messages.length > 1 && messages.some(isInitializeRequest))
      ? messages
      : undefined;
  } catch {
    return undefined;
  }
};

const hasDuplicateRequestIds = (
  messages: readonly JSONRPCMessage[]
): boolean => {
  const ids = messages.filter(isJSONRPCRequest).map(({ id }) => id);
  return new Set(ids).size !== ids.length;
};

const reservedEnvelopeKeys = new Set([
  PROTOCOL_VERSION_META_KEY,
  CLIENT_INFO_META_KEY,
  CLIENT_CAPABILITIES_META_KEY,
  LOG_LEVEL_META_KEY,
]);

const applicationMeta = (
  meta: Readonly<Record<string, unknown>> | undefined
): Readonly<Record<string, unknown>> | undefined => {
  if (meta === undefined) {
    return undefined;
  }
  const entries = Object.entries(meta).filter(
    ([key]) => !reservedEnvelopeKeys.has(key)
  );
  if (entries.length === Object.keys(meta).length) {
    return meta;
  }
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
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
    const bytes = Uint8Array.from(
      atob(encoded),
      (character) => character.codePointAt(0) ?? 0
    );
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
};

const acceptsMcpAdmission = (request: Request, body: unknown): boolean => {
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
    if (
      protocolVersionHeader !== null &&
      !SUPPORTED_PROTOCOL_VERSIONS.includes(protocolVersionHeader)
    ) {
      return false;
    }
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
    (classification.message.method === 'tools/call' &&
      (mcpNameHeader === null ||
        decodedMcpName(mcpNameHeader) !==
          classification.message.params?.['name']))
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
      if (!acceptsMcpAdmission(request, body)) {
        return { body };
      }
      const messages = parseAdmissionMessages(body);
      if (messages === undefined) {
        return { body };
      }
      const admissions = new Map<
        string | number,
        Result<BasePermit | undefined, Error>
      >();
      if (hasDuplicateRequestIds(messages)) {
        return {
          response: Response.json(
            { error: { message: 'Duplicate request ID in MCP batch' } },
            { status: 400 }
          ),
        };
      }
      for (const message of messages) {
        if (!isJSONRPCRequest(message) || message.method !== 'tools/call') {
          continue;
        }
        const selected = selectTrail(
          toolMap.get(String(message.params?.['name'])),
          message.params?.['arguments'] as Record<string, unknown> | undefined,
          trails
        );
        if (selected === undefined) {
          continue;
        }
        let admission: Result<BasePermit | undefined, Error>;
        try {
          admission = await resolveMcpPermit(
            { ...options, graph },
            {
              _meta: applicationMeta(message.params?._meta),
              authorization: request.headers.get('authorization') ?? undefined,
            }
          );
        } catch {
          return {
            response: Response.json(
              { error: { message: 'Internal server error' } },
              {
                headers: renderAuthCacheHeaders('permit-filtered'),
                status: 500,
              }
            ),
          };
        }
        admissions.set(message.id, admission);
        const outcome = resolveSurfaceAuthorization({
          permit: admission,
          resourceMetadataUrl: derived.resourceMetadataUrl,
          trail: selected,
        });
        if (outcome.isOk() && outcome.value.kind === 'challenge') {
          const { error, headers, status } = outcome.value;
          const rendered = renderPublicSurfaceError('mcp', error);
          return {
            response: Response.json(
              { error: { message: rendered.message } },
              { headers, status }
            ),
          };
        }
      }
      return { admissions, body };
    },
  };
};
