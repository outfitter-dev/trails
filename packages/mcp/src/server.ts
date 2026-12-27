/**
 * Surface helpers for exposing a topo over MCP.
 */

import { mergeCapabilities, Server } from '@modelcontextprotocol/server';
import type {
  ServerCapabilities,
  ServerContext,
  Transport,
} from '@modelcontextprotocol/server';
import { NotFoundError, PermissionError, Result } from '@ontrails/core';
import type {
  BaseSurfaceOptions,
  Layer,
  OverlayEnvelopeLike,
  ResourceOverrideMap,
  Topo,
  TrailContextInit,
} from '@ontrails/core';

import type { AssertedKindsPolicy } from '@ontrails/permits';

import { connectLegacyTransport } from './legacy-transport.js';
import { requestAdmission, requestAdmissions } from './request-admission.js';
import type {
  McpRequestAdmission,
  McpRequestAdmissions,
} from './request-admission.js';
import type {
  McpSurfaceTrailheadMap,
  McpExtra,
  ResolveMcpPermit,
  McpCredentialPosture,
} from './build.js';
import { deriveMcpToolRecords } from './build.js';
import type { McpProtocolView, McpToolRecord } from './output-rendering.js';
import { resolveMcpPermit } from './permit-resolution.js';
import { runMcpResourceRequest } from './resource-access.js';
import type { AuthorizeMcpResourceRead } from './resource-access.js';
import type { McpLaunchCredentials } from './launch-credentials.js';
import {
  parseGraphResourceUri,
  resolveGraphResourceRunner,
} from './graph-resources.js';
import type { McpGraphResourcesConfig } from './graph-resources.js';
import { asJson, buildMcpResources } from './resources.js';
import type {
  BuiltMcpResources,
  McpResourceContent,
  McpResourceDefinition,
  McpResourcesConfig,
} from './resources.js';

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

/**
 * Options for the tools, resources, identity and lifecycle of an MCP server.
 */
export interface CreateServerOptions extends BaseSurfaceOptions {
  /** Optional read policy; permission denials also omit URIs from resource lists. */
  readonly authorizeResourceRead?: AuthorizeMcpResourceRead | undefined;
  /**
   * Seeds execution context (logger, extensions). It never supplies identity:
   * a permit it returns is discarded. Use `launchCredentials` instead.
   */
  readonly createContext?:
    | (() => TrailContextInit | Promise<TrailContextInit>)
    | undefined;
  /** Custom extensions and list-change notifications for the installed handlers. */
  readonly capabilities?:
    | (Pick<ServerCapabilities, 'experimental' | 'extensions' | 'tools'> & {
        readonly resources?:
          | Pick<NonNullable<ServerCapabilities['resources']>, 'listChanged'>
          | undefined;
      })
    | undefined;
  readonly description?: string | undefined;
  /** Whether this server answers the modern `server/discover` probe. @default true */
  readonly enableDiscover?: boolean | undefined;
  /**
   * App-authored overlay envelopes (the same collection compile embeds in
   * `trails.lock`). The `surfaces` overlay's `mcp` bindings are the authored,
   * lockable default: list bindings become grouped trailhead tools and scalar
   * bindings become tool synonyms.
   */
  readonly overlays?: readonly OverlayEnvelopeLike[] | undefined;
  /**
   * Call-site trailhead map. Override-in-context by design: when both this
   * map and overlay `mcp` list bindings are present, the call-site map wins
   * at runtime.
   */
  readonly trailheads?: McpSurfaceTrailheadMap | undefined;
  readonly layers?: readonly Layer[] | undefined;
  readonly mcpResources?: McpResourcesConfig | false | undefined;
  readonly name?: string | undefined;
  /** Runs after a legacy client completes the MCP initialization handshake. */
  readonly onInitialized?: (() => void | Promise<void>) | undefined;
  /** Runs when the server's owned transport closes. */
  readonly onClose?: (() => void | Promise<void>) | undefined;
  /** Receives lifecycle hook failures after sync and async normalization. */
  readonly onError?:
    | ((error: Error, phase: McpLifecyclePhase) => void | Promise<void>)
    | undefined;
  readonly resources?: ResourceOverrideMap | undefined;
  readonly resolvePermit?: ResolveMcpPermit | undefined;
  /** See `DeriveMcpToolsOptions.credentialPosture`; the fetch entry forces `network`. */
  readonly credentialPosture?: McpCredentialPosture | undefined;
  /** See `DeriveMcpToolsOptions.launchCredentials`. */
  readonly launchCredentials?: McpLaunchCredentials | undefined;
  /** See `DeriveMcpToolsOptions.assertedKinds`. */
  readonly assertedKinds?: AssertedKindsPolicy | undefined;
  readonly version?: string | undefined;
}

/** Lifecycle phase supplied to `CreateServerOptions.onError`. */
export type McpLifecyclePhase = 'close' | 'initialized';

/** Custom server notification methods and their parameter objects. */
export type McpNotificationMap = Readonly<
  Record<string, Readonly<Record<string, unknown>>>
>;

type McpNotificationMapConstraint<Notifications> = {
  readonly [Method in keyof Notifications]: Readonly<Record<string, unknown>>;
};

/** A narrow notification emitter that does not expose the MCP SDK server. */
export interface McpNotificationHandle<
  Notifications extends McpNotificationMapConstraint<Notifications> =
    McpNotificationMap,
> {
  sendNotification<Method extends keyof Notifications & string>(
    method: Method,
    params: Notifications[Method]
  ): Promise<void>;
}

/** A portable MCP server lifecycle handle without the raw SDK server. */
export interface McpServerHandle<
  Notifications extends McpNotificationMapConstraint<Notifications> =
    McpNotificationMap,
> extends McpNotificationHandle<Notifications> {
  close(): Promise<void>;
  /** Connects a direct custom transport in the SDK's legacy protocol era. */
  connectLegacy(transport: Transport): Promise<void>;
}

// ---------------------------------------------------------------------------
// Internal: create MCP server with tool handlers
// ---------------------------------------------------------------------------

type ServerCredentials = Pick<McpExtra, 'authorization'> &
  McpRequestAdmission &
  McpRequestAdmissions;

type GraphResourceRun = NonNullable<McpToolRecord['execute']>;
type ResourceReadCall = Parameters<GraphResourceRun>[1];

interface GraphResourceReader {
  readonly config: McpGraphResourcesConfig;
  readonly execute: GraphResourceRun;
}

interface ServedMcpResources extends Readonly<
  Record<McpProtocolView, BuiltMcpResources>
> {
  readonly graph: GraphResourceReader | undefined;
}

/** Find what a resource URI names, without producing its text yet. */
const locateResource = (
  graph: GraphResourceReader | undefined,
  view: BuiltMcpResources,
  uri: string
): Result<
  {
    readonly read: (call: ResourceReadCall) => Promise<Result<string, Error>>;
    readonly resource: McpResourceDefinition;
  },
  Error
> => {
  const fixed = view.read(uri);
  const listed = view.list.find((candidate) => candidate.uri === uri);
  if (fixed !== undefined && listed !== undefined) {
    return Result.ok({
      read: () => Promise.resolve(Result.ok(fixed.text)),
      resource: listed,
    });
  }
  if (graph === undefined) {
    return Result.err(new NotFoundError(`Resource ${uri} not found`));
  }
  return parseGraphResourceUri(graph.config, uri).map(
    ({ input, resource }) => ({
      read: async (call) => {
        const facts = await graph.execute(input, call);
        return facts.map(asJson);
      },
      resource,
    })
  );
};

const readServedResource = async (
  served: ServedMcpResources,
  view: BuiltMcpResources,
  uri: string,
  call: ResourceReadCall & {
    readonly authorize: AuthorizeMcpResourceRead | undefined;
  }
): Promise<Result<{ contents: McpResourceContent[] }, Error>> => {
  const located = locateResource(served.graph, view, uri);
  if (located.isErr()) {
    return located;
  }
  const { read, resource } = located.value;
  const allowed = await call.authorize?.({ permit: call.permit, resource });
  if (allowed?.isErr()) {
    return allowed;
  }
  const text = await read(call);
  return text.map((value) => ({
    contents: [{ mimeType: resource.mimeType, text: value, uri }],
  }));
};

const errorFromUnknown = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

const reportLifecycleError = async (
  error: unknown,
  phase: McpLifecyclePhase,
  onError: CreateServerOptions['onError']
): Promise<void> => {
  const normalized = errorFromUnknown(error);
  if (onError === undefined) {
    // oxlint-disable-next-line trails-local/no-console-in-packages -- This is the explicit default sink for host lifecycle failures when no callback is configured.
    console.error(`MCP ${phase} lifecycle hook failed`, normalized);
    return;
  }
  try {
    await onError(normalized, phase);
  } catch (reporterError) {
    // oxlint-disable-next-line trails-local/no-console-in-packages -- A failed user-provided reporter must terminate at a non-recursive diagnostic sink.
    console.error(
      `MCP ${phase} lifecycle error reporter failed`,
      errorFromUnknown(reporterError)
    );
  }
};

const runLifecycleHook = async (
  hook: (() => void | Promise<void>) | undefined,
  phase: McpLifecyclePhase,
  onError: CreateServerOptions['onError']
): Promise<void> => {
  try {
    await hook?.();
  } catch (error) {
    await reportLifecycleError(error, phase, onError);
  }
};

const requestCredentials = (
  context: ServerContext,
  credentials?: ServerCredentials
): Pick<McpExtra, '_meta' | 'authorization'> & McpRequestAdmission => {
  const token = context.http?.authInfo?.token;
  const authorization =
    credentials?.authorization ??
    (token === undefined ? undefined : `Bearer ${token}`);
  const admission =
    credentials?.[requestAdmission] ??
    credentials?.[requestAdmissions]?.get(context.mcpReq.id);
  return {
    ...(admission === undefined ? {} : { [requestAdmission]: admission }),
    _meta: context.mcpReq._meta,
    ...(authorization === undefined ? {} : { authorization }),
  };
};

/**
 * Create an MCP Server instance and register all tools.
 *
 * When provided, `info.description` is forwarded to the MCP SDK as the
 * server's `instructions` field — the SDK's documented channel for
 * "optional instructions describing how to use the server and its features."
 */
const createSdkServer = (
  tools: readonly McpToolRecord[],
  info: {
    readonly name: string;
    readonly version: string;
    readonly description?: string | undefined;
  },
  mcpResources: ServedMcpResources | undefined,
  options: CreateServerOptions & { readonly graph?: Topo | undefined },
  credentials?: ServerCredentials
): Server => {
  const capabilities = mergeCapabilities(options.capabilities ?? {}, {
    ...(mcpResources === undefined ? {} : { resources: {} }),
    tools: {},
  });
  const server = new Server(
    { name: info.name, version: info.version },
    {
      capabilities,
      ...(info.description === undefined
        ? {}
        : { instructions: info.description }),
    }
  );
  if (options.onInitialized !== undefined) {
    server.oninitialized = () =>
      runLifecycleHook(options.onInitialized, 'initialized', options.onError);
  }
  if (options.onClose !== undefined) {
    // oxlint-disable-next-line unicorn/prefer-add-event-listener -- MCP SDK lifecycle callback property.
    server.onclose = () => {
      void runLifecycleHook(options.onClose, 'close', options.onError);
    };
  }
  if (options.enableDiscover === false) {
    server.removeRequestHandler('server/discover');
  }

  // Build a lookup map for tool dispatch
  const toolMap = new Map(tools.map((record) => [record.legacy.name, record]));
  const protocolView = (): McpProtocolView =>
    server.getNegotiatedProtocolVersion() === '2026-07-28'
      ? 'modern'
      : 'legacy';

  // Register tools/list handler
  // oxlint-disable-next-line require-await -- MCP SDK requires async handler
  server.setRequestHandler('tools/list', async () => {
    const view = protocolView();
    return {
      tools: tools.map((record) => {
        const tool = record[view];
        return {
          _meta: tool._meta,
          annotations: tool.annotations,
          description: tool.description,
          inputSchema: { ...tool.inputSchema, type: 'object' as const },
          name: tool.name,
          outputSchema: tool.outputSchema,
        };
      }),
    };
  });

  // Register tools/call handler
  server.setRequestHandler('tools/call', async (request, requestExtra) => {
    const record = toolMap.get(request.params.name);
    if (record === undefined) {
      return {
        content: [
          {
            text: `Unknown tool: ${request.params.name}`,
            type: 'text' as const,
          },
        ],
        isError: true,
      };
    }

    const tool = record[protocolView()];
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;
    const progressToken = requestExtra.mcpReq._meta?.progressToken;

    const sendProgress =
      progressToken === undefined
        ? undefined
        : async (current: number, total?: number, message?: string) => {
            await requestExtra.mcpReq.notify({
              method: 'notifications/progress',
              params: {
                progress: current,
                progressToken,
                ...(total === undefined ? {} : { total }),
                ...(message === undefined ? {} : { message }),
              },
            });
          };

    const extra = {
      ...requestCredentials(requestExtra, credentials),
      abortSignal: requestExtra.mcpReq.signal,
      progressToken,
      // Each HTTP request gets a new server, which did not see the handshake.
      protocolVersion:
        server.getNegotiatedProtocolVersion() ??
        requestExtra.http?.req?.headers.get('mcp-protocol-version') ??
        undefined,
      sendProgress,
    };

    const result = await tool.handler(args, extra);
    // Copy the readonly content list into the SDK result shape.
    return server.projectCallToolResult(
      { ...result, content: [...result.content] },
      tool.outputSchema
    );
  });

  if (mcpResources !== undefined) {
    server.setRequestHandler('resources/list', (_request, requestExtra) =>
      runMcpResourceRequest(undefined, async () => {
        const permit = await resolveMcpPermit(
          options,
          requestCredentials(requestExtra, credentials)
        );
        if (permit.isErr()) {
          return permit;
        }
        const resources = [];
        for (const resource of mcpResources[protocolView()].list) {
          if (options.authorizeResourceRead !== undefined) {
            const allowed = await options.authorizeResourceRead({
              permit: permit.value,
              resource,
            });
            if (allowed.isErr()) {
              if (allowed.error instanceof PermissionError) {
                continue;
              }
              return allowed;
            }
          }
          resources.push({
            description: resource.description,
            mimeType: resource.mimeType,
            name: resource.name,
            uri: resource.uri,
          });
        }
        return Result.ok({ resources });
      })
    );

    server.setRequestHandler('resources/read', (request, requestExtra) =>
      runMcpResourceRequest(
        'resources/read',
        async () => {
          const permit = await resolveMcpPermit(
            options,
            requestCredentials(requestExtra, credentials)
          );
          if (permit.isErr()) {
            return permit;
          }
          return await readServedResource(
            mcpResources,
            mcpResources[protocolView()],
            request.params.uri,
            {
              abortSignal: requestExtra.mcpReq.signal,
              authorize: options.authorizeResourceRead,
              permit: permit.value,
            }
          );
        },
        request.params.uri
      )
    );

    server.setRequestHandler(
      'resources/templates/list',
      (_request, requestExtra) =>
        runMcpResourceRequest(undefined, async () => {
          const permit = await resolveMcpPermit(
            options,
            requestCredentials(requestExtra, credentials)
          );
          return permit.map(() => ({
            resourceTemplates: [...mcpResources[protocolView()].templates],
          }));
        })
    );
  }

  return server;
};

// ---------------------------------------------------------------------------
// createServer
// ---------------------------------------------------------------------------

const assertSupportedCapabilities = ({
  capabilities,
  mcpResources,
}: CreateServerOptions): void => {
  if (!capabilities) {
    return;
  }
  // Only advertise standard methods for which Trails installs request handlers.
  // SDK hosts can register additional handlers and capabilities on createServer().
  for (const field of Object.keys(capabilities)) {
    if (!['experimental', 'extensions', 'tools', 'resources'].includes(field)) {
      throw new TypeError(
        `Unsupported MCP capability "${field}". Register its handler on createServer().`
      );
    }
  }
  if (mcpResources === false && capabilities.resources !== undefined) {
    throw new TypeError('MCP resource capabilities require enabled resources.');
  }
  for (const group of ['tools', 'resources'] as const) {
    for (const name of Object.keys(capabilities[group] ?? {})) {
      if (name !== 'listChanged') {
        throw new TypeError(`Unsupported MCP capability "${group}.${name}".`);
      }
    }
  }
};

/** Bind graph resources to their trail, or fail at server creation. */
const resolveGraphReader = (
  graph: Topo,
  tools: readonly McpToolRecord[],
  config: McpGraphResourcesConfig | undefined
): GraphResourceReader | undefined => {
  if (config === undefined) {
    return undefined;
  }
  const resolved = resolveGraphResourceRunner(graph, tools, config);
  if (resolved.isErr()) {
    throw resolved.error;
  }
  return { config, execute: resolved.value };
};

/** Build fresh portable server instances from one derived surface. @internal */
export const createServerFactory = (
  graph: Topo,
  options: CreateServerOptions = {}
): ((credentials?: ServerCredentials) => Server) => {
  assertSupportedCapabilities(options);
  const toolsResult = deriveMcpToolRecords(graph, {
    assertedKinds: options.assertedKinds,
    configValues: options.configValues,
    createContext: options.createContext,
    credentialPosture: options.credentialPosture,
    exclude: options.exclude,
    include: options.include,
    intent: options.intent,
    launchCredentials: options.launchCredentials,
    layers: options.layers,
    overlays: options.overlays,
    resolvePermit: options.resolvePermit,
    resources: options.resources,
    trailheads: options.trailheads,
    validate: options.validate,
  });

  if (toolsResult.isErr()) {
    throw toolsResult.error;
  }

  const mcpResources =
    options.mcpResources === false
      ? undefined
      : {
          graph: resolveGraphReader(
            graph,
            toolsResult.value,
            options.mcpResources?.graph
          ),
          legacy: buildMcpResources(
            toolsResult.value.map(({ legacy }) => legacy),
            options.mcpResources
          ),
          modern: buildMcpResources(
            toolsResult.value.map(({ modern }) => modern),
            options.mcpResources
          ),
        };

  // Resource handlers reconcile against the same graph the tools do.
  const resolutionOptions = { ...options, graph };
  return (credentials) =>
    createSdkServer(
      toolsResult.value,
      {
        description: options.description ?? graph.description,
        name: options.name ?? graph.name,
        version: options.version ?? graph.version ?? '0.1.0',
      },
      mcpResources,
      resolutionOptions,
      credentials
    );
};

/**
 * Build a server for custom MCP hosts. Use surface() for protocol-aware stdio.
 *
 * Derivation failures throw at this host bootstrap boundary after
 * deriveMcpTools has represented the framework failure as a Result.
 *
 * @example
 * ```ts
 * const server = createServer(graph, { name: 'demo' });
 * ```
 */
export const createServer = (
  graph: Topo,
  options: CreateServerOptions = {}
): Server => createServerFactory(graph, options)();

/**
 * Build a portable MCP server with narrow lifecycle and notification controls.
 *
 * @remarks Use `createServer()` only when a custom host needs direct access to
 * the underlying SDK server.
 *
 * @example
 * ```ts
 * const server = createMcpServer<{
 *   'notifications/acme/ready': { id: string };
 * }>(graph);
 * await server.connectLegacy(transport);
 * await server.sendNotification('notifications/acme/ready', { id: 'run-1' });
 * ```
 */
export const createMcpServer = <
  Notifications extends McpNotificationMapConstraint<Notifications> =
    McpNotificationMap,
>(
  graph: Topo,
  options: CreateServerOptions = {}
): McpServerHandle<Notifications> => {
  const factory = createServerFactory(graph, {
    ...options,
    enableDiscover: false,
  });
  let server = factory();
  return {
    close: () => server.close(),
    connectLegacy: async (transport) => {
      if (server.transport !== undefined) {
        throw new TypeError('MCP server is already connected');
      }
      try {
        await connectLegacyTransport(server, transport);
      } catch (error) {
        // A failed transport may never emit onclose. Discard its SDK state.
        server = factory();
        throw error;
      }
    },
    sendNotification: (method, params) =>
      server.notification({ method, params }),
  };
};
