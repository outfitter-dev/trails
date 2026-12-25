import {
  CancelledError,
  NetworkError,
  isPlainObject,
  Result,
  ValidationError,
} from '@ontrails/core';
import type { TrailsError } from '@ontrails/core';
import { isReservedRpcMethod, RPC_SUBPROTOCOL } from '@ontrails/rpc/protocol';

import { resolveTransportUrl } from './url.js';
import { decodeRemoteError } from './errors.js';
import { acceptsNoValue } from './schema.js';
import type { ClientTransport, ClientTransportRequest } from './types.js';

/** Function that opens the WebSocket used for a client call. */
export type CreateClientSocket = (
  url: string,
  protocols: string[]
) => WebSocket;

/**
 * Options for `webSocketTransport`: server address and how to open the socket.
 */
export interface WebSocketTransportOptions {
  readonly createSocket?: CreateClientSocket | undefined;
  readonly url: string | URL;
}

const REQUEST_ID = 1;

const validationError = (
  message: string,
  context: Record<string, unknown>
): ValidationError => new ValidationError(message, { context });

const protocolFailure = (
  message: string,
  context: Record<string, unknown>
): Result<never, TrailsError> =>
  Result.err(
    validationError(message, {
      reason: 'invalid_json_rpc_response',
      ...context,
    })
  );

const parseResponse = (
  text: string,
  noValue: boolean
): Result<
  { readonly done: false } | { readonly done: true; readonly value: unknown },
  TrailsError
> => {
  let frame: unknown;
  try {
    frame = JSON.parse(text);
  } catch {
    return protocolFailure('WebSocket surface returned invalid JSON', {});
  }
  if (!isPlainObject(frame) || frame['jsonrpc'] !== '2.0') {
    return protocolFailure(
      'WebSocket surface returned an invalid JSON-RPC frame',
      {}
    );
  }
  if (!('id' in frame)) {
    return typeof frame['method'] === 'string'
      ? Result.ok({ done: false })
      : protocolFailure('JSON-RPC notification omitted its method', {});
  }
  if (frame['id'] !== REQUEST_ID) {
    return protocolFailure('JSON-RPC response id did not match the request', {
      responseId: frame['id'],
    });
  }
  if ('result' in frame && !('error' in frame)) {
    return Result.ok({ done: true, value: frame['result'] });
  }
  // JSON drops an undefined `result`, so a trail whose output is no value
  // answers with neither member.
  if (noValue && !('result' in frame) && !('error' in frame)) {
    return Result.ok({ done: true, value: undefined });
  }
  const failure = frame['error'];
  if (!isPlainObject(failure) || 'result' in frame) {
    return protocolFailure(
      'JSON-RPC response has an invalid result envelope',
      {}
    );
  }
  const { code, message, data } = failure;
  if (typeof code !== 'number' || typeof message !== 'string') {
    return protocolFailure('JSON-RPC error has invalid code or message', {});
  }
  if (!isPlainObject(data)) {
    return Result.err(
      validationError(message, {
        code,
        reason: 'json_rpc_protocol_error',
      })
    );
  }
  return Result.err(
    decodeRemoteError({
      category: data['category'],
      code,
      message,
      name: data['name'],
      retryable: data['retryable'],
      surface: 'jsonRpc',
    })
  );
};

const defaultCreateSocket: CreateClientSocket = (url, protocols) =>
  new WebSocket(url, protocols);

/** Create a one-socket-per-call client for the Trails JSON-RPC surface. */
export const webSocketTransport = (
  options: WebSocketTransportOptions
): ClientTransport => ({
  call(request: ClientTransportRequest) {
    if (request.signal?.aborted === true) {
      return Promise.resolve(
        Result.err(new CancelledError('Client call was cancelled'))
      );
    }
    if (request.trail.jsonRpc !== true) {
      return Promise.resolve(
        Result.err(
          validationError('Trail has no generated JSON-RPC binding', {
            reason: 'missing_json_rpc_binding',
            trailId: request.trail.id,
          })
        )
      );
    }
    // JSON-RPC has no way to ask, and dropping the option would write.
    if (request.dryRun === true) {
      return Promise.resolve(
        Result.err(
          validationError('The jsonRpc transport cannot ask for a dry run', {
            code: 'dry_run_unsupported',
            trailId: request.trail.id,
          })
        )
      );
    }
    if (isReservedRpcMethod(request.trail.id)) {
      return Promise.resolve(
        Result.err(
          validationError('Trail id is reserved by the RPC protocol', {
            reason: 'reserved_json_rpc_method',
            trailId: request.trail.id,
          })
        )
      );
    }
    const resolvedUrl = resolveTransportUrl(options.url, 'ws');
    if (resolvedUrl.isErr()) {
      return Promise.resolve(resolvedUrl);
    }

    let socket: WebSocket;
    try {
      socket = (options.createSocket ?? defaultCreateSocket)(
        resolvedUrl.value.toString(),
        [RPC_SUBPROTOCOL]
      );
    } catch {
      return Promise.resolve(
        Result.err(new NetworkError('WebSocket client connection failed'))
      );
    }

    const pending = Promise.withResolvers<Result<unknown, TrailsError>>();
    const noValue = acceptsNoValue(request.trail.output);
    let sent = false;
    let settled = false;
    // These callbacks form a cleanup cycle and must be declared before assignment.
    // oxlint-disable prefer-const
    let onAbort: () => void;
    let onClose: (event: CloseEvent) => void;
    let onError: () => void;
    let onMessage: (event: MessageEvent) => void;
    let onOpen: () => void;
    // oxlint-enable prefer-const

    const cleanup = () => {
      request.signal?.removeEventListener('abort', onAbort);
      socket.removeEventListener('close', onClose);
      socket.removeEventListener('error', onError);
      socket.removeEventListener('message', onMessage);
      socket.removeEventListener('open', onOpen);
    };
    const finish = (result: Result<unknown, TrailsError>) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      pending.resolve(result);
      if (
        socket.readyState === WebSocket.CONNECTING ||
        socket.readyState === WebSocket.OPEN
      ) {
        socket.close(1000, 'call complete');
      }
    };
    onAbort = () => {
      try {
        if (sent && socket.readyState === WebSocket.OPEN) {
          socket.send(
            JSON.stringify({
              jsonrpc: '2.0',
              method: 'trails.cancel',
              params: { id: REQUEST_ID },
            })
          );
        }
      } catch {
        // A peer can disconnect between the state check and the send.
      }
      // Cancellation is local even if the remote implementation cannot stop.
      finish(Result.err(new CancelledError('Client call was cancelled')));
    };
    onClose = (event: CloseEvent) => {
      finish(
        Result.err(
          request.signal?.aborted === true
            ? new CancelledError('Client call was cancelled')
            : new NetworkError('WebSocket closed before the call completed', {
                context: { code: event.code },
              })
        )
      );
    };
    onError = () => {
      finish(
        Result.err(new NetworkError('WebSocket client connection failed'))
      );
    };
    onMessage = (event: MessageEvent) => {
      if (typeof event.data !== 'string') {
        finish(
          protocolFailure('WebSocket surface returned a non-text frame', {})
        );
        return;
      }
      const parsed = parseResponse(event.data, noValue);
      if (parsed.isErr()) {
        finish(parsed);
        return;
      }
      if (parsed.value.done) {
        finish(Result.ok(parsed.value.value));
      }
    };
    onOpen = () => {
      if (socket.protocol !== RPC_SUBPROTOCOL) {
        finish(
          protocolFailure('WebSocket surface selected the wrong subprotocol', {
            protocol: socket.protocol,
          })
        );
        return;
      }
      try {
        socket.send(
          JSON.stringify({
            id: REQUEST_ID,
            jsonrpc: '2.0',
            method: request.trail.id,
            params: request.input,
          })
        );
        sent = true;
        if (request.signal?.aborted === true) {
          onAbort();
        }
      } catch {
        finish(Result.err(new NetworkError('WebSocket client send failed')));
      }
    };

    request.signal?.addEventListener('abort', onAbort, { once: true });
    socket.addEventListener('close', onClose);
    socket.addEventListener('error', onError);
    socket.addEventListener('message', onMessage);
    socket.addEventListener('open', onOpen);
    return pending.promise;
  },
  surface: 'jsonRpc',
});
