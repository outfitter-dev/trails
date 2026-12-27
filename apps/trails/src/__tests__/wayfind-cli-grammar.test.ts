import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  Result,
  entity,
  resource,
  surfaceOverlay,
  topo,
  trail,
} from '@ontrails/core';
import {
  deriveTopoGraph,
  deriveTopoGraphHash,
  writeTrailsLock,
} from '@ontrails/topography';
import { z } from 'zod';
import type { TrailsLock } from '@ontrails/topography';

const trailsBin = join(import.meta.dir, '../../bin/trails.ts');
const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempRoots
      .splice(0)
      .map((root) => rm(root, { force: true, recursive: true }))
  );
});

const runCli = async (args: readonly string[], cwd?: string) => {
  const proc = Bun.spawn([process.execPath, trailsBin, ...args], {
    ...(cwd === undefined ? {} : { cwd }),
    stderr: 'pipe',
    stdout: 'pipe',
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, stderr, stdout };
};

const parseSuggestedArgs = (command: string): string[] => {
  const tokens: string[] = [];
  let current = '';
  let inSingleQuote = false;
  let hasToken = false;

  for (let index = 0; index < command.length; index += 1) {
    const ch = command[index];
    if (ch === undefined) {
      break;
    }
    if (inSingleQuote) {
      if (ch === "'") {
        inSingleQuote = false;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === "'") {
      inSingleQuote = true;
      hasToken = true;
      continue;
    }
    if (ch === '\\' && command[index + 1] === "'") {
      current += "'";
      hasToken = true;
      index += 1;
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }
  if (hasToken) {
    tokens.push(current);
  }
  return tokens[0] === 'trails' ? tokens.slice(1) : tokens;
};

const extractTextExamples = (stderr: string): readonly string[] => {
  const match = stderr.match(/(?:Examples|Example):\s*(.+)$/m);
  if (match?.[1] === undefined) {
    return [];
  }
  return match[1]
    .split(/;\s*/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
};

const createWayfindFixtureRoot = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), 'trails-wayfind-grammar-'));
  tempRoots.push(root);
  const billingEntity = entity(
    'billing',
    { accountId: z.string(), cents: z.number() },
    { identity: 'accountId' }
  );
  const queryEntity = entity(
    'query',
    { queryId: z.string() },
    { identity: 'queryId' }
  );
  const policyEntity = entity(
    'policy',
    { policyId: z.string() },
    { identity: 'policyId' }
  );
  const inviteEntity = entity(
    'invite.create',
    { inviteId: z.string() },
    { identity: 'inviteId' }
  );
  const ledgerResource = resource('db.ledger', {
    create: () => Result.ok({}),
    mock: () => ({}),
  });
  const billingRead = trail('billing.summary', {
    entities: [billingEntity],
    implementation: () => Result.ok({ accountId: 'acct_1' }),
    input: z.object({}),
    intent: 'read',
    output: z.object({ accountId: z.string() }),
    resources: [ledgerResource],
  });
  const billingCharge = trail('billing.charge', {
    entities: [billingEntity],
    implementation: () => Result.ok({ charged: true }),
    input: z.object({ cents: z.number() }),
    intent: 'write',
    output: z.object({ charged: z.boolean() }),
    resources: [ledgerResource],
  });
  const policyTrail = trail('policy', {
    examples: [
      {
        expected: { enforced: true },
        input: {},
        name: 'Policy example',
      },
    ],
    implementation: () => Result.ok({ enforced: true }),
    input: z.object({}),
    intent: 'write',
    output: z.object({ enforced: z.boolean() }),
    version: 1,
  });
  const inviteCreate = trail('invite.create', {
    implementation: (input) => Result.ok({ greeting: `Hi ${input.name}` }),
    input: z.object({ name: z.string() }),
    intent: 'write',
    output: z.object({ greeting: z.string() }),
    version: 2,
    versions: {
      1: {
        implementation: (input) =>
          Result.ok({ greeting: `Hello ${(input as { name: string }).name}` }),
        input: z.object({ name: z.string() }),
        output: z.object({ greeting: z.string() }),
        status: { state: 'deprecated', successor: 2 },
      },
    },
  });

  const graph = deriveTopoGraph(
    topo('fixture', {
      billingCharge,
      billingEntity,
      billingRead,
      inviteCreate,
      inviteEntity,
      ledgerResource,
      policyEntity,
      policyTrail,
      queryEntity,
    }),
    {
      overlays: [
        surfaceOverlay({
          mcp: {
            billing: ['billing.*'],
            query: ['billing.*'],
          },
        }),
      ],
    }
  );

  await writeTrailsLock(
    {
      scope: { app: 'fixture' },
      summary: {
        entities: graph.entries.filter((entry) => entry.kind === 'entity')
          .length,
        resources: graph.entries.filter((entry) => entry.kind === 'resource')
          .length,
        signals: graph.entries.filter((entry) => entry.kind === 'signal')
          .length,
        trails: graph.entries.filter((entry) => entry.kind === 'trail').length,
      },
      topoGraph: graph as TrailsLock['topoGraph'],
      topoGraphHash: deriveTopoGraphHash(graph),
      version: 5,
    },
    { dir: root }
  );
  return root;
};

const assertSuggestedCommandsSucceed = async (commands: readonly string[]) => {
  expect(commands.length).toBeGreaterThan(0);
  await Promise.all(
    commands.map(async (command) => {
      const args = parseSuggestedArgs(command);
      const jsonRun = await runCli([...args, '--json']);
      expect(jsonRun.exitCode, `Suggested command failed: ${command}`).toBe(0);
    })
  );
};

describe('wayfind public CLI grammar & remediation regression', () => {
  test('schema, help, completions, and runtime agree on kind and version affordances', async () => {
    const schemaRun = await runCli(['schema', 'wayfind']);
    const helpRun = await runCli(['wayfind', '--help']);
    const compKind = await runCli([
      'completions',
      '__complete',
      '--args=wayfind',
      '--args=--kind',
      '--args=',
    ]);
    const compInclude = await runCli([
      'completions',
      '__complete',
      '--args=wayfind',
      '--args=--include',
      '--args=',
    ]);
    const compVer = await runCli([
      'completions',
      '__complete',
      '--args=wayfind',
      '--args=--ver',
    ]);

    expect(schemaRun.exitCode).toBe(0);
    expect(helpRun.exitCode).toBe(0);
    const schema = JSON.parse(schemaRun.stdout) as {
      readonly command: {
        readonly flags: readonly {
          readonly choices?: readonly string[];
          readonly name: string;
        }[];
      };
    };
    const kindChoices =
      schema.command.flags.find((flag) => flag.name === 'kind')?.choices ?? [];
    const includeChoices =
      schema.command.flags.find((flag) => flag.name === 'include')?.choices ??
      [];

    expect(kindChoices).toContain('entity');
    expect(kindChoices).toContain('trailhead');
    expect(kindChoices).toContain('version');
    expect(includeChoices).toContain('versions');
    expect(schema.command.flags.some((flag) => flag.name === 'versions')).toBe(
      false
    );

    expect(helpRun.stdout).toContain('--kind [value]');
    expect(helpRun.stdout).toContain('<trail-id>@<version>');
    expect(helpRun.stdout).toContain('versions');
    expect(helpRun.stdout).not.toContain('--versions');

    expect(compKind.stdout.trim().split('\n').toSorted()).toEqual(
      [...kindChoices].toSorted()
    );
    expect(compInclude.stdout.trim().split('\n').toSorted()).toEqual(
      [...includeChoices].toSorted()
    );
    expect(compVer.stdout.trim()).toBe('');
  }, 60_000);

  test('disambiguates entity vs trailhead exact lookups and executes every ambiguity correction', async () => {
    const root = await createWayfindFixtureRoot();

    const textAmbiguous = await runCli([
      'wayfind',
      'billing',
      '--root-dir',
      root,
    ]);
    expect(textAmbiguous.exitCode).toBe(1);
    expect(textAmbiguous.stderr).toContain('entity, trailhead');
    expect(textAmbiguous.stderr).toContain('--kind <kind>');
    expect(textAmbiguous.stderr).toContain('kind');
    await assertSuggestedCommandsSucceed(
      extractTextExamples(textAmbiguous.stderr)
    );

    await Promise.all(
      ([[], ['--contract'], ['--describe']] as const).map(async (extra) => {
        const jsonRun = await runCli([
          'wayfind',
          'billing',
          ...extra,
          '--root-dir',
          root,
          '--json',
        ]);
        expect(jsonRun.exitCode).toBe(1);
        const payload = JSON.parse(jsonRun.stderr) as {
          readonly context: {
            readonly examples: readonly string[];
            readonly kinds: readonly string[];
            readonly selectorField: string;
            readonly selectorFlag: string;
          };
          readonly error: { readonly name: string; readonly message: string };
        };
        expect(payload.error.name).toBe('AmbiguousError');
        expect(payload.error.message).toContain('entity, trailhead');
        expect(payload.context.kinds).toEqual(['entity', 'trailhead']);
        expect(payload.context.selectorField).toBe('kind');
        expect(payload.context.selectorFlag).toBe('--kind');
        await assertSuggestedCommandsSucceed(payload.context.examples);
      })
    );
  }, 60_000);

  test('disambiguates entity vs trailhead relation views, preserves population filters, and executes corrections', async () => {
    const root = await createWayfindFixtureRoot();

    await Promise.all(
      ([['--deps'], ['--impact'], ['--map']] as const).map(async (extra) => {
        const jsonRun = await runCli([
          'wayfind',
          'billing',
          ...extra,
          '--root-dir',
          root,
          '--json',
        ]);
        expect(jsonRun.exitCode).toBe(1);
        const payload = JSON.parse(jsonRun.stderr) as {
          readonly context: {
            readonly examples: readonly string[];
            readonly kinds: readonly string[];
            readonly selectorField: string;
            readonly selectorFlag: string;
          };
          readonly error: { readonly name: string; readonly message: string };
        };
        expect(payload.error.name).toBe('AmbiguousError');
        expect(payload.error.message).toContain('entity, trailhead');
        expect(payload.context.kinds).toEqual(['entity', 'trailhead']);
        expect(payload.context.selectorField).toBe('kind');
        expect(payload.context.selectorFlag).toBe('--kind');
        await assertSuggestedCommandsSucceed(payload.context.examples);
      })
    );

    const filteredImpact = await runCli([
      'wayfind',
      'billing',
      '--kind',
      'trailhead',
      '--impact',
      '--trails',
      '--intent',
      'read',
      '--root-dir',
      root,
      '--json',
    ]);
    expect(filteredImpact.exitCode).toBe(0);
    const impactBody = JSON.parse(filteredImpact.stdout) as {
      readonly result: {
        readonly nodes: readonly { readonly id: string }[];
        readonly target: { readonly id: string; readonly kind: string };
      };
    };
    expect(impactBody.result.target).toEqual({
      id: 'billing',
      kind: 'trailhead',
    });
    expect(impactBody.result.nodes.map((node) => node.id)).toEqual([
      'billing.summary',
    ]);
  }, 60_000);

  test('supports bounded --include versions and direct @version lookup without --version interference', async () => {
    const root = await createWayfindFixtureRoot();

    const globalVersion = await runCli(['--version']);
    expect(globalVersion.exitCode).toBe(0);

    const boundedTarget = await runCli([
      'wayfind',
      'invite.create',
      '--kind',
      'trail',
      '--include',
      'versions',
      '--root-dir',
      root,
      '--json',
    ]);
    expect(boundedTarget.exitCode).toBe(0);
    const boundedJson = JSON.parse(boundedTarget.stdout) as {
      readonly includes: {
        readonly versions: {
          readonly versions: readonly { readonly id: string }[];
        };
      };
    };
    expect(
      boundedJson.includes.versions.versions.map((entry) => entry.id)
    ).toEqual(['invite.create@1', 'invite.create@2']);

    const directHistorical = await runCli([
      'wayfind',
      'invite.create@1',
      '--contract',
      '--root-dir',
      root,
      '--json',
    ]);
    expect(directHistorical.exitCode).toBe(0);
    const historicalJson = JSON.parse(directHistorical.stdout) as {
      readonly result: {
        readonly contract: { readonly kind: string; readonly version: number };
      };
    };
    expect(historicalJson.result.contract).toMatchObject({
      kind: 'version',
      version: 1,
    });
  }, 60_000);

  test('executes every CLI correction suggested for --versions errors', async () => {
    const root = await createWayfindFixtureRoot();

    const textVersionsErr = await runCli([
      'wayfind',
      '--versions',
      '--root-dir',
      root,
    ]);
    expect(textVersionsErr.exitCode).toBe(1);
    expect(textVersionsErr.stderr).not.toContain('Did you mean --version');
    expect(textVersionsErr.stderr).toContain('--include versions');
    expect(textVersionsErr.stderr).toContain('<trail-id>@<version>');
    await assertSuggestedCommandsSucceed(
      extractTextExamples(textVersionsErr.stderr)
    );

    const jsonVersionsErr = await runCli([
      'wayfind',
      'invite.create',
      '--versions',
      '--root-dir',
      root,
      '--json',
    ]);
    expect(jsonVersionsErr.exitCode).toBe(1);
    const errPayload = JSON.parse(jsonVersionsErr.stderr) as {
      readonly context: {
        readonly examples: readonly string[];
        readonly selectorField: string;
        readonly selectorFlag: string;
      };
      readonly error: { readonly name: string };
    };
    expect(errPayload.error.name).toBe('ValidationError');
    expect(errPayload.context.selectorField).toBe('include');
    expect(errPayload.context.selectorFlag).toBe('--include');
    await assertSuggestedCommandsSucceed(errPayload.context.examples);

    const extraCases = await Promise.all([
      runCli([
        'wayfind',
        '--target',
        'invite.create',
        '--kind',
        'trail',
        '--versions',
        '--root-dir',
        root,
        '--json',
      ]),
      runCli([
        'wayfind',
        '--kind',
        'trail',
        '--versions',
        '--root-dir',
        root,
        '--json',
      ]),
      runCli(['wayfind', 'diff', '--versions', '--root-dir', root, '--json']),
      runCli([
        'wayfind',
        '--input-json',
        '{"target":"invite.create"}',
        '--versions',
        '--root-dir',
        root,
        '--json',
      ]),
    ]);
    await Promise.all(
      extraCases.map(async (extraErr) => {
        expect(extraErr.exitCode).toBe(1);
        const payload = JSON.parse(extraErr.stderr) as {
          readonly context: { readonly examples: readonly string[] };
          readonly error: { readonly name: string };
        };
        expect(payload.error.name).toBe('ValidationError');
        await assertSuggestedCommandsSucceed(payload.context.examples);
      })
    );
  }, 60_000);

  test('isolates includes by --kind, preserves child-named --target and population --intent in corrections', async () => {
    const root = await createWayfindFixtureRoot();

    const isolatedEntityIncludes = await runCli([
      'wayfind',
      'policy',
      '--kind',
      'entity',
      '--include',
      'errors',
      '--include',
      'examples',
      '--include',
      'versions',
      '--root-dir',
      root,
      '--json',
    ]);
    expect(isolatedEntityIncludes.exitCode).toBe(0);
    const isolatedJson = JSON.parse(isolatedEntityIncludes.stdout) as {
      readonly includes: {
        readonly errors: { readonly errors: readonly unknown[] };
        readonly examples: { readonly examples: readonly unknown[] };
        readonly versions: { readonly versions: readonly unknown[] };
      };
    };
    expect(isolatedJson.includes.errors.errors).toEqual([]);
    expect(isolatedJson.includes.examples.examples).toEqual([]);
    expect(isolatedJson.includes.versions.versions).toEqual([]);

    const childNamedAmbiguous = await runCli([
      'wayfind',
      '--target',
      'query',
      '--root-dir',
      root,
      '--json',
    ]);
    expect(childNamedAmbiguous.exitCode).toBe(1);
    const childNamedPayload = JSON.parse(childNamedAmbiguous.stderr) as {
      readonly context: { readonly examples: readonly string[] };
      readonly error: { readonly name: string };
    };
    expect(childNamedPayload.error.name).toBe('AmbiguousError');
    expect(
      childNamedPayload.context.examples.every((cmd) =>
        cmd.includes('--target query')
      )
    ).toBe(true);
    await assertSuggestedCommandsSucceed(childNamedPayload.context.examples);

    const intentVersionsErr = await runCli([
      'wayfind',
      '--trails',
      '--intent',
      'read',
      '--versions',
      '--root-dir',
      root,
      '--json',
    ]);
    expect(intentVersionsErr.exitCode).toBe(1);
    const intentPayload = JSON.parse(intentVersionsErr.stderr) as {
      readonly context: { readonly examples: readonly string[] };
    };
    const intentCmd = intentPayload.context.examples[0] ?? '';
    expect(intentCmd).toContain('--intent read');
    const intentRun = await runCli([
      ...parseSuggestedArgs(intentCmd),
      '--json',
    ]);
    expect(intentRun.exitCode).toBe(0);
    const intentResult = JSON.parse(intentRun.stdout) as {
      readonly result: { readonly trails: readonly { readonly id: string }[] };
    };
    expect(intentResult.result.trails.map((entry) => entry.id)).toEqual([
      'billing.summary',
    ]);
  }, 60_000);

  test('executes --versions corrections for non-trail collisions and unknown targets cleanly', async () => {
    const root = await createWayfindFixtureRoot();

    const [
      billingJsonErr,
      billingTextErr,
      queryTargetErr,
      explicitKindErr,
      unknownTargetErr,
    ] = await Promise.all([
      runCli([
        'wayfind',
        'billing',
        '--versions',
        '--root-dir',
        root,
        '--json',
      ]),
      runCli(['wayfind', 'billing', '--versions', '--root-dir', root]),
      runCli([
        'wayfind',
        '--target',
        'query',
        '--versions',
        '--root-dir',
        root,
        '--json',
      ]),
      runCli([
        'wayfind',
        'billing',
        '--kind',
        'trailhead',
        '--versions',
        '--root-dir',
        root,
        '--json',
      ]),
      runCli([
        'wayfind',
        'nonexistent.target',
        '--versions',
        '--root-dir',
        root,
        '--json',
      ]),
    ]);

    expect(billingJsonErr.exitCode).toBe(1);
    const billingPayload = JSON.parse(billingJsonErr.stderr) as {
      readonly context: { readonly examples: readonly string[] };
    };
    expect(billingPayload.context.examples).toHaveLength(2);
    expect(
      billingPayload.context.examples.every(
        (cmd) =>
          cmd.includes('--kind entity') || cmd.includes('--kind trailhead')
      )
    ).toBe(true);

    expect(billingTextErr.exitCode).toBe(1);
    expect(billingTextErr.stderr).toContain('Examples:');

    expect(queryTargetErr.exitCode).toBe(1);
    const queryPayload = JSON.parse(queryTargetErr.stderr) as {
      readonly context: { readonly examples: readonly string[] };
    };
    expect(
      queryPayload.context.examples.every((cmd) =>
        cmd.includes('--target query')
      )
    ).toBe(true);

    expect(explicitKindErr.exitCode).toBe(1);
    const explicitPayload = JSON.parse(explicitKindErr.stderr) as {
      readonly context: { readonly examples: readonly string[] };
    };
    expect(explicitPayload.context.examples[0]).toContain('--kind trailhead');

    expect(unknownTargetErr.exitCode).toBe(1);
    const unknownPayload = JSON.parse(unknownTargetErr.stderr) as {
      readonly context: { readonly examples: readonly string[] };
    };
    expect(unknownPayload.context.examples[0]).toContain('--trails');

    await Promise.all([
      assertSuggestedCommandsSucceed(billingPayload.context.examples),
      assertSuggestedCommandsSucceed(
        extractTextExamples(billingTextErr.stderr)
      ),
      assertSuggestedCommandsSucceed(queryPayload.context.examples),
      assertSuggestedCommandsSucceed(explicitPayload.context.examples),
      assertSuggestedCommandsSucceed(unknownPayload.context.examples),
    ]);
  }, 60_000);

  test('executes --versions corrections across population defaults and framework value flags', async () => {
    const root = await createWayfindFixtureRoot();

    const [intentOnlyErr, adapterOnlyErr, rootOutputErr, jsonRootLiveErr] =
      await Promise.all([
        runCli([
          'wayfind',
          '--intent',
          'read',
          '--versions',
          '--root-dir',
          root,
          '--json',
        ]),
        runCli([
          'wayfind',
          '--adapter',
          '@ontrails/hono',
          '--versions',
          '--root-dir',
          root,
          '--json',
        ]),
        runCli([
          '--output',
          'json',
          'wayfind',
          'billing',
          '--versions',
          '--input',
          'ignored.json',
          '--permit',
          '{}',
          '--token',
          'tok',
          '--root-dir',
          root,
        ]),
        runCli([
          'wayfind',
          '--source',
          'live',
          '--versions',
          '--input-json',
          JSON.stringify({ rootDir: root, target: 'invite.create' }),
          '--json',
        ]),
      ]);

    expect(intentOnlyErr.exitCode).toBe(1);
    const intentPayload = JSON.parse(intentOnlyErr.stderr) as {
      readonly context: { readonly examples: readonly string[] };
    };
    expect(intentPayload.context.examples[0]).toContain('--trails');
    expect(intentPayload.context.examples[0]).toContain('--intent read');

    expect(adapterOnlyErr.exitCode).toBe(1);
    const adapterPayload = JSON.parse(adapterOnlyErr.stderr) as {
      readonly context: { readonly examples: readonly string[] };
    };
    expect(adapterPayload.context.examples[0]).toContain('--trails');
    expect(adapterPayload.context.examples[0]).toContain(
      '--adapter @ontrails/hono'
    );

    expect(rootOutputErr.exitCode).toBe(1);
    const rootOutputPayload = JSON.parse(rootOutputErr.stderr) as {
      readonly context: { readonly examples: readonly string[] };
      readonly error: { readonly name: string };
    };
    expect(rootOutputPayload.error.name).toBe('ValidationError');

    expect(jsonRootLiveErr.exitCode).toBe(1);
    const jsonRootLivePayload = JSON.parse(jsonRootLiveErr.stderr) as {
      readonly context: { readonly examples: readonly string[] };
    };
    expect(jsonRootLivePayload.context.examples[0]).toContain('--kind trail');
    expect(jsonRootLivePayload.context.examples[0]).toContain('--root-dir');

    await Promise.all([
      assertSuggestedCommandsSucceed(intentPayload.context.examples),
      assertSuggestedCommandsSucceed(adapterPayload.context.examples),
      assertSuggestedCommandsSucceed(rootOutputPayload.context.examples),
      assertSuggestedCommandsSucceed(jsonRootLivePayload.context.examples),
    ]);
  }, 60_000);
});
