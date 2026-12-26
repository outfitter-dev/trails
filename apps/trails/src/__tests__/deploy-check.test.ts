import { afterEach, beforeEach, expect, test } from 'bun:test';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { ConflictError, NotFoundError } from '@ontrails/core';

import { compileTrail } from '../trails/compile.js';
import { deployCheckTrail } from '../trails/deploy-check.js';
import { runTrail } from './run-trail.fixture.js';

const trailsBin = resolve(import.meta.dir, '../../bin/trails.ts');
const fixtureParent = resolve(import.meta.dir, '../..', '.tmp-tests');
const modulePath = './src/app.ts';

let dir = '';
let stateHome = '';
let originalStateHome: string | undefined;

beforeEach(() => {
  originalStateHome = process.env['TRAILS_STATE_HOME'];
  stateHome = mkdtempSync(join(tmpdir(), 'deploy-check-state-'));
  process.env['TRAILS_STATE_HOME'] = stateHome;
  mkdirSync(fixtureParent, { recursive: true });
  dir = mkdtempSync(join(fixtureParent, 'deploy-check-'));
  mkdirSync(join(dir, 'src'));
});

afterEach(() => {
  if (originalStateHome === undefined) {
    delete process.env['TRAILS_STATE_HOME'];
  } else {
    process.env['TRAILS_STATE_HOME'] = originalStateHome;
  }
  rmSync(stateHome, { force: true, recursive: true });
  rmSync(dir, { force: true, recursive: true });
});

const writeApp = (
  overlays = 'deployOverlay, cloudflareOverlay',
  timezone = 'UTC'
): void => {
  writeFileSync(
    join(dir, 'src/app.ts'),
    `import { Result, schedule, topo, trail } from '@ontrails/core';
import { cloudflareKv, cloudflareOverlay, createCloudflareOverlay } from '@ontrails/cloudflare';
import { createDeployOverlay, deployOverlay } from '@ontrails/deploy';
import { z } from 'zod';

const flags = cloudflareKv('flags', { binding: 'FLAGS' });
const sync = trail('flags.sync', {
  implementation: () => Result.ok({}),
  input: z.object({}),
  on: [schedule('nightly', { cron: '0 3 * * *', timezone: '${timezone}' })],
  output: z.object({}),
  resources: [flags],
});

export const app = topo('deploy-check-fixture', { flags, sync });
export const trailsOverlays = [${overlays}];
void cloudflareOverlay;
void createCloudflareOverlay;
void createDeployOverlay;
void deployOverlay;
`
  );
};

const writeBuild = (worker: object): void => {
  const root = join(dir, '.cloudflare/output/v1');
  mkdirSync(join(root, 'workers/default'), { recursive: true });
  writeFileSync(
    join(root, 'config.json'),
    JSON.stringify({ buildContext: { isPreview: false, mode: 'staging' } })
  );
  writeFileSync(
    join(root, 'workers/default/worker.config.json'),
    JSON.stringify({
      compatibilityDate: '2026-12-04',
      name: 'worker-staging',
      ...worker,
    })
  );
};

const compile = async (): Promise<void> => {
  const compiled = await runTrail(
    compileTrail,
    { module: modulePath, rootDir: dir },
    { cwd: dir } as never
  );
  compiled.unwrap();
};

const check = (input: { profile?: string; provider?: string } = {}) =>
  runTrail(deployCheckTrail, { ...input, module: modulePath, rootDir: dir }, {
    cwd: dir,
  } as never);

test('passes before a build, and says what only Cloudflare can run', async () => {
  writeApp();
  await compile();

  const checked = await check({ provider: 'cloudflare' });
  const report = checked.unwrap();

  expect(report).toMatchObject({
    build: { status: 'absent' },
    findings: [{ code: 'resource-target-locked', fact: { id: 'flags' } }],
    passed: true,
    provider: 'cloudflare',
  });
  expect(report.formatted).toContain('there is no build output yet');

  const unbuilt = await check({ profile: 'staging' });
  expect(unbuilt.isErr() && unbuilt.error).toBeInstanceOf(NotFoundError);
});

test('checks the build output when there is one', async () => {
  writeApp();
  await compile();
  writeBuild({
    env: { FLAGS: { type: 'kv' } },
    triggers: [{ schedule: '0 3 * * *', type: 'scheduled' }],
  });

  const passing = await check({ profile: 'staging' });
  expect(passing.unwrap()).toMatchObject({
    build: { profile: 'staging', status: 'verified' },
    passed: true,
  });

  writeBuild({ env: {}, triggers: [] });
  const failing = await check();
  const report = failing.unwrap();

  expect(report.passed).toBe(false);
  expect(report.findings.map(({ code }) => code)).toEqual([
    'resource-target-locked',
    'binding-missing',
    'schedule-missing',
  ]);
});

test('looks for assets below a path where the build has a file', async () => {
  const host = `{ mcp: { path: '/api/mcp' } }`;
  writeApp(`createDeployOverlay(${host}), createCloudflareOverlay(${host})`);
  await compile();
  writeBuild({
    env: { FLAGS: { type: 'kv' } },
    triggers: [{ schedule: '0 3 * * *', type: 'scheduled' }],
  });
  const assets = join(dir, '.cloudflare/output/v1/workers/default/assets');
  mkdirSync(assets);
  writeFileSync(join(assets, 'api'), 'a file, not a directory');

  const checked = await check();

  expect(checked.unwrap()).toMatchObject({
    build: { status: 'verified' },
    passed: true,
  });
});

test('does not take an empty assets directory for a file', async () => {
  const host = `{ mcp: { path: '/mcp' } }`;
  writeApp(`createDeployOverlay(${host}), createCloudflareOverlay(${host})`);
  await compile();
  writeBuild({
    env: { FLAGS: { type: 'kv' } },
    triggers: [{ schedule: '0 3 * * *', type: 'scheduled' }],
  });
  const assets = join(dir, '.cloudflare/output/v1/workers/default/assets');
  mkdirSync(join(assets, 'mcp'), { recursive: true });

  const empty = await check();
  rmSync(join(assets, 'mcp'), { recursive: true });
  writeFileSync(join(assets, 'mcp'), 'a file');
  const file = await check();

  expect(empty.unwrap().passed).toBe(true);
  expect(file.unwrap().passed).toBe(false);
});

test('stops on a stale lock before it checks anything else', async () => {
  writeApp();
  await compile();
  writeApp(undefined, 'Europe/Paris');

  const checked = await check();

  expect(checked.isErr() && checked.error).toBeInstanceOf(ConflictError);
  expect(checked.isErr() && checked.error.message).toContain('stale');
});

test('lists the providers an app has when the name does not match', async () => {
  writeApp();
  await compile();

  const checked = await check({ provider: 'fly' });

  expect(checked.isErr() && checked.error).toBeInstanceOf(NotFoundError);
  expect(checked.isErr() && checked.error.message).toContain('cloudflare');
});

test('says how to record deploy facts when the app does not', async () => {
  writeApp('cloudflareOverlay');
  await compile();

  const checked = await check();

  expect(checked.isErr() && checked.error.message).toContain(
    'createDeployOverlay'
  );
});

test('the CLI prints the report, fails on a blocking finding and writes nothing', async () => {
  writeApp(undefined, 'Europe/Paris');
  await compile();
  const lock = readFileSync(join(dir, 'trails.lock'), 'utf8');

  const run = Bun.spawnSync({
    cmd: [
      process.execPath,
      trailsBin,
      'deploy',
      'check',
      '--provider',
      'cloudflare',
      '--module',
      modulePath,
      '--root-dir',
      dir,
    ],
    cwd: dir,
    env: { ...process.env, NO_COLOR: '1' },
    stderr: 'pipe',
    stdout: 'pipe',
  });

  expect(run.stderr.toString()).toBe('');
  expect(run.stdout.toString()).toContain('Europe/Paris');
  expect(run.exitCode).toBe(1);
  expect(readFileSync(join(dir, 'trails.lock'), 'utf8')).toBe(lock);
}, 30_000);
