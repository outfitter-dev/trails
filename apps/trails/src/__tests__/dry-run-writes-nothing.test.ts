/**
 * Every write and destroy trail, run through the real CLI with `--dry-run`
 * against a real directory.
 *
 * A trail that offers `--dry-run`, derived or from an input of its own, needs a
 * case in `CASES`. Its dry run must leave the project, home and state
 * directories as they were, and running it for real must change them, so a case
 * cannot pass by doing nothing. Every other trail must refuse the flag.
 */
import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';

import { deriveCliCommands } from '@ontrails/cli';
import { deriveDryRunSupport } from '@ontrails/core';

import { app } from '../app.js';

const CLI_BIN = resolve(import.meta.dir, '../../bin/trails.ts');
const REPO_ROOT = resolve(import.meta.dir, '../../../..');
const CASE_TIMEOUT_MS = 60_000;
const PERMIT = JSON.stringify({
  actors: [],
  id: 'dry-run-writes-nothing',
  scopes: [
    'deploy:write',
    'dev:write',
    'project:write',
    'topo:write',
    'trails:run',
    'version:write',
  ],
});

interface DryRunCase {
  /** The command, without `--dry-run`. */
  readonly argv: readonly string[];
  /** Commands that prepare the project first, run for real. */
  readonly before?: readonly (readonly string[])[] | undefined;
  /** Added to run it for real, for commands that ask for confirmation. */
  readonly confirm?: readonly string[] | undefined;
  /** Files this command needs on top of the shared fixture. */
  readonly files?: Readonly<Record<string, string>> | undefined;
}

const PLAN = ['regrade', 'plan', 'gizmo', 'gadget'];
const APPLY = ['regrade', 'apply'];
const CREATE = ['create', 'made', '--dir', '.'];
/** The least a workspace needs to offer an adapter target called `http`. */
const ADAPTER_TARGET_FILES = {
  'package.json': JSON.stringify({
    name: 'dry-run-fixture',
    type: 'module',
    workspaces: ['packages/*', 'adapters/*'],
  }),
  'packages/http/package.json': JSON.stringify({
    exports: { '.': './src/index.ts', './testing': './src/testing.ts' },
    name: '@ontrails/http',
    trails: {
      adapterTargets: {
        http: {
          conformance: {
            adapterType: 'AdapterUnderTest',
            casesFactory: 'createCases',
            runner: 'runCases',
          },
          placements: ['extracted'],
          testingImport: '@ontrails/http/testing',
        },
      },
    },
  }),
  'packages/http/src/index.ts':
    'export interface CreateFetchHandlerOptions {}\nexport const createFetchHandler = (_graph: unknown, _options: CreateFetchHandlerOptions = {}) => {};\n',
  'packages/http/src/testing.ts':
    'export interface AdapterUnderTest {}\nexport const createCases = () => [];\nexport const runCases = () => {};\n',
};
const COMPILE = ['compile'];
/** An app that deploys to Cloudflare, and a stand-in for the `cf` tool. */
const DEPLOY_FILES = {
  // `cf build` writes a Worker that has nothing to check.
  'node_modules/.bin/cf': `#!/bin/sh
if [ "$1" = build ]; then
  mkdir -p .cloudflare/output/v1/workers/default
  echo '{"buildContext":{"isPreview":false}}' > .cloudflare/output/v1/config.json
  echo '{"compatibilityDate":"2026-12-04","name":"dry-run-fixture"}' > .cloudflare/output/v1/workers/default/worker.config.json
fi
`,
  'src/app.ts': `import { Result, topo, trail } from ${JSON.stringify(import.meta.resolve('@ontrails/core'))};
import { cloudflareOverlay } from ${JSON.stringify(import.meta.resolve('@ontrails/cloudflare'))};
import { deployOverlay } from ${JSON.stringify(import.meta.resolve('@ontrails/deploy'))};
import { z } from ${JSON.stringify(import.meta.resolve('zod'))};

const list = trail('note.list', {
  implementation: () => Result.ok({}),
  input: z.object({}),
  intent: 'read',
  output: z.object({}),
});

export const app = topo('dry-run-fixture', { list });
export const trailsOverlays = [deployOverlay, cloudflareOverlay];
`,
};
const CONFIRM = ['--yes'];
// Joined so this file does not hold the retired spelling Warden rewrites.
const RETIRED_SOURCE = `export const play = trail("play", { ${['cro', 'sses'].join('')}: [] });\n`;

const CASES: Readonly<Record<string, DryRunCase>> = {
  'add.deploy': { argv: ['add', 'deploy', 'cloudflare'] },
  'add.resource': {
    argv: ['add', 'resource', 'db.main', '--description', 'A store'],
  },
  'add.signal': {
    argv: ['add', 'signal', 'note.added', '--description', 'A note was added'],
  },
  'add.surface': { argv: ['add', 'surface', 'mcp'] },
  'add.trail': {
    argv: [
      'add',
      'trail',
      'note.export',
      '--description',
      'Export notes',
      '--example-name',
      'Exports a note',
    ],
  },
  // Internal. `create` is the command that runs it.
  'add.verify': { argv: CREATE },
  'adjust.regrade': {
    // The id Regrade derives for the gizmo to gadget transition.
    argv: ['regrade', 'adjust', 'db2b7fae4477'],
    before: [PLAN, APPLY],
  },
  'apply.regrade': { argv: APPLY, before: [PLAN] },
  'client.generate': {
    argv: ['client', 'generate', './src/client.ts', '--lock', 'other-app.lock'],
  },
  compile: { argv: COMPILE },
  create: { argv: CREATE },
  'create.adapter': {
    // `--name` would be read as the name of an app for `create` to make.
    argv: [
      'create',
      'adapter',
      '--input-json',
      '{"name":"sample","target":"http"}',
    ],
    files: ADAPTER_TARGET_FILES,
  },
  // Internal. `create` is the command that runs it.
  'create.scaffold': { argv: CREATE },
  'create.versions': {
    argv: ['create', 'versions'],
    files: {
      'package.json': readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'),
    },
  },
  deploy: { argv: ['deploy'], before: [COMPILE], files: DEPLOY_FILES },
  deprecate: {
    argv: ['deprecate', 'note.add@1', '--note', 'Use version 2'],
    before: [['revise', 'note.add']],
  },
  'dev.clean': {
    argv: ['dev', 'clean', '--snapshots', '0'],
    before: [COMPILE],
    confirm: CONFIRM,
  },
  'dev.reset': {
    argv: ['dev', 'reset'],
    before: [COMPILE],
    confirm: CONFIRM,
  },
  'draft.promote': {
    argv: [
      'draft',
      'promote',
      '--from-id',
      '_draft.note.export',
      '--to-id',
      'note.export',
    ],
  },
  'plan.regrade': { argv: PLAN },
  regrade: { argv: ['regrade', 'gizmo', 'gadget', '--write-record'] },
  revise: { argv: ['revise', 'note.add'] },
  run: { argv: ['run', 'note.add', '{"text":"hello"}'] },
  'run.example': { argv: ['run', 'example', 'note.add', 'adds a note'] },
  'topo.pin': {
    argv: ['topo', 'pin', '--name', 'before'],
    before: [COMPILE],
  },
  'topo.unpin': {
    argv: ['topo', 'unpin', '--name', 'before'],
    before: [COMPILE, ['topo', 'pin', '--name', 'before']],
    confirm: CONFIRM,
  },
  warden: {
    argv: ['warden', '--depth', 'source', '--lock', 'skip', '--fix'],
    files: { 'src/legacy.ts': RETIRED_SOURCE },
  },
};

/** Background maintenance would change `.git` while a case compares it. */
const GIT_CONFIG = [
  'user.name=t',
  'user.email=t@example.com',
  'maintenance.auto=false',
  'gc.auto=0',
].flatMap((setting) => ['-c', setting]);

/** Commit the project, because `regrade apply` records the commit it ran on. */
const commitProject = (root: string): void => {
  for (const argv of [
    ['init', '--quiet'],
    ['add', '--all'],
    ['commit', '--quiet', '--no-verify', '--message', 'fixture'],
  ]) {
    execFileSync('git', [...GIT_CONFIG, ...argv], { cwd: root, stdio: 'pipe' });
  }
};

const writeProject = (
  root: string,
  files: Readonly<Record<string, string>>
): void => {
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(
    join(root, 'package.json'),
    '{ "name": "dry-run-fixture", "type": "module" }\n'
  );
  copyFileSync(
    join(REPO_ROOT, 'examples/junction/trails.lock'),
    join(root, 'other-app.lock')
  );
  writeFileSync(
    join(root, 'src/gizmo.ts'),
    'const gizmo = 1;\nexport const doubled = gizmo * 2;\n'
  );
  writeFileSync(
    join(root, 'src/_draft.export.ts'),
    "export const id = '_draft.note.export';\n"
  );
  writeFileSync(
    join(root, 'src/app.ts'),
    `import { appendFileSync } from 'node:fs';
import { Result, resource, topo, trail } from ${JSON.stringify(import.meta.resolve('@ontrails/core'))};
import { z } from ${JSON.stringify(import.meta.resolve('zod'))};

const notes = resource('notes', {
  create: () =>
    Result.ok({ add: (note: string) => appendFileSync('notes.txt', note) }),
  dryRun: () => Result.ok({ instance: { add: () => {} } }),
  mock: () => ({ add: () => {} }),
});

export const addNote = trail('note.add', {
  examples: [{ input: { text: 'hello' }, name: 'adds a note' }],
  implementation: (input, ctx) => {
    notes.from(ctx).add(input.text);
    return Result.ok({ ok: true });
  },
  input: z.object({ text: z.string() }),
  intent: 'write',
  output: z.object({ ok: z.boolean() }),
  resources: [notes],
  version: 1,
});

export default topo('dry-run-fixture', { addNote, notes });
`
  );
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content, {
      mode: content.startsWith('#!') ? 0o755 : 0o644,
    });
  }
  commitProject(root);
};

/** Every path under a directory, with a digest of each file. */
const readTree = (root: string): Readonly<Record<string, string>> => {
  const entries: Record<string, string> = {};
  const visit = (directory: string): void => {
    for (const name of readdirSync(directory).toSorted()) {
      const path = join(directory, name);
      const isDirectory = statSync(path).isDirectory();
      entries[relative(root, path)] = isDirectory
        ? '<directory>'
        : Bun.hash(readFileSync(path)).toString(16);
      if (isDirectory) {
        visit(path);
      }
    }
  };
  visit(root);
  return entries;
};

interface Sandbox {
  readonly read: () => Readonly<Record<string, string>>;
  readonly trails: (
    argv: readonly string[]
  ) => Promise<{ readonly exitCode: number; readonly stderr: string }>;
}

/** A project, a home and a state directory under one root, all compared. */
const withSandbox = async (
  files: Readonly<Record<string, string>>,
  exercise: (sandbox: Sandbox) => Promise<void>
): Promise<void> => {
  const root = mkdtempSync(join(tmpdir(), 'trails-dry-run-'));
  const project = join(root, 'project');
  const home = join(root, 'home');
  const state = join(root, 'state');
  try {
    mkdirSync(home);
    mkdirSync(state);
    writeProject(project, files);
    await exercise({
      read: () => readTree(root),
      trails: async (argv) => {
        const child = Bun.spawn(
          [process.execPath, CLI_BIN, ...argv, '--permit', PERMIT, '--json'],
          {
            cwd: project,
            env: {
              ...process.env,
              // Bun would otherwise write its own cache under the new home.
              BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0',
              HOME: home,
              TRAILS_STATE_HOME: state,
              XDG_STATE_HOME: state,
            },
            stderr: 'pipe',
            stdout: 'ignore',
          }
        );
        const stderr = await new Response(child.stderr).text();
        return { exitCode: await child.exited, stderr };
      },
    });
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
};

const commandsResult = deriveCliCommands(app);
if (commandsResult.isErr()) {
  throw commandsResult.error;
}
const commands = new Map(
  commandsResult.value.map((command) => [command.trail.id, command])
);
const changingTrails = app.list().filter((entry) => entry.intent !== 'read');
const offersDryRun = (entry: (typeof changingTrails)[number]): boolean =>
  deriveDryRunSupport(entry, app).supported ||
  commands.get(entry.id)?.flags.some((flag) => flag.name === 'dry-run') ===
    true;
const offering = changingTrails.filter(offersDryRun);
const refusing = changingTrails.filter((entry) => !offersDryRun(entry));
const refusingCommands = refusing.flatMap(({ id }) => {
  const path = commands.get(id)?.path;
  return path === undefined ? [] : [{ id, path }];
});

describe('operator trails that change something', () => {
  test('each one that offers dry run has a case here', () => {
    expect(Object.keys(CASES).toSorted()).toEqual(
      offering.map((entry) => entry.id).toSorted()
    );
  });

  // They used to take it. Ignoring it would turn an old preview into a write.
  test.each([
    ['create.adapter', { name: 'sample', target: 'http' }],
    ['create.scaffold', { name: 'sample' }],
    ['dev.clean', { yes: true }],
    ['dev.reset', { yes: true }],
    ['draft.promote', { fromId: '_draft.note.export', toId: 'note.export' }],
    ['topo.unpin', { name: 'before', yes: true }],
  ])('%s refuses dryRun as an input', (id, input) => {
    const schema = app.get(id)?.input;

    expect(schema?.safeParse(input).success).toBe(true);
    expect(schema?.safeParse({ ...input, dryRun: true }).success).toBe(false);
  });

  test('only internal trails have no command to check', () => {
    const missing = refusing.filter((entry) => !commands.has(entry.id));

    expect(missing.map((entry) => entry.visibility)).toEqual(
      missing.map(() => 'internal')
    );
  });

  test.concurrent.each(Object.entries(CASES))(
    '%s changes nothing in a dry run',
    async (_id, { argv, before = [], confirm = [], files = {} }) => {
      await withSandbox(files, async ({ read, trails }) => {
        for (const setup of before) {
          expect(await trails(setup)).toMatchObject({ exitCode: 0 });
        }
        const original = read();

        const dryRun = await trails([...argv, '--dry-run']);

        expect(dryRun).toMatchObject({ exitCode: 0 });
        expect(read()).toEqual(original);

        const live = await trails([...argv, ...confirm]);

        expect(live).toMatchObject({ exitCode: 0 });
        expect(read()).not.toEqual(original);
      });
    },
    CASE_TIMEOUT_MS
  );

  test.concurrent.each(refusingCommands)(
    '$id refuses a dry run and changes nothing',
    async ({ path }) => {
      await withSandbox({}, async ({ read, trails }) => {
        const original = read();

        const refused = await trails([...path, '--dry-run']);

        expect(refused.exitCode).not.toBe(0);
        // Under a parent that has the flag, the message names both commands.
        expect(refused.stderr).toMatch(
          /unknown option '--dry-run'|--dry-run belongs to/u
        );
        expect(read()).toEqual(original);
      });
    },
    CASE_TIMEOUT_MS
  );
});
