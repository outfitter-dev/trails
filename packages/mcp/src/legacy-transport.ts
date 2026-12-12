import type { Server, Transport } from '@modelcontextprotocol/server';

/** Close partial legacy connections at both the stdio and custom host boundaries. */
export const connectLegacyTransport = async (
  product: Pick<Server, 'connect' | 'close'>,
  transport: Transport
): Promise<void> => {
  // The SDK attaches the transport before starting it. On failure the
  // caller never receives a handle, so this boundary still owns teardown.
  try {
    await product.connect(transport);
  } catch (startError) {
    try {
      await product.close();
    } catch (closeError) {
      const failure = new AggregateError(
        [startError, closeError],
        'Legacy MCP startup and cleanup failed',
        { cause: startError }
      );
      throw failure;
    }
    throw startError;
  }
};
