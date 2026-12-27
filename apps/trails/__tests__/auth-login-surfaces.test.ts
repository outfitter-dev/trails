import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  Result,
  executeTrail,
  surfaceOverlay,
  topo,
  trail,
  zodToJsonSchema,
} from '@ontrails/core';
import type { OverlayEnvelopeLike, Topo } from '@ontrails/core';
import { z } from 'zod';

import { deriveCliCommands } from '@ontrails/cli';
import { deriveHttpRoutes } from '@ontrails/http';
import { deriveMcpTools } from '@ontrails/mcp';
import {
  TRAILS_LOCK_SCHEMA_VERSION,
  deriveTopoGraph,
  deriveTopoGraphHash,
  wayfindContractTrail,
  wayfindDescribeTrail,
  wayfindTrailsTrail,
  writeTrailsLock,
} from '@ontrails/topography';
import { testTempDir } from '@ontrails/test-support';
import { authLogin } from '@ontrails/permits';
import { createProgram } from '@ontrails/commander';
import { runWarden } from '@ontrails/warden';
import type { TrailsLock } from '@ontrails/topography';

/** What a schema with defaults receives when the caller passes nothing. */
const omitted: unknown = undefined;

const tempLockDirs: string[] = [];
afterEach(() => {
  for (const dir of tempLockDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

const writeLockFromApp = async (
  app: Topo,
  overlays?: readonly OverlayEnvelopeLike[]
): Promise<string> => {
  const dir = mkdtempSync(join(tmpdir(), 'trails-auth-lock-'));
  tempLockDirs.push(dir);
  const derived = deriveTopoGraph(
    app,
    overlays === undefined ? undefined : { overlays }
  );
  const { generatedAt: _generatedAt, ...topoGraph } = derived;
  await writeTrailsLock(
    {
      scope: { app: app.name },
      summary: {
        entities: topoGraph.entries.filter((e) => e.kind === 'entity').length,
        resources: topoGraph.entries.filter((e) => e.kind === 'resource')
          .length,
        signals: topoGraph.entries.filter((e) => e.kind === 'signal').length,
        trails: topoGraph.entries.filter((e) => e.kind === 'trail').length,
      },
      topoGraph: topoGraph as TrailsLock['topoGraph'],
      topoGraphHash: deriveTopoGraphHash(topoGraph),
      version: TRAILS_LOCK_SCHEMA_VERSION,
    },
    { dir }
  );
  return dir;
};

const configured = () =>
  authLogin({
    adapter: 'jwt',
    audience: 'https://app.example',
    issuer: 'https://issuer.example',
    login: {
      clientId: 'native-client',
      grantTypes: ['authorization_code'],
      redirectUris: ['http://127.0.0.1/callback'],
      resource: 'https://app.example',
      scopes: [],
    },
  });

test('compiled scalar CLI aliases resolve identically at Commander startup across disjoint surfaces', async () => {
  let invoked = false;
  const local = trail('auth.login', {
    allowedSurfaces: ['cli'],
    implementation: () => {
      invoked = true;
      return Result.ok({ ok: true });
    },
    input: z.object({}),
    output: z.object({ ok: z.boolean() }),
  });
  const remote = trail('auth.status', {
    allowedSurfaces: ['http'],
    implementation: () => Result.ok({ ok: true }),
    input: z.object({}),
    output: z.object({ ok: z.boolean() }),
  });
  const graph = topo('alias-app', { local, remote });
  const overlays = [surfaceOverlay({ cli: { signin: 'auth.*' } })];
  const compiled = deriveTopoGraph(graph, { overlays });
  expect(
    compiled.entries.find((entry) => entry.id === remote.id)?.cli
  ).toBeUndefined();
  expect(
    compiled.entries.find((entry) => entry.id === local.id)?.cli?.routes
  ).toContainEqual(
    expect.objectContaining({ path: ['signin'], target: local.id })
  );
  const program = createProgram(graph, { onResult: async () => {}, overlays });
  await program.parseAsync(['node', 'app', 'signin']);
  expect(invoked).toBe(true);
});

test('static membership and CLI-only availability persist in the graph artifact', () => {
  const graph = deriveTopoGraph(topo('app', configured()));
  const serialized = JSON.stringify(graph);
  const stored = JSON.parse(serialized) as typeof graph;
  const login = stored.entries.find((entry) => entry.id === 'auth.login');
  const logout = stored.entries.find((entry) => entry.id === 'auth.logout');
  const status = stored.entries.find((entry) => entry.id === 'auth.status');
  expect(login?.allowedSurfaces).toEqual(['cli']);
  expect(login?.surfaces).toEqual([]);
  expect(login?.cli?.path).toEqual(['auth', 'login']);
  expect(logout?.allowedSurfaces).toEqual(['cli']);
  expect(logout?.surfaces).toEqual([]);
  expect(logout?.cli?.path).toEqual(['auth', 'logout']);
  expect(status?.allowedSurfaces).toEqual(['cli']);
  expect(status?.surfaces).toEqual([]);
  expect(status?.cli?.path).toEqual(['auth', 'status']);
  const ineligible = deriveTopoGraph(
    topo('app', authLogin({ adapter: 'none' }))
  );
  expect(ineligible.entries.some((entry) => entry.id === 'auth.login')).toBe(
    false
  );
  expect(ineligible.entries.some((entry) => entry.id === 'auth.logout')).toBe(
    false
  );
  expect(ineligible.entries.some((entry) => entry.id === 'auth.status')).toBe(
    false
  );
});

test('HTTP and MCP exclude login, logout and status under broad and exact includes', () => {
  const graph = topo('app', configured());
  for (const include of [
    ['**'],
    ['auth.login'],
    ['auth.logout'],
    ['auth.status'],
  ]) {
    expect(deriveHttpRoutes(graph, { include }).unwrap()).toEqual([]);
    expect(deriveMcpTools(graph, { include }).unwrap()).toEqual([]);
  }
});

test('expanded MCP app bindings cannot expose auth family trails', () => {
  const graph = topo('app', configured());
  const tools = deriveMcpTools(graph, {
    overlays: [surfaceOverlay({ mcp: { account: ['auth.*'] } })],
  });
  if (tools.isOk()) {
    expect(tools.value).toEqual([]);
  } else {
    expect(tools.error.message).toContain('resolves to no trails');
  }
});

test('stored broad MCP bindings retain only available members', () => {
  const graph = topo('app', configured(), {
    show: trail('auth.show', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      intent: 'read',
      output: z.object({ ok: z.boolean() }),
    }),
  });
  const overlays = [surfaceOverlay({ mcp: { account: ['auth.*'] } })];
  const stored = deriveTopoGraph(graph, { overlays });
  expect(stored.trailheads?.[0]?.memberIds).toEqual(['auth.show']);
  const tools = deriveMcpTools(graph, { overlays }).unwrap();
  expect(tools).toHaveLength(1);
});

test('auth secrets and credential values never establish graph eligibility', () => {
  const module = configured();
  const config = module.auth.config?.parse(omitted);
  if (config === undefined) {
    throw new Error('Expected static auth configuration');
  }
  const withSecret = authLogin({
    ...config,
    adapter: 'jwt',
    secret: 'private-config-sentinel',
  });
  const serialized = JSON.stringify(deriveTopoGraph(topo('app', withSecret)));
  expect(serialized).not.toContain('private-config-sentinel');
  expect(serialized).not.toContain('accessToken');
  expect(serialized).not.toContain('refreshToken');
  const schema = withSecret.auth.config;
  if (schema === undefined) {
    throw new Error('Expected the static auth config schema');
  }
  const jsonSchema = zodToJsonSchema(schema);
  expect(jsonSchema).toHaveProperty('anyOf');
  expect(JSON.stringify(jsonSchema)).not.toContain('private-config-sentinel');
  expect(JSON.stringify(z.toJSONSchema(schema))).not.toContain(
    'private-config-sentinel'
  );
  expect(schema.parse(omitted)).toHaveProperty(
    'secret',
    'private-config-sentinel'
  );
});

test('derived login and logout shortcuts appear in lock facts and Wayfinder unless opted out or ineligible', async () => {
  const graph = topo('app', configured());
  const defaultDir = await writeLockFromApp(graph);

  const describedLogin = await executeTrail(wayfindDescribeTrail, {
    dir: defaultDir,
    id: 'auth.login',
  });
  expect(
    (
      describedLogin.unwrap() as {
        entity: { cli?: { routes?: readonly unknown[] } };
      }
    ).entity.cli?.routes
  ).toEqual([
    {
      kind: 'canonical',
      path: ['auth', 'login'],
      source: 'derived',
      target: 'auth.login',
    },
    {
      kind: 'alias',
      path: ['login'],
      source: 'derived',
      target: 'auth.login',
    },
  ]);

  const contractLogout = await executeTrail(wayfindContractTrail, {
    dir: defaultDir,
    id: 'auth.logout',
  });
  expect(
    (
      contractLogout.unwrap() as {
        contract: { cli?: { routes?: readonly unknown[] } };
      }
    ).contract.cli?.routes
  ).toEqual([
    {
      kind: 'canonical',
      path: ['auth', 'logout'],
      source: 'derived',
      target: 'auth.logout',
    },
    {
      kind: 'alias',
      path: ['logout'],
      source: 'derived',
      target: 'auth.logout',
    },
  ]);

  const listResult = await executeTrail(wayfindTrailsTrail, {
    dir: defaultDir,
    filters: { idGlob: 'auth.*' },
  });
  const listed = (
    listResult.unwrap() as {
      trails: readonly { id: string; cli?: { routes?: readonly unknown[] } }[];
    }
  ).trails;
  expect(listed.map((entry) => entry.id)).toEqual([
    'auth.login',
    'auth.logout',
    'auth.status',
  ]);
  expect(
    listed.find((entry) => entry.id === 'auth.login')?.cli?.routes
  ).toContainEqual({
    kind: 'alias',
    path: ['login'],
    source: 'derived',
    target: 'auth.login',
  });

  const optedOutOverlays = [surfaceOverlay({ cliShortcuts: false })];
  const optedOutDir = await writeLockFromApp(graph, optedOutOverlays);
  const optedOutDescribed = await executeTrail(wayfindDescribeTrail, {
    dir: optedOutDir,
    id: 'auth.login',
  });
  expect(
    (
      optedOutDescribed.unwrap() as {
        entity: { cli?: { routes?: readonly unknown[] } };
      }
    ).entity.cli?.routes
  ).toEqual([
    {
      kind: 'canonical',
      path: ['auth', 'login'],
      source: 'derived',
      target: 'auth.login',
    },
  ]);
  const cliCommandsOptedOut = deriveCliCommands(graph, {
    overlays: optedOutOverlays,
  }).unwrap();
  expect(
    cliCommandsOptedOut.find((c) => c.trail.id === 'auth.logout')?.routes
  ).toEqual([
    {
      kind: 'canonical',
      path: ['auth', 'logout'],
      source: 'derived',
      target: 'auth.logout',
    },
  ]);

  const collidingApp = topo('app', configured(), {
    appLogin: trail('login', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
    }),
  });
  // Without a root, Warden reads every file in the app.
  const wardenClash = await runWarden({
    rootDir: testTempDir('trails-auth-warden-'),
    tier: 'topo-aware',
    topo: collidingApp,
  });
  expect(
    wardenClash.diagnostics.some(
      (d) =>
        d.rule === 'cli-command-route-coherence' &&
        d.message.includes('collision on "login"')
    )
  ).toBe(true);
});
