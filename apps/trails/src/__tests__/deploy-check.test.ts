import { expect, test } from 'bun:test';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { ConflictError, NotFoundError } from '@ontrails/core';

import { deployCheckTrail } from '../trails/deploy-check.js';
import { wardenTrail } from '../trails/warden.js';
import {
  compile,
  deployAppModule,
  deployAppRoot,
  useDeployApp,
  writeApp,
  writeBuild,
} from './deploy-app.fixture.js';
import { runTrail } from './run-trail.fixture.js';

const trailsBin = resolve(import.meta.dir, '../../bin/trails.ts');
useDeployApp();

const check = (input: { profile?: string; provider?: string } = {}) =>
  runTrail(
    deployCheckTrail,
    { ...input, module: deployAppModule, rootDir: deployAppRoot() },
    {
      cwd: deployAppRoot(),
    } as never
  );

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
  const assets = join(
    deployAppRoot(),
    '.cloudflare/output/v1/workers/default/assets'
  );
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
  const assets = join(
    deployAppRoot(),
    '.cloudflare/output/v1/workers/default/assets'
  );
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
  expect(checked.isErr() && checked.error.message).toContain(
    'overlay "deploy" modified'
  );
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
  const lock = readFileSync(join(deployAppRoot(), 'trails.lock'), 'utf8');

  const run = Bun.spawnSync({
    cmd: [
      process.execPath,
      trailsBin,
      'deploy',
      'check',
      '--provider',
      'cloudflare',
      '--module',
      deployAppModule,
      '--root-dir',
      deployAppRoot(),
    ],
    cwd: deployAppRoot(),
    env: { ...process.env, NO_COLOR: '1' },
    stderr: 'pipe',
    stdout: 'pipe',
  });

  expect(run.stderr.toString()).toBe('');
  expect(run.stdout.toString()).toContain('Europe/Paris');
  expect(run.exitCode).toBe(1);
  expect(readFileSync(join(deployAppRoot(), 'trails.lock'), 'utf8')).toBe(lock);
}, 30_000);

test('Warden warns about a schedule the provider cannot run', async () => {
  // Warden needs only the provider's overlay, not the neutral one.
  writeApp('cloudflareOverlay', 'Europe/Paris');

  const governed = await runTrail(
    wardenTrail,
    { module: deployAppModule, rootDir: deployAppRoot() },
    { cwd: deployAppRoot() } as never
  );

  expect(governed.unwrap().diagnostics).toContainEqual(
    expect.objectContaining({
      message: expect.stringContaining('Cloudflare runs crons in UTC only.'),
      rule: 'unmaterialized-activation-source',
      severity: 'warn',
    })
  );
});
