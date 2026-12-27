import { afterEach, beforeEach } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { compileTrail } from '../trails/compile.js';
import { runTrail } from './run-trail.fixture.js';
import { workspaceFixtureRoot } from './workspace-fixture-root.fixture.js';

const fixtureParent = workspaceFixtureRoot;
export const deployAppModule = './src/app.ts';

let dir = '';

/** Root of the app the current test wrote. */
export const deployAppRoot = (): string => dir;
let stateHome = '';
let originalStateHome: string | undefined;

/** Give every test in a file its own empty app and its own Trails state. */
export const useDeployApp = (): void => {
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
};

export const writeApp = (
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
  on: [schedule('schedule.nightly', { cron: '0 3 * * *', timezone: '${timezone}' })],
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

export const writeBuild = (worker: object): void => {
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

export const compile = async (): Promise<void> => {
  const compiled = await runTrail(
    compileTrail,
    { module: deployAppModule, rootDir: dir },
    { cwd: dir } as never
  );
  compiled.unwrap();
};
