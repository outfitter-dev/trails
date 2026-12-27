/**
 * The dry-run contract, run through every surface's real entry point.
 *
 * Each case states the outcome and the recorded writes the contract requires,
 * and every surface is held to that statement, not to its peers. The CLI and
 * MCP stdio run as their own processes; HTTP and MCP Streamable HTTP answer
 * real `Request`s. Each call gets a recording file of its own.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFetchHandler as createHttpHandler } from '@ontrails/http/fetch';
import { createFetchHandler as createMcpHandler } from '@ontrails/mcp/fetch';
import { z } from 'zod';

import {
  createMessageApp,
  readPosted,
  resolvePermit,
} from './fixtures/dry-run-parity-app.js';
import type { Fault } from './fixtures/dry-run-parity-app.js';

const HOST = join(import.meta.dir, 'fixtures/dry-run-parity-app.ts');
const TEXT = 'hello';

interface Call {
  readonly dryRun: boolean;
  /** A defect built into the app, to prove these checks notice it. */
  readonly fault?: Fault | undefined;
  readonly file: string;
  readonly token?: 'reader' | 'unknown' | 'writer' | undefined;
  /** `post` supports dry run; `page` does the same work and does not. */
  readonly trail: 'page' | 'post';
}

type Outcome =
  | { readonly posted: readonly string[] }
  | { readonly refused: string };

const success = z.object({ posted: z.array(z.string()) });
const failure = z.object({ category: z.string() });

const spawnHost = (
  args: readonly string[],
  env: Readonly<Record<string, string>>
) =>
  Bun.spawn([process.execPath, HOST, ...args], {
    env: { ...process.env, ...env },
    stderr: 'pipe',
    stdin: 'pipe',
    stdout: 'pipe',
  });

const hostEnv = (call: Call): Record<string, string> => ({
  PARITY_FILE: call.file,
  ...(call.fault === undefined ? {} : { PARITY_FAULT: call.fault }),
});

const callCli = async (call: Call): Promise<Outcome> => {
  const host = spawnHost(
    [
      'message',
      call.trail,
      '--text',
      TEXT,
      '--output',
      'json',
      ...(call.token === undefined ? [] : ['--token', call.token]),
      ...(call.dryRun ? ['--dry-run'] : []),
    ],
    { ...hostEnv(call), PARITY_HOST: 'cli' }
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    host.stdout.text(),
    host.stderr.text(),
    host.exited,
  ]);
  if (exitCode === 0) {
    return success.parse(JSON.parse(stdout));
  }
  // The CLI has no flag to offer here, so it refuses while parsing arguments,
  // with the exit code of a validation error.
  if (exitCode === 1 && stderr.includes("unknown option '--dry-run'")) {
    return { refused: 'validation' };
  }
  const report = z
    .object({ error: failure })
    .parse(JSON.parse(stdout || stderr));
  return { refused: report.error.category };
};

const callHttp = async (call: Call): Promise<Outcome> => {
  const handler = createHttpHandler(createMessageApp(call.file, call.fault), {
    resolvePermit,
  });
  const response = await handler(
    new Request(
      `http://localhost/message/${call.trail}${call.dryRun ? '?dryRun=true' : ''}`,
      {
        body: JSON.stringify({ text: TEXT }),
        headers: {
          'content-type': 'application/json',
          ...(call.token === undefined
            ? {}
            : { authorization: `Bearer ${call.token}` }),
        },
        method: 'POST',
      }
    )
  );
  const body = z
    .union([z.object({ data: success }), z.object({ error: failure })])
    .parse(await response.json());
  return 'data' in body ? body.data : { refused: body.error.category };
};

const mcpToolCall = (call: Call) => ({
  id: 1,
  jsonrpc: '2.0',
  method: 'tools/call',
  params: {
    arguments: { text: TEXT, ...(call.dryRun ? { dryRun: true } : {}) },
    name: `parity_message_${call.trail}`,
  },
});

const mcpOutcome = (message: unknown): Outcome => {
  const { result } = z
    .object({
      result: z.object({
        _meta: z.object({ 'ontrails/error': failure.optional() }).optional(),
        isError: z.boolean().optional(),
        structuredContent: z.unknown().optional(),
      }),
    })
    .parse(message);
  return result.isError === true
    ? { refused: failure.parse(result._meta?.['ontrails/error']).category }
    : success.parse(result.structuredContent);
};

const callMcpStdio = async (call: Call): Promise<Outcome> => {
  const messages = [
    {
      id: 0,
      jsonrpc: '2.0',
      method: 'initialize',
      params: {
        capabilities: {},
        clientInfo: { name: 'parity', version: '1' },
        protocolVersion: '2025-11-25',
      },
    },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    mcpToolCall(call),
  ];
  const host = spawnHost([], {
    ...hostEnv(call),
    PARITY_HOST: 'mcp',
    ...(call.token === undefined ? {} : { PARITY_TOKEN: call.token }),
  });
  for (const message of messages) {
    host.stdin.write(`${JSON.stringify(message)}\n`);
  }
  await host.stdin.flush();
  // Hang up only after the answer, or the host may stop before it replies.
  let stdout = '';
  const decoder = new TextDecoder();
  for await (const chunk of host.stdout) {
    stdout += decoder.decode(chunk, { stream: true });
    const reply = stdout
      .split('\n')
      .slice(0, -1)
      .map((line): unknown => JSON.parse(line))
      .find((line) => z.object({ id: z.literal(1) }).safeParse(line).success);
    if (reply !== undefined) {
      host.stdin.end();
      await host.exited;
      return mcpOutcome(reply);
    }
  }
  throw new Error(
    `the host closed without a reply: ${await host.stderr.text()}`
  );
};

const callMcpHttp = async (call: Call): Promise<Outcome> => {
  const handler = createMcpHandler(createMessageApp(call.file, call.fault), {
    resolvePermit,
  });
  try {
    const response = await handler.fetch(
      new Request('http://localhost/mcp', {
        body: JSON.stringify(mcpToolCall(call)),
        headers: {
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
          ...(call.token === undefined
            ? {}
            : { authorization: `Bearer ${call.token}` }),
        },
        method: 'POST',
      })
    );
    const text = await response.text();
    const data = text
      .split('\n')
      .find((line) => line.startsWith('data: '))
      ?.slice('data: '.length);
    return mcpOutcome(JSON.parse(data ?? text));
  } finally {
    await handler.close();
  }
};

const surfaces = [
  ['CLI', callCli],
  ['HTTP', callHttp],
  ['MCP stdio', callMcpStdio],
  ['MCP over HTTP', callMcpHttp],
] as const;

let scratch: string;
let calls = 0;

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), 'dry-run-parity-'));
});

afterAll(() => {
  rmSync(scratch, { force: true, recursive: true });
});

/** One call against a fresh recording file, with what it recorded. */
const observe = async (
  surface: (call: Call) => Promise<Outcome>,
  call: Omit<Call, 'file'>
) => {
  calls += 1;
  const file = join(scratch, `${calls}.log`);
  const outcome = await surface({ ...call, file });
  return { outcome, recorded: readPosted(file) };
};

for (const [name, surface] of surfaces) {
  describe(`dry-run parity: ${name}`, () => {
    test('an authorized dry run answers as the call would and writes nothing', async () => {
      expect(
        await observe(surface, { dryRun: true, token: 'writer', trail: 'post' })
      ).toEqual({ outcome: { posted: [TEXT] }, recorded: [] });
    });

    test.each(['post', 'page'] as const)(
      'an authorized ordinary %s writes exactly once',
      async (trail) => {
        expect(
          await observe(surface, { dryRun: false, token: 'writer', trail })
        ).toEqual({ outcome: { posted: [TEXT] }, recorded: [TEXT] });
      }
    );

    test('a dry run the trail cannot do is refused and writes nothing', async () => {
      expect(
        await observe(surface, { dryRun: true, token: 'writer', trail: 'page' })
      ).toEqual({ outcome: { refused: 'validation' }, recorded: [] });
    });

    test.each([
      ['no credential', undefined, 'permission'],
      ['a permit without the scope', 'reader', 'permission'],
      ['a rejected credential', 'unknown', 'auth'],
    ] as const)(
      '%s is refused the same way, dry run or not',
      async (_label, token, refused) => {
        for (const dryRun of [true, false]) {
          expect(
            await observe(surface, { dryRun, token, trail: 'post' })
          ).toEqual({
            outcome: { refused },
            recorded: [],
          });
        }
      }
    );

    // Wrong on purpose: each defect has to show up in what this suite compares.
    test('a trail that lost its permit shows as an answer and a write', async () => {
      expect(
        await observe(surface, {
          dryRun: false,
          fault: 'unguarded',
          trail: 'post',
        })
      ).toEqual({ outcome: { posted: [TEXT] }, recorded: [TEXT] });
    });

    test('a second write shows even when the answer hides it', async () => {
      expect(
        await observe(surface, {
          dryRun: false,
          fault: 'writes-twice',
          token: 'writer',
          trail: 'post',
        })
      ).toEqual({ outcome: { posted: [TEXT] }, recorded: [TEXT, TEXT] });
    });
  });
}
