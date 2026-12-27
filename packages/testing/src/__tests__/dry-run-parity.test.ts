/**
 * The permit and write contract, run through every surface's real entry point.
 *
 * Each case states the outcome and the recorded writes the contract requires,
 * live and as a dry run, and every surface is held to that statement, not to
 * its peers. Coverage checks fail when a trail in the app has no case, or when
 * the app does not show a behavior `permit-write-contract.test-d.ts` names.
 * docs/contributing/permit-and-write-coverage.md explains how to add one.
 * The CLI and
 * MCP stdio run as their own processes; HTTP and MCP Streamable HTTP answer
 * real `Request`s. Each call gets a recording file of its own.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { deriveDryRunSupport, topo } from '@ontrails/core';
import type { Topo } from '@ontrails/core';
import { deriveHttpMethod } from '@ontrails/http';
import { createFetchHandler as createHttpHandler } from '@ontrails/http/fetch';
import { createFetchHandler as createMcpHandler } from '@ontrails/mcp/fetch';
import { z } from 'zod';

import {
  blockerCoverage,
  fieldCoverage,
  surfaceCoverage,
} from '../permit-write-contract.test-d.js';
import {
  createMessageApp,
  readPosted,
  resolvePermit,
} from './fixtures/dry-run-parity-app.js';
import type { Fault } from './fixtures/dry-run-parity-app.js';

const HOST = join(import.meta.dir, 'fixtures/dry-run-parity-app.ts');
const TEXT = 'hello';
const OWN_FIELD = 'has a `dryRun` field of its own';

type Token = 'broadcaster' | 'reader' | 'unknown' | 'writer';

interface Call {
  readonly dryRun: boolean;
  /** A defect built into the app, to prove these checks notice it. */
  readonly fault?: Fault | undefined;
  readonly file: string;
  /** Leave out the required text. */
  readonly invalid?: boolean | undefined;
  readonly token?: Token | undefined;
  /** What follows `message.` in the trail's ID. */
  readonly trail: string;
  readonly version?: number | undefined;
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
      ...(call.invalid === true ? [] : ['--text', TEXT]),
      ...(call.version === undefined
        ? []
        : ['--trail-version', String(call.version)]),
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
  const app = createMessageApp(call.file, call.fault);
  const contract = app.get(`message.${call.trail}`);
  if (contract === undefined) {
    throw new Error(`the app has no trail named message.${call.trail}`);
  }
  const method = deriveHttpMethod(contract.intent);
  const url = new URL(`http://localhost/message/${call.trail}`);
  // A field of its own is input like any other, so it goes in the body.
  const ownsDryRun = call.dryRun && fieldCoverage.input[OWN_FIELD](contract);
  if (call.dryRun && !ownsDryRun) {
    url.searchParams.set('dryRun', 'true');
  }
  if (method === 'GET') {
    url.searchParams.set('text', TEXT);
  }
  const handler = createHttpHandler(app, { resolvePermit });
  const response = await handler(
    new Request(url, {
      ...(method === 'GET'
        ? {}
        : {
            body: JSON.stringify({
              ...(call.invalid === true ? {} : { text: TEXT }),
              ...(ownsDryRun ? { dryRun: true } : {}),
            }),
          }),
      headers: {
        'content-type': 'application/json',
        ...(call.token === undefined
          ? {}
          : { authorization: `Bearer ${call.token}` }),
        ...(call.version === undefined
          ? {}
          : { 'x-trail-version': String(call.version) }),
      },
      method,
    })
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
    arguments: {
      ...(call.invalid === true ? {} : { text: TEXT }),
      ...(call.dryRun ? { dryRun: true } : {}),
      ...(call.version === undefined ? {} : { trailVersion: call.version }),
    },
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

type SurfaceName = (typeof surfaces)[number][0];

interface Expected {
  readonly outcome: Outcome;
  /** What reached the real outbox, in order. */
  readonly recorded: readonly string[];
}

interface Case extends Omit<Call, 'dryRun' | 'fault' | 'file'> {
  readonly dryRun: Expected;
  /** A surface whose protocol rules out the answer the others give. */
  readonly exceptions?: Partial<
    Record<
      SurfaceName,
      {
        readonly dryRun?: Expected;
        readonly live?: Expected;
        readonly reason: string;
      }
    >
  >;
  readonly live: Expected;
  readonly name: string;
}

/** An answer, and what reached the outbox when that is not the same. */
const answers = (
  posted: readonly string[],
  recorded: readonly string[] = posted
): Expected => ({ outcome: { posted }, recorded });
const refuses = (
  refused: string,
  recorded: readonly string[] = []
): Expected => ({ outcome: { refused }, recorded });
const refused = (category: string) => ({
  dryRun: refuses(category),
  live: refuses(category),
});

/** Commander meets the missing flag before Trails can look at the permit. */
const cliHasNoDryRunFlag = {
  CLI: {
    dryRun: refuses('validation'),
    reason: 'A command that cannot do a dry run has no --dry-run flag.',
  },
};

const cases: readonly Case[] = [
  {
    dryRun: answers([TEXT], []),
    live: answers([TEXT]),
    name: 'writes once, and nothing in a dry run',
    token: 'writer',
    trail: 'post',
  },
  { ...refused('permission'), name: 'needs a permit', trail: 'post' },
  {
    ...refused('permission'),
    name: 'needs the right scope',
    token: 'reader',
    trail: 'post',
  },
  {
    ...refused('auth'),
    name: 'needs a credential the host knows',
    token: 'unknown',
    trail: 'post',
  },
  {
    ...refused('validation'),
    invalid: true,
    name: 'checks the input before the permit',
    trail: 'post',
  },
  {
    dryRun: refuses('validation'),
    live: answers([TEXT]),
    name: 'refuses a dry run its resource cannot do',
    token: 'writer',
    trail: 'page',
  },
  {
    ...refused('permission'),
    exceptions: cliHasNoDryRunFlag,
    name: 'needs a permit',
    trail: 'page',
  },
  {
    dryRun: answers([TEXT], []),
    exceptions: cliHasNoDryRunFlag,
    live: answers([TEXT]),
    name: 'accepts a dry run of a read',
    token: 'writer',
    trail: 'list',
  },
  {
    ...refused('permission'),
    exceptions: cliHasNoDryRunFlag,
    name: 'needs a permit',
    trail: 'list',
  },
  {
    dryRun: answers([TEXT], []),
    live: answers([TEXT]),
    name: 'destroys once, and nothing in a dry run',
    token: 'writer',
    trail: 'clear',
  },
  { ...refused('permission'), name: 'needs a permit', trail: 'clear' },
  {
    dryRun: answers([TEXT], []),
    live: answers([TEXT]),
    name: 'accepts a permit with every scope',
    token: 'broadcaster',
    trail: 'broadcast',
  },
  {
    ...refused('permission'),
    name: 'needs every scope, not one of them',
    token: 'writer',
    trail: 'broadcast',
  },
  { ...refused('permission'), name: 'needs a permit', trail: 'broadcast' },
  {
    dryRun: answers([TEXT], []),
    live: answers([TEXT]),
    name: 'runs for anyone when it says nothing about permits',
    trail: 'note',
  },
  {
    dryRun: answers([TEXT], []),
    live: answers([TEXT]),
    name: 'honors a dry run it declares',
    token: 'writer',
    trail: 'draft',
  },
  { ...refused('permission'), name: 'needs a permit', trail: 'draft' },
  {
    dryRun: refuses('validation'),
    live: answers([TEXT]),
    name: 'refuses a dry run without resources to do it',
    token: 'writer',
    trail: 'fax',
  },
  {
    ...refused('permission'),
    exceptions: cliHasNoDryRunFlag,
    name: 'needs a permit',
    trail: 'fax',
  },
  {
    dryRun: refuses('validation'),
    live: answers([TEXT]),
    name: 'refuses a dry run it declines',
    token: 'writer',
    trail: 'seal',
  },
  {
    ...refused('permission'),
    exceptions: cliHasNoDryRunFlag,
    name: 'needs a permit',
    trail: 'seal',
  },
  {
    dryRun: answers([TEXT, `forwarded ${TEXT}`], []),
    live: answers([TEXT, `forwarded ${TEXT}`]),
    name: 'writes along with the trail it composes',
    token: 'writer',
    trail: 'forward',
  },
  {
    ...refused('permission'),
    name: 'does not lend a composed trail a permit',
    trail: 'forward',
  },
  {
    dryRun: refuses('validation'),
    live: answers([TEXT], [TEXT, `paged ${TEXT}`]),
    name: 'refuses a dry run a composed trail cannot do',
    token: 'writer',
    trail: 'escalate',
  },
  {
    ...refused('permission'),
    exceptions: cliHasNoDryRunFlag,
    name: 'needs a permit',
    trail: 'escalate',
  },
  {
    dryRun: answers([TEXT], []),
    live: answers([TEXT], [TEXT, `archived ${TEXT}`]),
    name: 'holds its signal in a dry run',
    token: 'writer',
    trail: 'publish',
  },
  { ...refused('permission'), name: 'needs a permit', trail: 'publish' },
  {
    dryRun: refuses('conflict'),
    live: refuses('conflict', [TEXT]),
    name: 'reports a failure after a write',
    token: 'writer',
    trail: 'bounce',
  },
  { ...refused('permission'), name: 'needs a permit', trail: 'bounce' },
  {
    dryRun: answers([TEXT, `resent ${TEXT}`], []),
    live: answers([TEXT, `resent ${TEXT}`]),
    name: 'recovers in the same dry run',
    token: 'writer',
    trail: 'resend',
  },
  { ...refused('permission'), name: 'needs a permit', trail: 'resend' },
  {
    dryRun: answers([TEXT], []),
    live: answers([TEXT]),
    name: 'runs its current version',
    token: 'writer',
    trail: 'edit',
  },
  { ...refused('permission'), name: 'needs a permit', trail: 'edit' },
  {
    dryRun: answers([`first ${TEXT}`], []),
    live: answers([`first ${TEXT}`]),
    name: 'runs an older version',
    token: 'writer',
    trail: 'edit',
    version: 1,
  },
  {
    ...refused('permission'),
    name: 'needs a permit for an older version',
    trail: 'edit',
    version: 1,
  },
  {
    dryRun: answers([`${TEXT} true`]),
    live: answers([`${TEXT} false`]),
    name: 'gets a `dryRun` field of its own as input',
    token: 'writer',
    trail: 'plan',
  },
  { ...refused('permission'), name: 'needs a permit', trail: 'plan' },
];

/** What the app has and no case runs. Empty when the table is complete. */
const findMissingCases = (
  app: Topo,
  table: readonly Case[]
): readonly string[] =>
  app.list().flatMap((trail) => {
    if (trail.visibility === 'internal') {
      return [];
    }
    const versions = [undefined, ...Object.keys(trail.versions ?? {})];
    return versions.flatMap((version) => {
      const label = `${trail.id}${version === undefined ? '' : ` version ${version}`}`;
      const calls = table.filter(
        (entry) =>
          `message.${entry.trail}` === trail.id &&
          entry.version ===
            (version === undefined ? undefined : Number(version))
      );
      const isRefused = ({ live, token }: Case) =>
        token === undefined && 'refused' in live.outcome;
      return [
        ...(calls.some((entry) => entry.live.recorded.length > 0)
          ? []
          : [`${label}: a call that writes`]),
        ...(typeof trail.permit !== 'object' || calls.some(isRefused)
          ? []
          : [`${label}: a call without a credential`]),
      ];
    });
  });

/** Behaviors the contract names that no trail in the app shows. */
const findMissingTrails = (app: Topo): readonly string[] => {
  const trails = app.list();
  const blockers = new Set(
    trails.flatMap((trail) => {
      const support = deriveDryRunSupport(trail, app);
      return support.supported ? [] : support.blockers.map(({ kind }) => kind);
    })
  );
  return [
    ...Object.values(fieldCoverage).flatMap((coverage) =>
      typeof coverage === 'string'
        ? []
        : Object.entries(coverage)
            .filter(([, shows]) => !trails.some((trail) => shows(trail, app)))
            .map(([behavior]) => behavior)
    ),
    ...Object.entries(blockerCoverage)
      .filter(
        ([kind, need]) =>
          need === 'required' && ![...blockers].some((found) => found === kind)
      )
      .map(([kind]) => `cannot do a dry run: ${kind}`),
  ];
};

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
): Promise<Expected> => {
  calls += 1;
  const file = join(scratch, `${calls}.log`);
  const outcome = await surface({ ...call, file });
  return { outcome, recorded: readPosted(file) };
};

describe('permit and write coverage', () => {
  const app = createMessageApp('unused');

  test('every trail in the app has the cases its contract calls for', () => {
    expect(findMissingCases(app, cases)).toEqual([]);
  });

  test('the app shows every behavior the contract names', () => {
    expect(findMissingTrails(app)).toEqual([]);
  });

  test('every covered surface runs the table', () => {
    expect(
      Object.values(surfaceCoverage).flatMap((entry) =>
        typeof entry === 'string' ? [] : entry
      )
    ).toEqual(surfaces.map(([name]) => name));
  });

  // Wrong on purpose: each gap has to be named.
  test('a trail without its cases is reported', () => {
    expect(
      findMissingCases(
        app,
        cases.filter(({ trail, version }) => trail !== 'edit' || version !== 1)
      )
    ).toEqual([
      'message.edit version 1: a call that writes',
      'message.edit version 1: a call without a credential',
    ]);
  });

  test('a behavior no trail shows is reported', () => {
    const small = topo('small', { post: app.get('message.post') });
    expect(findMissingTrails(small)).toContain('destroys');
  });
});

for (const [name, surface] of surfaces) {
  describe(`permit and write parity: ${name}`, () => {
    test.each(
      cases.map((entry) => [`${entry.trail}: ${entry.name}`, entry] as const)
    )('%s', async (_label, entry) => {
      const { dryRun, exceptions, live, name: _name, ...call } = entry;
      const [liveResult, dryRunResult] = await Promise.all([
        observe(surface, { ...call, dryRun: false }),
        observe(surface, { ...call, dryRun: true }),
      ]);
      expect({ dryRun: dryRunResult, live: liveResult }).toEqual({
        dryRun: exceptions?.[name]?.dryRun ?? dryRun,
        live: exceptions?.[name]?.live ?? live,
      });
    });

    // Wrong on purpose: each defect has to show up in what this suite compares.
    test('a trail that lost its permit shows as an answer and a write', async () => {
      expect(
        await observe(surface, {
          dryRun: false,
          fault: 'unguarded',
          trail: 'post',
        })
      ).toEqual(answers([TEXT]));
    });

    test('a second write shows even when the answer hides it', async () => {
      expect(
        await observe(surface, {
          dryRun: false,
          fault: 'writes-twice',
          token: 'writer',
          trail: 'post',
        })
      ).toEqual(answers([TEXT], [TEXT, TEXT]));
    });
  });
}
