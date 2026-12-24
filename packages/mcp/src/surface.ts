/** Protocol-aware stdio entry; portable HTTP consumers use @ontrails/mcp/fetch. */
import type { Topo } from '@ontrails/core';

import { createServerFactory } from './server.js';
import type {
  CreateServerOptions,
  McpNotificationHandle,
  McpNotificationMap,
} from './server.js';
import { connectStdio } from './stdio.js';

/**
 * Build a server for custom MCP hosts.
 * @example
 * ```ts
 * const server = createServer(graph);
 * ```
 */
export {
  createMcpServer,
  createServer,
  type CreateServerOptions,
  type McpLifecyclePhase,
  type McpNotificationHandle,
  type McpNotificationMap,
  type McpServerHandle,
} from './server.js';

/** A connected stdio MCP surface that can send notifications and be closed. */
export interface SurfaceMcpResult<
  Notifications extends {
    readonly [Method in keyof Notifications]: Readonly<Record<string, unknown>>;
  } = McpNotificationMap,
> extends McpNotificationHandle<Notifications> {
  readonly close: () => Promise<void>;
}

// ---------------------------------------------------------------------------
// surface
// ---------------------------------------------------------------------------

/**
 * Build MCP tools from a topo, create a server, and connect via stdio.
 *
 * @remarks Opens the MCP server on stdio. For custom transports, use
 * `createServer(graph)` with your own adapter.
 *
 * @example
 * ```ts
 * import { surface } from '@ontrails/mcp';
 *
 * await surface(graph, { name: 'demo' });
 * ```
 */
export const surface = async <
  Notifications extends {
    readonly [Method in keyof Notifications]: Readonly<Record<string, unknown>>;
  } = McpNotificationMap,
>(
  graph: Topo,
  options: CreateServerOptions = {}
): Promise<SurfaceMcpResult<Notifications>> => {
  const factory = createServerFactory(graph, options);
  let currentServer: ReturnType<typeof factory> | undefined;
  const connection = await connectStdio(
    () => {
      const server = factory();
      currentServer = server;
      return server;
    },
    { enableDiscover: options.enableDiscover }
  );
  return {
    close: () => connection.close(),
    sendNotification: (method, params) => {
      if (currentServer === undefined) {
        return Promise.reject(new Error('MCP server is not connected'));
      }
      return currentServer.notification({ method, params });
    },
  };
};
