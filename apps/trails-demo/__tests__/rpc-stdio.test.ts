import { expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';

import { deriveRpcMethods } from '@ontrails/rpc';
import { surface } from '@ontrails/rpc/websocket';

import { graph } from '../src/app.js';

const ENTRY = fileURLToPath(new URL('../src/rpc.ts', import.meta.url));

/** The trails a caller without a permit can see; the network host refuses to serve the rest. */
const publicTrails = deriveRpcMethods(graph)
  .unwrap()
  .trails.filter(
    (entry) => entry.permit === undefined || entry.permit === 'public'
  )
  .map((entry) => entry.trailId);

const requests = [
  { id: 1, jsonrpc: '2.0', method: 'search', params: { query: 'nobody' } },
  { id: 2, jsonrpc: '2.0', method: 'entity.show', params: { name: 'nobody' } },
  { id: 3, jsonrpc: '2.0', method: 'entity.show', params: { name: 7 } },
  { id: 4, jsonrpc: '2.0', method: 'entity.nope', params: {} },
  { id: 5, jsonrpc: '1.0', method: 'entity.show' },
];

const callOverStdio = async (
  frames: readonly unknown[],
  args: readonly string[] = []
): Promise<{
  readonly exitCode: number;
  readonly responses: readonly unknown[];
  readonly stderr: string;
}> => {
  const child = Bun.spawn([process.execPath, ENTRY, ...args], {
    stderr: 'pipe',
    stdin: new Blob([
      frames.map((frame) => `${JSON.stringify(frame)}\n`).join(''),
    ]),
    stdout: 'pipe',
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited,
  ]);
  const responses = stdout
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line): unknown => JSON.parse(line));
  return { exitCode, responses, stderr };
};

const callOverWebSocket = async (
  frames: readonly unknown[]
): Promise<readonly unknown[]> => {
  const running = await surface(graph, {
    hostname: '127.0.0.1',
    include: publicTrails,
    port: 0,
  });
  try {
    const socket = new WebSocket(running.url, ['trails.v1']);
    const responses: unknown[] = [];
    const answered = Promise.withResolvers<undefined>();
    socket.addEventListener('message', (event) => {
      responses.push(JSON.parse(String(event.data)));
      if (responses.length === frames.length) {
        answered.resolve();
      }
    });
    socket.addEventListener('close', () => answered.resolve());
    socket.addEventListener('open', () => {
      for (const frame of frames) {
        socket.send(JSON.stringify(frame));
      }
    });
    await answered.promise;
    return [...responses];
  } finally {
    await running.close();
  }
};

/** Calls run at once on both hosts, so answers may arrive in any order. */
const byId = (responses: readonly unknown[]): readonly string[] =>
  responses.map((response) => JSON.stringify(response)).toSorted();

test('stdio answers the demo trails and their errors as the WebSocket host does', async () => {
  const [stdio, webSocket] = await Promise.all([
    callOverStdio(requests),
    callOverWebSocket(requests),
  ]);
  expect(stdio.exitCode).toBe(0);
  expect(stdio.responses).toHaveLength(requests.length);
  expect(byId(stdio.responses)).toEqual(byId(webSocket));
});

test('a permit stated at launch covers the calls that need one', async () => {
  const add = {
    id: 1,
    jsonrpc: '2.0',
    method: 'entity.add',
    params: { name: 'Stdio', type: 'tool' },
  };
  const permit = JSON.stringify({ id: 'demo', scopes: ['entity:write'] });
  const [anonymous, permitted] = await Promise.all([
    callOverStdio([add]),
    callOverStdio([add], ['--permit', permit]),
  ]);
  expect(anonymous.responses).toMatchObject([
    { error: { data: { category: 'permission' } }, id: 1 },
  ]);
  expect(permitted.responses).toMatchObject([
    { id: 1, result: { name: 'Stdio' } },
  ]);
});

test('a launch token nobody can verify stops the process', async () => {
  const refused = await callOverStdio([], ['--token', 'unverifiable']);
  expect(refused.exitCode).not.toBe(0);
  expect(refused.responses).toEqual([]);
  expect(refused.stderr).toContain('launchCredentials.token');
});

test('exits with an error when the connection breaks', async () => {
  const { exitCode, responses, stderr } = await callOverStdio([
    { id: 1, method: 'x'.repeat(2 * 1024 * 1024) },
  ]);
  expect(responses).toEqual([]);
  expect(stderr).toContain('closed with 1009');
  expect(exitCode).toBe(1);
});
