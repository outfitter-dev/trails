import type { BasePermit, Result } from '@ontrails/core';

import type { JsonRpcFrame } from './protocol.js';

/**
 * Close codes for connection-level failures, shared by every host.
 *
 * Trail failures never close the connection; they answer as JSON-RPC errors.
 * The WebSocket host sends the code to the client. Stdio has no close frame,
 * so the stdio host reports the code to the program that runs it. These codes
 * settle the connection mapping that ADR-0026 deferred.
 */
export const RPC_CLOSE_CODES = {
  /** Server draining, sent after `trails.draining`. */
  draining: 1001,
  /** Internal failure in the connection kernel. */
  internal: 1011,
  /** Normal close, including client hangup. */
  normal: 1000,
  /** Backpressure or overload; resume from the cursor. */
  overload: 1013,
  /** Authentication or policy failure. */
  policy: 1008,
  /** Unparseable frame (binary, wrong subprotocol). */
  protocol: 1002,
  /** Frame over the configured size limit. */
  tooLarge: 1009,
} as const;

/** Close codes an RPC host can use. */
export type RpcCloseCode =
  (typeof RPC_CLOSE_CODES)[keyof typeof RPC_CLOSE_CODES];

/**
 * Credentials the host read before it opened the connection: the upgrade
 * request's headers on WebSocket, the launch token on stdio. Verification
 * belongs to the resolver.
 */
export interface ResolveRpcPermitInput {
  readonly authorization?: string | undefined;
  readonly bearerToken?: string | undefined;
  readonly headers: Headers;
  readonly requestId?: string | undefined;
}

/** Function that turns the credentials a host read into a connection permit. */
export type ResolveRpcPermit = (
  input: ResolveRpcPermitInput
) =>
  | Promise<Result<BasePermit | null | undefined, Error>>
  | Result<BasePermit | null | undefined, Error>;

/** The last message a client gets before the host closes the connection. */
export const drainingNotification = (): JsonRpcFrame => ({
  jsonrpc: '2.0',
  method: 'trails.draining',
});
