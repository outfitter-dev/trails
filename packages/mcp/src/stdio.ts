/** Protocol-aware MCP stdio serving through the official SDK. */

import type {
  McpServerFactory,
  Server,
  Transport,
} from '@modelcontextprotocol/server';
import {
  serveStdio,
  StdioServerTransport,
} from '@modelcontextprotocol/server/stdio';
import type {
  ServeStdioOptions,
  StdioServerHandle,
} from '@modelcontextprotocol/server/stdio';

/** Options for Trails' protocol-aware stdio connection. */
export interface ConnectStdioOptions extends ServeStdioOptions {
  /** Whether to answer the modern `server/discover` probe. @default true */
  readonly enableDiscover?: boolean | undefined;
}

type McpServerProduct = Awaited<ReturnType<McpServerFactory>>;

const sdkServer = (product: McpServerProduct): Server =>
  'server' in product ? product.server : product;

const connectLegacyStdio = async (
  factory: McpServerFactory,
  options: ServeStdioOptions
): Promise<StdioServerHandle> => {
  if (options.legacy === 'reject') {
    throw new TypeError(
      'enableDiscover: false requires legacy stdio serving; legacy: reject is incompatible'
    );
  }
  const transport: Transport = options.transport ?? new StdioServerTransport();
  const product = await factory({ era: 'legacy' });
  sdkServer(product).removeRequestHandler('server/discover');
  if (options.onerror !== undefined) {
    const { onerror } = transport;
    // oxlint-disable-next-line unicorn/prefer-add-event-listener -- MCP Transport exposes callback properties rather than EventTarget.
    transport.onerror = (error) => {
      onerror?.(error);
      options.onerror?.(error);
    };
  }
  await product.connect(transport);
  return { close: () => product.close() };
};

/**
 * Serve stdio using a fresh server factory for protocol-era selection.
 *
 * The SDK may create a discovery probe before pinning a connection instance.
 * Returning one previously connected server from the factory is unsupported.
 *
 * @example
 * ```ts
 * import { connectStdio, createServer } from '@ontrails/mcp';
 *
 * const connection = await connectStdio(() => createServer(graph));
 * await connection.close();
 * ```
 */
export const connectStdio = async (
  factory: McpServerFactory,
  options: ConnectStdioOptions = {}
): Promise<StdioServerHandle> => {
  const { enableDiscover = true, ...serveOptions } = options;
  return enableDiscover
    ? serveStdio(factory, serveOptions)
    : connectLegacyStdio(factory, serveOptions);
};
