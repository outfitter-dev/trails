/**
 * MCP integration test harness.
 *
 * Builds an MCP server from a graph and drives its public protocol handlers
 * over an in-memory transport.
 */

import { createServer, resolveMcpPermit } from '@ontrails/mcp';
import type { DeriveMcpToolsOptions, McpExtra } from '@ontrails/mcp';
import { Result } from '@ontrails/core';
import type { Topo } from '@ontrails/core';

/** Options for creating an MCP harness. */
export interface McpHarnessOptions extends DeriveMcpToolsOptions {
  readonly extra?: Partial<McpExtra> | undefined;
  readonly graph: Topo;
}

/** A test harness for MCP tools. */
export interface McpHarness {
  /** Call an MCP tool by name with arguments. */
  callTool(
    name: string,
    args: Record<string, unknown>
  ): Promise<McpHarnessResult>;
  /** Close the in-memory protocol connection. */
  close(): Promise<void>;
  /** Call the public MCP `tools/list` discovery method. */
  listTools(): Promise<readonly McpHarnessTool[]>;
}

/** A tool the MCP harness lists, as an MCP client would see it. */
export interface McpHarnessTool {
  readonly _meta?: Record<string, unknown> | undefined;
  readonly description?: string | undefined;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly name: string;
  readonly outputSchema?: Readonly<Record<string, unknown>> | undefined;
}

/** The result of an MCP harness tool invocation. */
export interface McpHarnessResult {
  readonly content: unknown;
  readonly isError: boolean;
  readonly meta?: Record<string, unknown> | undefined;
  readonly structuredContent?: Record<string, unknown> | undefined;
}

interface ProtocolMessage {
  readonly error?: unknown;
  readonly id?: number | string | null;
  readonly jsonrpc: '2.0';
  readonly method?: string;
  readonly params?: Record<string, unknown>;
  readonly result?: unknown;
}

interface HarnessTransport {
  close(): Promise<void>;
  onclose?: (() => void) | undefined;
  onerror?: ((error: Error) => void) | undefined;
  onmessage?: ((message: ProtocolMessage) => void | Promise<void>) | undefined;
  send(message: ProtocolMessage): Promise<void>;
  start(): Promise<void>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const errorFromUnknown = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

const errorFromAbortSignal = (abortSignal: AbortSignal | undefined): Error =>
  errorFromUnknown(abortSignal?.reason ?? 'MCP harness request aborted');

// ---------------------------------------------------------------------------
// createMcpHarness
// ---------------------------------------------------------------------------

/**
 * Create an MCP harness for integration testing.
 *
 * Builds an MCP server from the graph's topo and provides `listTools()` and
 * `callTool()` over an in-memory protocol transport.
 *
 * ```ts
 * import { createMcpHarness } from '@ontrails/testing/mcp';
 *
 * const harness = createMcpHarness({ graph });
 * const result = await harness.callTool("myapp_entity_show", { name: "Alpha" });
 * expect(result.isError).toBe(false);
 * await harness.close();
 * ```
 */
export const createMcpHarness = (options: McpHarnessOptions): McpHarness => {
  const { extra, graph, ...deriveOptions } = options;
  // A host permit is trusted host policy, not a verified credential. Routing it
  // through resolvePermit would stamp it `verified`, so on the host posture it
  // is a launch credential, admitted as `asserted`, and the resolver reports
  // absence so the permit keeps its precedence over a request bearer.
  const hostPermit =
    deriveOptions.credentialPosture === 'network' ? undefined : extra?.permit;
  // A launch token with no verifier must fail as it does on a real server, so
  // the harness adds no resolver that would hide the missing one.
  const unverifiableLaunchToken =
    hostPermit === undefined &&
    deriveOptions.launchCredentials?.token !== undefined &&
    deriveOptions.resolvePermit === undefined;
  const server = createServer(graph, {
    ...deriveOptions,
    ...(hostPermit === undefined
      ? {}
      : {
          assertedKinds: { allow: true, name: 'mcp-harness' },
          launchCredentials: { permit: hostPermit },
        }),
    // The in-memory protocol has no HTTP header channel. Reconcile the same
    // caller candidates as a real tool, including when no verifier is supplied.
    // The server reconciles launch credentials itself, and hands a launch
    // token to this resolver as `authorization`.
    resolvePermit: unverifiableLaunchToken
      ? undefined
      : ({ _meta, authorization }) =>
          hostPermit === undefined
            ? resolveMcpPermit(
                { ...deriveOptions, launchCredentials: undefined },
                { _meta, authorization: authorization ?? extra?.authorization }
              )
            : Result.ok(null),
  });
  let nextId = 0;
  const pending = new Map<
    number,
    {
      readonly reject: (reason: unknown) => void;
      readonly resolve: (value: ProtocolMessage) => void;
    }
  >();
  const transport: HarnessTransport = {
    close: async () => transport.onclose?.(),
    send: async (message) => {
      if (
        message.method === 'notifications/progress' &&
        isRecord(message.params) &&
        typeof message.params['progress'] === 'number'
      ) {
        const { message: note, progress, total } = message.params;
        await extra?.sendProgress?.(
          progress,
          typeof total === 'number' ? total : undefined,
          typeof note === 'string' ? note : undefined
        );
        return;
      }
      if (typeof message.id !== 'number') {
        return;
      }
      const waiter = pending.get(message.id);
      if (waiter === undefined) {
        return;
      }
      pending.delete(message.id);
      if (message.error === undefined) {
        waiter.resolve(message);
      } else {
        waiter.reject(message.error);
      }
    },
    start: () => Promise.resolve(),
  };

  const sendCancellation = async (
    id: number,
    abortSignal: AbortSignal | undefined
  ): Promise<void> => {
    try {
      await transport.onmessage?.({
        jsonrpc: '2.0',
        method: 'notifications/cancelled',
        params: { reason: String(abortSignal?.reason), requestId: id },
      });
    } catch (error) {
      transport.onerror?.(errorFromUnknown(error));
    }
  };

  const rawRequest = async (
    method: string,
    params: Record<string, unknown> = {},
    abortSignal?: AbortSignal
  ): Promise<ProtocolMessage> => {
    if (abortSignal?.aborted) {
      throw errorFromAbortSignal(abortSignal);
    }
    nextId += 1;
    const id = nextId;
    const response = Promise.withResolvers<ProtocolMessage>();
    pending.set(id, response);
    const onAbort = (): void => {
      pending.delete(id);
      response.reject(errorFromAbortSignal(abortSignal));
      void sendCancellation(id, abortSignal);
    };
    abortSignal?.addEventListener('abort', onAbort, { once: true });
    try {
      await transport.onmessage?.({ id, jsonrpc: '2.0', method, params });
      return await response.promise;
    } finally {
      abortSignal?.removeEventListener('abort', onAbort);
      pending.delete(id);
    }
  };

  const notify = async (
    method: string,
    params: Record<string, unknown> = {}
  ): Promise<void> => {
    await transport.onmessage?.({ jsonrpc: '2.0', method, params });
  };

  let connected: Promise<void> | undefined;
  const connect = (): Promise<void> => {
    connected ??= (async () => {
      await server.connect(
        transport as unknown as Parameters<typeof server.connect>[0]
      );
      await rawRequest('initialize', {
        capabilities: {},
        clientInfo: { name: '@ontrails/testing', version: '1' },
        protocolVersion: '2026-07-28',
      });
      await notify('notifications/initialized');
    })();
    return connected;
  };

  const request = async (
    method: string,
    params: Record<string, unknown> = {},
    abortSignal?: AbortSignal
  ): Promise<unknown> => {
    await connect();
    const response = await rawRequest(method, params, abortSignal);
    return response.result;
  };

  return {
    async callTool(
      name: string,
      args: Record<string, unknown>
    ): Promise<McpHarnessResult> {
      const meta = {
        ...extra?._meta,
        ...(extra?.progressToken === undefined
          ? {}
          : { progressToken: extra.progressToken }),
      };
      const result = await request(
        'tools/call',
        {
          ...(Object.keys(meta).length === 0 ? {} : { _meta: meta }),
          arguments: args,
          name,
        },
        extra?.abortSignal
      );
      if (!isRecord(result)) {
        throw new Error('MCP harness: tools/call returned an invalid result');
      }

      return {
        content: result['content'],
        isError: result['isError'] === true,
        meta: isRecord(result['_meta']) ? result['_meta'] : undefined,
        structuredContent: isRecord(result['structuredContent'])
          ? result['structuredContent']
          : undefined,
      };
    },
    close: async () => {
      await server.close();
    },
    listTools: async () => {
      const result = await request('tools/list');
      if (!isRecord(result) || !Array.isArray(result['tools'])) {
        throw new Error('MCP harness: tools/list returned an invalid result');
      }
      return result['tools'].filter(
        (tool): tool is McpHarnessTool =>
          isRecord(tool) &&
          typeof tool['name'] === 'string' &&
          isRecord(tool['inputSchema'])
      );
    },
  };
};
