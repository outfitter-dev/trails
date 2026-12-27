import { Result, TimeoutError } from '@ontrails/core';
import type { BasePermit, Topo } from '@ontrails/core';
import {
  hasLaunchCredentials,
  reconcileLaunchPermit,
  withoutSeededPermit,
} from '@ontrails/permits';
import type {
  AssertedKindsPolicy,
  LaunchCredentials,
  PermitVerifier,
} from '@ontrails/permits';

import { drainingNotification, RPC_CLOSE_CODES } from './connection.js';
import type { ResolveRpcPermit, RpcCloseCode } from './connection.js';
import { createRpcHandler } from './kernel.js';
import type { CreateRpcHandlerOptions, RpcHandler } from './kernel.js';
import { readLines } from './lines.js';
import type { JsonRpcFrame } from './protocol.js';

export { RPC_CLOSE_CODES } from './connection.js';
export type {
  ResolveRpcPermit,
  ResolveRpcPermitInput,
  RpcCloseCode,
} from './connection.js';

/**
 * Options for `createRpcStdioHost`: trail selection, the launch's credentials,
 * and size and call limits.
 */
export interface RpcStdioOptions extends CreateRpcHandlerOptions {
  /**
   * Host policy for a stated permit or the development permit. When omitted
   * they are admitted only if the app declares no `auth` resource, as on the
   * CLI.
   */
  readonly assertedKinds?: AssertedKindsPolicy | undefined;
  /**
   * Credentials from this process's own launch. One process serves one
   * client, so they become the connection's permit. `readLaunchCredentials`
   * from `@ontrails/permits` reads them from the arguments and environment.
   */
  readonly launchCredentials?: LaunchCredentials | undefined;
  /** Verifies `launchCredentials.token`, once, before the first call. */
  readonly resolvePermit?: ResolveRpcPermit | undefined;
  /** Largest accepted line in bytes. Defaults to 1 MiB. */
  readonly maxFrameBytes?: number | undefined;
  /** Unread outbound bytes past which the host closes 1013. Defaults to 16 MiB. */
  readonly backpressureHardLimitBytes?: number | undefined;
  /**
   * How long running calls may finish after the client closes its input,
   * before they are aborted. Defaults to 5000 milliseconds.
   */
  readonly inputClosedGraceMs?: number | undefined;
}

/** The two byte streams a stdio connection runs over. */
export interface RpcStdioStreams {
  /** What the client writes, usually this process's standard input. */
  readonly input: ReadableStream<Uint8Array>;
  /** What the client reads, usually this process's standard output. */
  readonly output: WritableStream<Uint8Array>;
}

/** Why a stdio connection ended. The client sees only the end of the output. */
export interface RpcStdioClose {
  readonly code: RpcCloseCode;
  /** The failure behind the close, such as a launch token nobody could verify. */
  readonly error?: Error | undefined;
  readonly reason: string;
}

/** One client on a pair of streams. */
export interface RpcStdioConnection {
  /** Send `trails.draining`, abort running calls and close 1001. */
  close(): Promise<void>;
  /** Resolves when the connection has ended and its last output is written. */
  readonly closed: Promise<RpcStdioClose>;
}

/** Newline-delimited host for the RPC kernel. */
export interface RpcStdioHost {
  /** Serve one client. Refused launch credentials close the connection 1008. */
  connect(streams: RpcStdioStreams): Promise<RpcStdioConnection>;
  readonly handler: RpcHandler;
}

/** Options for the stdio `surface` function. */
export interface SurfaceRpcStdioOptions
  extends RpcStdioOptions, Partial<RpcStdioStreams> {}

const DEFAULT_MAX_FRAME_BYTES = 1024 * 1024;
const DEFAULT_BACKPRESSURE_HARD_LIMIT = 16 * 1024 * 1024;
const DEFAULT_INPUT_CLOSED_GRACE_MS = 5000;
/** How long a closing host waits for the client to read the last output. */
const OUTPUT_FLUSH_MS = 1000;

const STOPPED_READING = 'client stopped reading';

const SEEDED_PERMIT_DIAGNOSTIC =
  '[ontrails:rpc] A createContext permit was discarded on the stdio surface. createContext seeds execution context, never identity; pass the permit or token in launchCredentials (see docs/migration/permit-identity.md).';

const toError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

/** Present the launch token to the resolver in the shape an upgrade request has. */
const launchVerifier = (
  resolve: ResolveRpcPermit | undefined
): PermitVerifier | undefined =>
  resolve === undefined
    ? undefined
    : async ({ bearerToken, requestId }) => {
        const authorization =
          bearerToken === undefined ? undefined : `Bearer ${bearerToken}`;
        const resolved = await resolve({
          authorization,
          bearerToken,
          headers: new Headers(
            authorization === undefined ? {} : { authorization }
          ),
          requestId,
        });
        return resolved.isErr() ? resolved : Result.ok(resolved.value ?? null);
      };

const resolveLaunchPermit = async (
  graph: Topo,
  options: RpcStdioOptions
): Promise<Result<BasePermit | undefined, Error>> => {
  const { launchCredentials } = options;
  if (!hasLaunchCredentials(launchCredentials)) {
    return Result.ok();
  }
  try {
    return await reconcileLaunchPermit({
      assertedKinds: options.assertedKinds,
      graph,
      launchCredentials,
      // The credential arrives on the launch command, as the CLI's does.
      surface: 'cli',
      verify: launchVerifier(options.resolvePermit),
    });
  } catch (error) {
    return Result.err(toError(error));
  }
};

/** Wait for work whose failure is reported elsewhere, or no longer matters. */
const ignoreFailure = async (work: Promise<unknown>): Promise<void> => {
  try {
    await work;
  } catch {
    // Reported where the failure can be acted on.
  }
};

const settleWithin = async (
  work: Iterable<Promise<unknown>>,
  timeoutMs: number
): Promise<void> => {
  const elapsed = Promise.withResolvers<undefined>();
  const timer = setTimeout(elapsed.resolve, timeoutMs);
  try {
    await Promise.race([Promise.all(work), elapsed.promise]);
  } finally {
    clearTimeout(timer);
  }
};

interface LineWriter {
  /** Settles once if the pipe closes or the reader stalls. */
  readonly failed: Promise<RpcStdioClose>;
  /**
   * Stop accepting frames, write what is queued and end the output. Returns the
   * reason when the client did not take all of it.
   */
  end(): Promise<Error | undefined>;
  send(frame: JsonRpcFrame): void;
}

/** Write one frame per line. */
const createLineWriter = (
  output: WritableStream<Uint8Array>,
  hardLimit: number
): LineWriter => {
  const writer = output.getWriter();
  const encoder = new TextEncoder();
  const failed = Promise.withResolvers<RpcStdioClose>();
  let open = true;
  let queuedBytes = 0;

  const fail = (close: RpcStdioClose): void => {
    if (open) {
      open = false;
      failed.resolve(close);
    }
  };

  const failStopped = (error: unknown): void => {
    fail({
      code: RPC_CLOSE_CODES.normal,
      error: toError(error),
      reason: STOPPED_READING,
    });
  };

  /** A client can stop reading while no write is pending to notice it. */
  const watch = async (): Promise<void> => {
    try {
      await writer.closed;
    } catch (error) {
      failStopped(error);
    }
  };
  void watch();

  const write = async (line: Uint8Array): Promise<void> => {
    queuedBytes += line.byteLength;
    try {
      await writer.write(line);
      queuedBytes -= line.byteLength;
    } catch (error) {
      failStopped(error);
    }
  };

  const flush = async (): Promise<Error | undefined> => {
    let outcome: Error | undefined = new TimeoutError(
      `The client did not read the last output within ${OUTPUT_FLUSH_MS} ms`
    );
    const ended = async (): Promise<void> => {
      try {
        await writer.close();
        outcome = undefined;
      } catch (error) {
        outcome = toError(error);
      }
    };
    await settleWithin([ended()], OUTPUT_FLUSH_MS);
    return outcome;
  };

  return {
    end: async () => {
      const deliverable = open;
      open = false;
      const undelivered = deliverable ? await flush() : undefined;
      // Drops what a stalled reader never took. Not awaited: it settles only
      // after the write in progress does, and that write may be the stalled one.
      void ignoreFailure(writer.abort());
      return undelivered;
    },
    failed: failed.promise,
    send: (frame) => {
      if (!open) {
        return;
      }
      void write(encoder.encode(`${JSON.stringify(frame)}\n`));
      if (queuedBytes > hardLimit) {
        fail({
          code: RPC_CLOSE_CODES.overload,
          reason: 'backpressure limit exceeded',
        });
      }
    },
  };
};

const openConnection = (
  handler: RpcHandler,
  permit: Result<BasePermit | undefined, Error>,
  streams: RpcStdioStreams,
  options: RpcStdioOptions
): RpcStdioConnection => {
  const state = handler.createState({
    permit: permit.isOk() ? permit.value : undefined,
  });
  const reader = streams.input.getReader();
  const writer = createLineWriter(
    streams.output,
    options.backpressureHardLimitBytes ?? DEFAULT_BACKPRESSURE_HARD_LIMIT
  );
  const running = new Set<Promise<void>>();
  const closed = Promise.withResolvers<RpcStdioClose>();
  let closing = false;

  const finish = async (close: RpcStdioClose): Promise<void> => {
    if (closing) {
      return;
    }
    closing = true;
    handler.disconnect(state);
    // Ending the read lets the process exit. Not awaited: a source can take any
    // time to clean up, and the client is waiting for the end of the output.
    void ignoreFailure(reader.cancel());
    const undelivered = await writer.end();
    if (undelivered === undefined) {
      closed.resolve(close);
      return;
    }
    closed.resolve({
      ...close,
      error: close.error ?? undelivered,
      // Not a clean end: the client left before it had every answer.
      reason:
        close.code === RPC_CLOSE_CODES.normal ? STOPPED_READING : close.reason,
    });
  };
  const finishOnFailedOutput = async (): Promise<void> => {
    await finish(await writer.failed);
  };
  void finishOnFailedOutput();

  const answer = async (line: string): Promise<void> => {
    try {
      // Cancellation and call limits key on the connection id, and the host
      // never sleeps, so every line can start from the first state.
      const step = await handler.handle(state, line, { send: writer.send });
      for (const frame of step.frames) {
        writer.send(frame);
      }
      for (const effect of step.effects) {
        await finish({ code: RPC_CLOSE_CODES.policy, reason: effect.reason });
      }
    } catch (error) {
      await finish({
        code: RPC_CLOSE_CODES.internal,
        error: toError(error),
        reason: 'connection kernel failure',
      });
    }
  };

  const track = async (call: Promise<void>): Promise<void> => {
    running.add(call);
    await call;
    running.delete(call);
  };

  const serve = async (): Promise<void> => {
    const maxBytes = options.maxFrameBytes ?? DEFAULT_MAX_FRAME_BYTES;
    try {
      for await (const line of readLines(reader, maxBytes)) {
        if (closing) {
          return;
        }
        if (line.kind === 'too-large') {
          await finish({
            code: RPC_CLOSE_CODES.tooLarge,
            reason: `line exceeds ${maxBytes} bytes`,
          });
          return;
        }
        void track(answer(line.text));
      }
    } catch (error) {
      await finish({
        code: RPC_CLOSE_CODES.internal,
        error: toError(error),
        reason: 'input failed',
      });
      return;
    }
    if (closing) {
      return;
    }
    await settleWithin(
      [Promise.race([Promise.all(running), closed.promise])],
      options.inputClosedGraceMs ?? DEFAULT_INPUT_CLOSED_GRACE_MS
    );
    await finish({
      code: RPC_CLOSE_CODES.normal,
      reason: 'client closed its input',
    });
  };

  if (permit.isErr()) {
    void finish({
      code: RPC_CLOSE_CODES.policy,
      error: permit.error,
      reason: 'authentication failed',
    });
  } else {
    void serve();
  }

  return {
    close: async () => {
      if (!closing) {
        writer.send(drainingNotification());
      }
      await finish({
        code: RPC_CLOSE_CODES.draining,
        reason: 'server draining',
      });
      await closed.promise;
    },
    closed: closed.promise,
  };
};

/**
 * Build the newline-delimited host for the RPC kernel without touching this
 * process's standard streams.
 *
 * One JSON-RPC message or batch rides per line of UTF-8 text, with the same
 * methods, limits and errors as the WebSocket host. The host runs in the
 * user's own process, so identity comes from `launchCredentials` and lasts for
 * the connection. A `createContext` permit is discarded.
 *
 * @example
 * ```ts
 * import { createRpcStdioHost } from '@ontrails/rpc/stdio';
 *
 * const host = createRpcStdioHost(graph).unwrap();
 * const connection = await host.connect({ input, output });
 * const { code, reason } = await connection.closed;
 * ```
 */
export const createRpcStdioHost = (
  graph: Topo,
  options: RpcStdioOptions = {}
): Result<RpcStdioHost, Error> => {
  const created = createRpcHandler(graph, {
    ...options,
    capabilities: { progress: true, ...options.capabilities },
    createContext: withoutSeededPermit(
      options.createContext,
      SEEDED_PERMIT_DIAGNOSTIC
    ),
  });
  if (created.isErr()) {
    return created;
  }
  const handler = created.value;
  return Result.ok({
    connect: async (streams) =>
      openConnection(
        handler,
        await resolveLaunchPermit(graph, options),
        streams,
        options
      ),
    handler,
  });
};

/**
 * This process's standard output as a stream that reports a closed pipe as a
 * failed write.
 *
 * It has no `close`, because nothing here can end the pipe before the process
 * exits: Bun writes through its own copy of the descriptor, which `end()` and
 * `destroy()` leave open. Closing descriptor 1 instead would let the next
 * opened file take that number and receive a stray `console.log`.
 */
const standardOutput = (): WritableStream<Uint8Array> => {
  process.stdout.on('error', () => {
    // Without a listener a closed pipe is an uncaught exception.
  });
  return new WritableStream({
    write: async (chunk) => {
      const written = Promise.withResolvers<number>();
      process.stdout.write(chunk, (failure) => {
        if (failure === null || failure === undefined) {
          written.resolve(chunk.byteLength);
        } else {
          written.reject(failure);
        }
      });
      await written.promise;
    },
  });
};

/**
 * Serve the RPC surface on this process's standard input and output.
 *
 * Standard output carries only JSON-RPC, so write anything else to standard
 * error. The connection ends when the client closes this process's input. The
 * client sees the output end only when this process exits, so exit on `closed`.
 * Refused launch credentials throw, so that a misconfigured launch fails
 * instead of serving anonymously.
 *
 * @example
 * ```ts
 * import { surface } from '@ontrails/rpc/stdio';
 *
 * const connection = await surface(graph);
 * await connection.closed;
 * ```
 */
export const surface = async (
  graph: Topo,
  options: SurfaceRpcStdioOptions = {}
): Promise<RpcStdioConnection> => {
  const { input, output, ...hostOptions } = options;
  const { handler } = createRpcStdioHost(graph, hostOptions).unwrap();
  const permit = await resolveLaunchPermit(graph, hostOptions);
  return openConnection(
    handler,
    Result.ok(permit.unwrap()),
    {
      input: input ?? Bun.stdin.stream(),
      output: output ?? standardOutput(),
    },
    hostOptions
  );
};
