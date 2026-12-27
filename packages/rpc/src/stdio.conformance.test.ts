import { createRpcStdioHost } from './stdio.js';
import type { RpcStdioConnection, RpcStdioHost } from './stdio.js';
import { createRpcConformanceCases, runRpcConformance } from './testing.js';
import type {
  RpcConformanceConnection,
  RpcConformanceHost,
} from './testing.js';

const ignoreFailure = async (work: Promise<unknown>): Promise<void> => {
  try {
    await work;
  } catch {
    // The host reports why a connection ended.
  }
};

const NEWLINE = new TextEncoder().encode('\n');

const openConnection = async (
  host: RpcStdioHost
): Promise<{
  readonly client: RpcConformanceConnection;
  readonly server: RpcStdioConnection;
}> => {
  const input = new TransformStream<Uint8Array, Uint8Array>();
  const output = new TransformStream<Uint8Array, Uint8Array>();
  const server = await host.connect({
    input: input.readable,
    output: output.writable,
  });
  const writer = input.writable.getWriter();
  const queued: unknown[] = [];
  const waiters: ((value: unknown) => void)[] = [];
  const read = async (): Promise<void> => {
    const decoder = new TextDecoder();
    let text = '';
    for await (const chunk of output.readable) {
      text += decoder.decode(chunk, { stream: true });
      const lines = text.split('\n');
      text = lines.pop() ?? '';
      for (const line of lines) {
        const value: unknown = JSON.parse(line);
        const waiter = waiters.shift();
        if (waiter === undefined) {
          queued.push(value);
        } else {
          waiter(value);
        }
      }
    }
  };
  // The host drops output it could not deliver, which errors the stream.
  void ignoreFailure(read());
  return {
    client: {
      close: () => {
        void ignoreFailure(writer.close());
      },
      closed: server.closed,
      next: () => {
        const value = queued.shift();
        if (value !== undefined) {
          return Promise.resolve(value);
        }
        const pending = Promise.withResolvers<unknown>();
        waiters.push(pending.resolve);
        return pending.promise;
      },
      protocol: '',
      send: (frame) => {
        const bytes =
          typeof frame === 'string' ? new TextEncoder().encode(frame) : frame;
        // A refused connection stops reading, so a late write may reject.
        void writer.write(bytes).catch(() => {});
        void writer.write(NEWLINE).catch(() => {});
      },
    },
    server,
  };
};

const bearerToken = (
  headers: Readonly<Record<string, string>> | undefined
): string | undefined => headers?.['authorization']?.replace(/^Bearer /, '');

/** One process serves one client, so each connection is its own launch. */
const stdioHost: RpcConformanceHost = {
  framing: 'lines',
  name: '@ontrails/rpc/stdio',
  posture: 'in-process',
  start: (graph, options) => {
    const opened: RpcStdioConnection[] = [];
    const closeAll = async (): Promise<void> => {
      await Promise.all(opened.map((connection) => connection.close()));
    };
    return Promise.resolve({
      close: closeAll,
      connect: async (init) => {
        const host = createRpcStdioHost(graph, {
          ...options,
          launchCredentials: { token: bearerToken(init?.headers) },
        }).unwrap();
        const { client, server } = await openConnection(host);
        opened.push(server);
        return client;
      },
      drain: () => {
        void closeAll();
      },
    });
  },
};

runRpcConformance(stdioHost, createRpcConformanceCases());
