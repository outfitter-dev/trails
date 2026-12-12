/** Protocol-aware MCP stdio serving through the official SDK. */

import type { McpServerFactory, Server } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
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

const withoutDiscover = (product: McpServerProduct): McpServerProduct => {
  const connect = product.connect.bind(product);
  product.connect = async (transport) => {
    await connect(transport);
    sdkServer(product).removeRequestHandler('server/discover');
  };
  return product;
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
  const serverFactory: McpServerFactory = enableDiscover
    ? factory
    : async (context) => withoutDiscover(await factory(context));
  return serveStdio(serverFactory, serveOptions);
};
