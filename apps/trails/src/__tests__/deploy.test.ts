import { expect, test } from 'bun:test';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import {
  CancelledError,
  ConflictError,
  InternalError,
  Result,
  ValidationError,
} from '@ontrails/core';

import { deployEngine } from '../deploy-engine.js';
import type { DeployEngine } from '../deploy-engine.js';
import { deployTrail } from '../trails/deploy.js';
import {
  compile,
  deployAppModule,
  deployAppRoot,
  useDeployApp,
  writeApp,
  writeBuild,
} from './deploy-app.fixture.js';
import { appendEntryForce } from './resolve-fixture.js';
import { runTrail } from './run-trail.fixture.js';

useDeployApp();

const goodWorker = {
  env: { FLAGS: { type: 'kv' } },
  triggers: [{ schedule: '0 3 * * *', type: 'scheduled' }],
};

/** An engine that records its commands and writes `worker` when it builds. */
const createEngine = (worker: object | undefined = goodWorker) => {
  const commands: string[] = [];
  const engine: DeployEngine = {
    execute: ({ args, cwd }) => {
      expect(cwd).toBe(deployAppRoot());
      commands.push(args.join(' '));
      if (args[0] === 'build' && worker !== undefined) {
        writeBuild(worker);
      }
      return Promise.resolve(Result.ok());
    },
    locate: () => 'cf',
  };
  return { commands, engine };
};

const staging: { profile?: string } = { profile: 'staging' };

const deploy = (
  engine: DeployEngine,
  input = staging,
  dryRun = false,
  cwd = deployAppRoot()
) =>
  runTrail(
    deployTrail,
    { ...input, module: deployAppModule, rootDir: deployAppRoot() },
    {
      cwd,
      dryRun,
      resources: { [deployEngine.id]: engine },
    }
  );

test('builds, checks the build, then ships that same build', async () => {
  writeApp();
  await compile();
  const { commands, engine } = createEngine();

  const deployed = await deploy(engine);

  expect(deployed.unwrap()).toMatchObject({
    nextCommands: [],
    profile: 'staging',
    provider: 'cloudflare',
    status: 'deployed',
  });
  expect(commands).toEqual([
    'build --mode staging',
    'deploy --prebuilt --mode staging',
  ]);
});

test('stops on a stale lock before the build, and names the drift', async () => {
  writeApp();
  await compile();
  writeApp(undefined, 'Europe/Paris');
  const { commands, engine } = createEngine();

  const deployed = await deploy(engine);

  expect(deployed.isErr() && deployed.error).toBeInstanceOf(ConflictError);
  expect(deployed.isErr() && deployed.error.message).toContain(
    'overlay "deploy" modified'
  );
  expect(commands).toEqual([]);
});

test('does not name an entry that only has an accepted force record', async () => {
  writeApp();
  await compile();
  appendEntryForce(join(deployAppRoot(), 'trails.lock'), {
    acceptedAt: '2026-10-01T00:00:00.000Z',
    change: 'modified',
    detail: 'Accepted earlier',
    id: 'flags',
    kind: 'resource',
    severity: 'breaking',
    source: 'trails compile --force',
  });
  writeApp(undefined, 'Europe/Paris');

  const deployed = await deploy(createEngine().engine);
  const message = deployed.isErr() ? deployed.error.message : '';

  expect(message).toContain('overlay "deploy" modified');
  expect(message).not.toContain('"flags"');
});

/** Overlays whose provider writes `file` once it has read the build. */
const overlaysThatWrite = (file: string): string => `deployOverlay, {
  ...cloudflareOverlay,
  deployProvider: {
    ...cloudflareOverlay.deployProvider,
    verifyOutput: async (input) => {
      const verified = await cloudflareOverlay.deployProvider.verifyOutput(input);
      await Bun.write(${JSON.stringify(join(deployAppRoot(), file))}, 'later');
      return verified;
    },
  },
}`;

test.each([
  ['replaced', '.cloudflare/output/v1/config.json'],
  // The other build wrote the root config before this check began.
  [
    'changed only the Worker of',
    '.cloudflare/output/v1/workers/default/index.js',
  ],
])('does not ship a build that another one %s', async (_label, file) => {
  writeApp(overlaysThatWrite(file));
  await compile();
  const { commands, engine } = createEngine();

  const deployed = await deploy(engine);

  expect(deployed.isErr() && deployed.error).toBeInstanceOf(ConflictError);
  expect(deployed.isErr() && deployed.error.message).toContain(
    'Another build changed'
  );
  expect(commands).toEqual(['build --mode staging']);
});

test('names a trail whose only change is a description', async () => {
  writeApp();
  await compile();
  const file = join(deployAppRoot(), 'src/app.ts');
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(
      'input: z.object({})',
      "input: z.object({}).describe('Nothing')"
    )
  );

  const deployed = await deploy(createEngine().engine);

  expect(deployed.isErr() && deployed.error.message).toContain(
    'trail "flags.sync" modified'
  );
});

test('stops before the build when the provider cannot run the app', async () => {
  writeApp(undefined, 'Europe/Paris');
  await compile();
  const { commands, engine } = createEngine();

  const deployed = await deploy(engine);

  expect(deployed.isErr() && deployed.error).toBeInstanceOf(ValidationError);
  expect(deployed.isErr() && deployed.error.message).toContain('Europe/Paris');
  expect(commands).toEqual([]);
});

test('does not ship a build that lost a binding', async () => {
  writeApp();
  await compile();
  const { commands, engine } = createEngine({ ...goodWorker, env: {} });

  const deployed = await deploy(engine);

  expect(deployed.isErr() && deployed.error.message).toContain('"FLAGS"');
  expect(commands).toEqual(['build --mode staging']);
});

test('does not ship when the build wrote nothing or failed', async () => {
  writeApp();
  await compile();
  const empty = createEngine();
  const failing: DeployEngine = {
    ...empty.engine,
    execute: ({ args }) => {
      empty.commands.push(args.join(' '));
      return Promise.resolve(Result.err(new InternalError('no build')));
    },
  };

  const failed = await deploy(failing, {});
  expect(failed.isErr() && failed.error.message).toBe('no build');

  const silent = await deploy({
    ...failing,
    execute: ({ args }) => {
      empty.commands.push(args.join(' '));
      return Promise.resolve(Result.ok());
    },
  });
  expect(silent.isErr() && silent.error.message).toContain(
    'without writing any build output'
  );
  expect(empty.commands).toEqual(['build', 'build --mode staging']);
});

test('a dry run says what it would run, and runs nothing', async () => {
  writeApp();
  await compile();
  const { commands, engine } = createEngine();

  const planned = await deploy(engine, { profile: 'staging' }, true);

  expect(planned.unwrap()).toMatchObject({
    nextCommands: [
      { command: 'cf build --mode staging' },
      { command: 'cf deploy --prebuilt --mode staging' },
    ],
    status: 'planned',
  });
  expect(commands).toEqual([]);
});

test('hands over the remaining steps when the tool is not installed', async () => {
  writeApp();
  await compile();
  const { commands, engine } = createEngine();

  const missing: DeployEngine = {
    ...engine,
    locate: (_bin, roots) => {
      expect(roots).toContain(deployAppRoot());
      return [].at(0);
    },
  };

  const handoff = await deploy(missing);

  expect(handoff.unwrap()).toMatchObject({
    nextCommands: [
      { command: 'bun add --dev cf@^1.0.0' },
      { command: 'bunx cf auth login' },
      {
        command: `trails deploy --root-dir ${deployAppRoot()} --module ${deployAppModule} --provider cloudflare --profile staging`,
      },
    ],
    status: 'handoff',
  });

  // From another directory, the tool still runs in the app, and `trails` runs
  // where the caller was.
  const elsewhere = await deploy(
    missing,
    staging,
    false,
    dirname(deployAppRoot())
  );
  expect(elsewhere.unwrap().nextCommands).toMatchObject([
    { cwd: deployAppRoot(), needsPerson: false },
    { cwd: deployAppRoot(), needsPerson: true },
    { cwd: dirname(deployAppRoot()), needsPerson: true },
  ]);
  expect(elsewhere.unwrap().formatted).toContain(
    `cd ${deployAppRoot()} && bun add --dev cf@^1.0.0`
  );
  // The text is for the shell the CLI started in, not for `cwd`, so the last
  // step names its directory too.
  expect(elsewhere.unwrap().formatted).toContain(
    `cd ${dirname(deployAppRoot())} && trails deploy`
  );
  expect(commands).toEqual([]);
});

test('refuses a profile that could be read as a flag', async () => {
  const { commands, engine } = createEngine();

  for (const profile of ['--force', '']) {
    const deployed = await deploy(engine, { profile });

    expect(deployed.isErr() && deployed.error).toBeInstanceOf(ValidationError);
  }
  expect(commands).toEqual([]);
});

test('quotes a profile in the commands it prints', async () => {
  writeApp();
  await compile();

  const planned = await deploy(
    createEngine().engine,
    { profile: 'QA EU' },
    true
  );

  expect(planned.unwrap().nextCommands).toMatchObject([
    { command: "cf build --mode 'QA EU'" },
    { command: "cf deploy --prebuilt --mode 'QA EU'" },
  ]);
});

const runCli = (...args: string[]) => {
  const { exitCode, stderr, stdout } = Bun.spawnSync({
    cmd: [
      process.execPath,
      resolve(import.meta.dir, '../../bin/trails.ts'),
      'deploy',
      '--module',
      deployAppModule,
      '--root-dir',
      deployAppRoot(),
      '--permit',
      '{"id":"test","scopes":["deploy:write"]}',
      ...args,
    ],
    cwd: deployAppRoot(),
    env: { ...process.env, NO_COLOR: '1' },
    stderr: 'pipe',
    stdout: 'pipe',
  });
  return { exitCode, stderr: stderr.toString(), stdout: stdout.toString() };
};

/** Install a stand-in for `cf` that notes its arguments. */
const installProgram = ({
  buildCommand = 'touch .cloudflare/output/v1/config.json',
  deployExitCode = 0,
} = {}): string => {
  const directory = join(deployAppRoot(), 'node_modules/.bin');
  mkdirSync(directory, { recursive: true });
  const program = join(directory, 'cf');
  const log = join(deployAppRoot(), 'cf.log');
  writeFileSync(
    program,
    `#!/bin/sh
echo "$@" >> "${log}"
echo "progress from $1"
if [ "$1" = build ]; then ${buildCommand}; fi
if [ "$1" = deploy ]; then exit ${deployExitCode}; fi
`
  );
  chmodSync(program, 0o755);
  return log;
};

test('the CLI runs the installed tool and keeps its output off stdout', async () => {
  writeApp();
  await compile();
  writeBuild(goodWorker);
  const log = installProgram();

  const deployed = runCli('--profile', 'staging', '--json');

  expect(deployed.exitCode).toBe(0);
  expect(JSON.parse(deployed.stdout)).toMatchObject({ status: 'deployed' });
  expect(deployed.stderr).toContain('progress from deploy');
  expect(readFileSync(log, 'utf8')).toBe(
    'build --mode staging\ndeploy --prebuilt --mode staging\n'
  );
}, 60_000);

test('the CLI does not ship output from an earlier build', async () => {
  writeApp();
  await compile();
  writeBuild(goodWorker);
  const log = installProgram({ buildCommand: 'true' });

  const deployed = runCli();

  expect(deployed.exitCode).not.toBe(0);
  expect(deployed.stderr).toContain('from an earlier build');
  expect(readFileSync(log, 'utf8')).toBe('build\n');
}, 60_000);

test('the engine does not start a command that is already cancelled', async () => {
  const engine = await deployEngine.create({} as never);
  const cancelled = await engine.unwrap().execute({
    abortSignal: AbortSignal.abort(),
    args: ['build'],
    cwd: deployAppRoot(),
    program: '/does/not/exist',
  });

  expect(cancelled.isErr() && cancelled.error).toBeInstanceOf(CancelledError);
});

test('the engine keeps a success that a cancel arrives with', async () => {
  const created = await deployEngine.create({} as never);
  const engine = created.unwrap();
  // The child outlives the cancel, and then reports how its work ended.
  const runCancelled = (exitCode: number) =>
    engine.execute({
      abortSignal: AbortSignal.timeout(500),
      args: [
        '-c',
        `trap 'exit ${exitCode}' TERM; while :; do sleep 0.05; done`,
      ],
      cwd: deployAppRoot(),
      program: '/bin/sh',
    });

  const [finished, stopped] = await Promise.all([
    runCancelled(0),
    runCancelled(1),
  ]);

  expect(finished.isOk()).toBe(true);
  expect(stopped.isErr() && stopped.error).toBeInstanceOf(CancelledError);
});

test('the CLI fails when the tool fails, and when it is missing', async () => {
  writeApp();
  await compile();
  writeBuild(goodWorker);

  const missing = runCli();
  expect(missing.exitCode).toBe(1);
  expect(missing.stdout).toContain('NOT DEPLOYED');
  const plannedWithoutTool = runCli('--dry-run');
  expect(plannedWithoutTool.exitCode).toBe(0);
  expect(plannedWithoutTool.stdout).toContain('cf deploy --prebuilt');

  const log = installProgram({ deployExitCode: 3 });
  const planned = runCli('--dry-run');
  expect(planned.exitCode).toBe(0);
  expect(planned.stdout).toContain('DRY RUN');
  expect(existsSync(log)).toBe(false);

  const failed = runCli();
  expect(failed.exitCode).not.toBe(0);
  expect(failed.stderr).toContain('exit code 3');
}, 60_000);
