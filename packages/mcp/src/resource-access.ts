import { ProtocolError } from '@modelcontextprotocol/server';
import { Result, renderJsonRpcError } from '@ontrails/core';
import type { BasePermit } from '@ontrails/core';

import type { McpResourceDefinition } from './resources.js';

/** Verified caller and canonical resource descriptor, without invocation scopes. */
export interface AuthorizeMcpResourceReadInput {
  readonly permit: BasePermit | undefined;
  readonly resource: McpResourceDefinition;
}

/**
 * Authorize one resource URI for listing or reading.
 *
 * Return `Result.ok()` to allow it, or a `PermissionError` to deny it. Listing
 * omits denied resources; other errors fail the request. Direct reads report
 * the error through the shared JSON-RPC rendering. Omission means public reads.
 */
export type AuthorizeMcpResourceRead = (
  input: AuthorizeMcpResourceReadInput
) => Result<void, Error> | Promise<Result<void, Error>>;

/** Render expected failures and unexpected app exceptions through one public boundary. */
export const runMcpResourceRequest = async <T>(
  method: 'resources/read' | undefined,
  operation: () => Promise<Result<T, Error>>,
  uri?: string
): Promise<T> => {
  let result: Result<T, Error>;
  try {
    result = await operation();
  } catch (error) {
    result = Result.err(
      error instanceof Error ? error : new Error('MCP resource request failed')
    );
  }
  if (result.isErr()) {
    const error = renderJsonRpcError('mcp', result.error, method);
    // The protocol asks a missing-resource error to name the requested URI.
    const data =
      uri !== undefined && error.data?.category === 'not_found'
        ? { ...error.data, uri }
        : error.data;
    throw new ProtocolError(error.code, error.message, data);
  }
  return result.value;
};
