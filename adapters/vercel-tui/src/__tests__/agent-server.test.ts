import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import type { Interface } from 'node:readline';

import { expect, test } from 'bun:test';
import type { AgentResult, AgentSnapshot } from 'tui/agent';

interface McpContent {
  readonly text: string;
  readonly type: string;
}

interface McpResponse {
  readonly error?: unknown;
  readonly result?: {
    readonly content?: readonly McpContent[];
    readonly isError?: boolean;
    readonly protocolVersion?: string;
  };
}

const within = async <T>(
  promise: Promise<T>,
  message: string,
  milliseconds = 3000
): Promise<T> => {
  const timedOut = Promise.withResolvers<T>();
  const timeout = setTimeout(
    () => timedOut.reject(new Error(message)),
    milliseconds
  );
  try {
    return await Promise.race([promise, timedOut.promise]);
  } finally {
    clearTimeout(timeout);
  }
};

const nextLine = async (lines: Interface, message: string): Promise<string> => {
  const next = await within(lines[Symbol.asyncIterator]().next(), message);
  if (next.done) {
    throw new Error(`${message}: stream ended`);
  }
  return next.value;
};

const exitOf = (
  child: ChildProcessWithoutNullStreams
): Promise<{
  readonly code: number | null;
  readonly signal: string | null;
}> => {
  const exited = Promise.withResolvers<{
    readonly code: number | null;
    readonly signal: string | null;
  }>();
  child.once('error', exited.reject);
  child.once('exit', (code, signal) => exited.resolve({ code, signal }));
  return exited.promise;
};

const contentOf = (response: McpResponse): McpContent => {
  const content = response.result?.content?.[0];
  if (content === undefined) {
    throw new Error('MCP response did not include tool content');
  }
  return content;
};

const payloadOf = <T>(response: McpResponse): T =>
  JSON.parse(contentOf(response).text) as T;

const stopChild = async (
  child: ChildProcessWithoutNullStreams,
  exited: Promise<unknown>
): Promise<void> => {
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
  }
  await within(exited, 'child process did not stop');
};

test('serves snapshot and act through the real process-owned agent server', async () => {
  const cwd = import.meta.dir.replace('/src/__tests__', '');
  const fixture = 'src/__tests__/fixtures/agent-server.ts';
  const env = {
    ...process.env,
    TRAILS_TUI_AGENT_NAME: `trails-vercel-tui-${String(process.pid)}-${randomUUID()}`,
  };
  const host = spawn('bun', [fixture], { cwd, env });
  const hostExit = exitOf(host);
  const hostLines = createInterface({ input: host.stdout });
  let hostStderr = '';
  host.stderr.setEncoding('utf8');
  host.stderr.on('data', (chunk: string) => {
    hostStderr += chunk;
  });

  let mcp: ChildProcessWithoutNullStreams | undefined;
  let mcpExit: Promise<unknown> | undefined;
  try {
    expect(await nextLine(hostLines, 'agent host did not mount')).toBe(
      'mounted'
    );

    mcp = spawn('bun', [fixture, 'mcp'], { cwd, env });
    mcpExit = exitOf(mcp);
    const mcpLines = createInterface({ input: mcp.stdout });
    let mcpStderr = '';
    mcp.stderr.setEncoding('utf8');
    mcp.stderr.on('data', (chunk: string) => {
      mcpStderr += chunk;
    });
    let requestId = 0;
    const request = async (
      method: string,
      params: Readonly<Record<string, unknown>> = {}
    ): Promise<McpResponse> => {
      requestId += 1;
      mcp?.stdin.write(
        `${JSON.stringify({ id: requestId, jsonrpc: '2.0', method, params })}\n`
      );
      return JSON.parse(
        await nextLine(mcpLines, `MCP ${method} did not answer`)
      ) as McpResponse;
    };
    const callTool = async (
      name: string,
      args: Readonly<Record<string, unknown>> = {}
    ): Promise<McpResponse> =>
      await request('tools/call', { arguments: args, name });
    const initialized = await request('initialize', {
      capabilities: {},
      clientInfo: { name: 'trails-vercel-tui-test', version: '0' },
      protocolVersion: '2025-11-25',
    });
    expect(initialized.result?.protocolVersion).toBe('2025-11-25');

    let before = await callTool('snapshot');
    for (
      let attempt = 0;
      before.result?.isError === true && attempt < 100;
      attempt += 1
    ) {
      await Bun.sleep(5);
      before = await callTool('snapshot');
    }
    expect(before.result?.isError).toBe(false);
    expect(
      payloadOf<AgentSnapshot>(before).components.find(
        (component) => component.ref === 'probe'
      )?.state['value']
    ).toBe('');

    const acted = await callTool('act', {
      steps: [{ action: 'type', args: ['abc'], ref: 'Probe' }],
    });
    expect(payloadOf<AgentResult>(acted).ok).toBe(true);

    const changed = await callTool('snapshot');
    expect(
      payloadOf<AgentSnapshot>(changed).components.find(
        (component) => component.ref === 'probe'
      )?.state['value']
    ).toBe('abc');

    host.stdin.write('unmount\n');
    expect(await nextLine(hostLines, 'agent host did not unmount')).toBe(
      'unmounted'
    );
    const afterUnmount = await callTool('snapshot');
    expect(afterUnmount.result?.isError).toBe(false);
    const detached = payloadOf<AgentSnapshot>(afterUnmount);
    expect(detached.components).toEqual([]);
    expect(detached.screen.join('')).not.toContain('abc');
    const refused = await callTool('act', {
      steps: [{ action: 'type', args: ['stale'], ref: 'Probe' }],
    });
    expect(payloadOf<AgentResult>(refused).ok).toBe(false);

    host.stdin.write('exit\n');
    expect(await nextLine(hostLines, 'agent host did not own exit')).toBe(
      'exiting'
    );
    expect(await within(hostExit, 'agent host did not exit')).toEqual({
      code: 0,
      signal: null,
    });

    const stale = await callTool('snapshot');
    expect(stale.result?.isError).toBe(true);
    expect(contentOf(stale).text).toContain("isn't running");

    mcp.kill('SIGTERM');
    expect(await within(mcpExit, 'MCP child did not exit')).toEqual({
      code: null,
      signal: 'SIGTERM',
    });
    expect(hostStderr).toBe('');
    expect(mcpStderr).toBe('');
  } finally {
    if (mcp !== undefined && mcpExit !== undefined) {
      await stopChild(mcp, mcpExit);
    }
    await stopChild(host, hostExit);
  }
});
