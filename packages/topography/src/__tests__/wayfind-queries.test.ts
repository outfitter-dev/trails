import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { z } from 'zod';

import {
  ConflictError,
  Result,
  createTrailContext,
  deriveTrailsDbPath,
  resource,
  signal,
  surfaceOverlay,
  topo,
  trail,
} from '@ontrails/core';
import {
  createTopoSnapshot,
  deriveTopoGraph,
  deriveTopoGraphHash,
  LOCK_MANIFEST_SCHEMA_VERSION,
  resolveWayfinderPopulation,
  resolveWayfinderRelations,
  wayfindAdaptersTrail,
  wayfindContractTrail,
  wayfindDescribeTrail,
  wayfindDiffTrail,
  wayfindErrorsTrail,
  wayfindExamplesTrail,
  wayfindImpactTrail,
  wayfindNearbyTrail,
  wayfindOverlayTrail,
  wayfindOverviewTrail,
  wayfinderTopo,
  wayfindSearchTrail,
  wayfindSurfacesTrail,
  wayfindTrailsTrail,
  wayfindVersionsTrail,
  writeLockManifest,
  writeTopoGraph,
  writeTrailsLock,
} from '../index.js';
import type {
  LockManifest,
  TopoGraph,
  TopoGraphEntry,
  TrailsLock,
} from '../types.js';

let tempDir: string;

const db = resource('db.main', {
  create: () => Result.ok({}),
  mock: () => ({}),
});

const userCreated = signal('user.created', {
  payload: z.object({ id: z.string() }),
});

const userShow = trail('user.show', {
  examples: [{ expected: { id: 'u1' }, input: {}, name: 'Basic' }],
  implementation: () => Result.ok({ id: 'u1' }),
  input: z.object({}),
  intent: 'read',
  output: z.object({ id: z.string() }),
  resources: [db],
});

const userCreate = trail('user.create', {
  cli: {
    aliases: ['add'],
  },
  fires: [userCreated],
  implementation: () => Result.ok({ id: 'u1' }),
  input: z.object({ name: z.string() }),
  intent: 'write',
  output: z.object({ id: z.string() }),
  resources: [db],
});

const auditRebuild = trail('audit.rebuild', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
  intent: 'destroy',
  on: [userCreated],
  output: z.object({ ok: z.boolean() }),
});

const inviteCreate = trail('invite.create', {
  examples: [
    {
      expected: { greeting: 'Hello, Ada!' },
      input: { name: 'Ada' },
      name: 'Current greeting',
    },
  ],
  implementation: (input) => Result.ok({ greeting: `Hello, ${input.name}!` }),
  input: z.object({ name: z.string() }),
  output: z.object({ greeting: z.string() }),
  version: 2,
  versions: {
    1: {
      examples: [
        {
          expected: { greeting: 'Hi, Ada.' },
          input: { name: 'Ada' },
          name: 'Legacy greeting',
        },
      ],
      implementation: (input) => Result.ok({ greeting: `Hi, ${input.name}.` }),
      input: z.object({ name: z.string() }),
      output: z.object({ greeting: z.string() }),
      resources: [db],
      status: { state: 'deprecated', successor: 2 },
    },
  },
});

const app = () =>
  topo('demo', {
    auditRebuild,
    db,
    inviteCreate,
    userCreate,
    userCreated,
    userShow,
  });

const withSurfaces = (topoGraph: TopoGraph): TopoGraph => ({
  ...topoGraph,
  entries: topoGraph.entries.map((entry): TopoGraphEntry => {
    if (entry.id === 'user.show') {
      return { ...entry, surfaces: ['mcp'] };
    }
    if (entry.id === 'user.create') {
      return { ...entry, surfaces: ['cli'] };
    }
    return entry;
  }),
  generatedAt: '2026-06-04T00:00:00.000Z',
});

const artifactsDir = () => join(tempDir, '.trails');

const artifactsDirFor = (rootDir: string) => join(rootDir, '.trails');

const countEntries = (
  topoGraph: TopoGraph,
  kind: TopoGraphEntry['kind']
): number => topoGraph.entries.filter((entry) => entry.kind === kind).length;

const lockManifestFor = (topoGraph: TopoGraph): LockManifest => ({
  artifacts: [
    {
      path: 'topo.lock',
      role: 'topo',
      sha256: deriveTopoGraphHash(topoGraph),
    },
  ],
  scope: { app: 'demo' },
  summary: {
    entities: countEntries(topoGraph, 'entity'),
    resources: countEntries(topoGraph, 'resource'),
    signals: countEntries(topoGraph, 'signal'),
    trails: countEntries(topoGraph, 'trail'),
  },
  version: LOCK_MANIFEST_SCHEMA_VERSION,
});

const writeArtifactsAt = async (
  rootDir: string,
  transform?: (topoGraph: TopoGraph) => TopoGraph
): Promise<TopoGraph> => {
  const baseTopoGraph = withSurfaces(
    deriveTopoGraph(app(), {
      overlays: [
        surfaceOverlay({
          cli: { 'u.create': 'user.create' },
          mcp: { users: ['user.*'] },
        }),
      ],
    })
  );
  const topoGraph = transform?.(baseTopoGraph) ?? baseTopoGraph;
  await writeTrailsLock(
    {
      scope: { app: 'demo' },
      summary: lockManifestFor(topoGraph).summary,
      topoGraph,
      topoGraphHash: deriveTopoGraphHash(topoGraph),
      version: 5,
    } as TrailsLock,
    { dir: rootDir }
  );
  return topoGraph;
};

const writeArtifacts = async (
  transform?: (topoGraph: TopoGraph) => TopoGraph
): Promise<TopoGraph> => writeArtifactsAt(tempDir, transform);

const writeLegacyPlainArtifactsAt = async (rootDir: string) => {
  const graph = app();
  const topoGraph = deriveTopoGraph(graph);
  await writeTopoGraph(topoGraph, { dir: artifactsDirFor(rootDir) });
  await writeLockManifest(lockManifestFor(topoGraph), {
    dir: artifactsDirFor(rootDir),
  });
  return graph;
};

const writeFile = async (
  rootDir: string,
  path: string,
  value: string
): Promise<void> => {
  const filePath = join(rootDir, path);
  await mkdir(dirname(filePath), { recursive: true });
  await Bun.write(filePath, value);
};

const writeJson = async (
  rootDir: string,
  path: string,
  value: Readonly<Record<string, unknown>>
): Promise<void> =>
  writeFile(rootDir, path, `${JSON.stringify(value, null, 2)}\n`);

const writeAdapterWorkspace = async (rootDir: string): Promise<void> => {
  await writeJson(rootDir, 'package.json', {
    name: 'fixture-root',
    workspaces: ['packages/*', 'adapters/*'],
  });
  await writeJson(rootDir, 'packages/http/package.json', {
    exports: {
      '.': './src/index.ts',
      './package.json': './package.json',
      './testing': './src/testing.ts',
    },
    name: '@demo/http',
    trails: {
      adapterTargets: {
        http: {
          conformance: {
            adapterType: 'HttpAdapterConformanceAdapter',
            casesFactory: 'createHttpAdapterConformanceCases',
            runner: 'runConformance',
          },
          placements: ['extracted'],
          testingImport: '@demo/http/testing',
        },
      },
    },
  });
  await writeFile(
    rootDir,
    'packages/http/src/index.ts',
    'export const http = {};\n'
  );
  await writeFile(
    rootDir,
    'packages/http/src/testing.ts',
    [
      'export interface HttpAdapterConformanceAdapter {}',
      'export const createHttpAdapterConformanceCases = () => [];',
      'export const runConformance = () => undefined;',
      '',
    ].join('\n')
  );
  await writeJson(rootDir, 'adapters/hono/package.json', {
    dependencies: {
      '@ontrails/core': 'workspace:^',
      hono: '^4.7.0',
    },
    exports: {
      '.': './src/index.ts',
      './package.json': './package.json',
    },
    name: '@demo/hono',
    peerDependencies: {
      '@demo/http': 'workspace:^',
    },
    trails: {
      adapter: {
        target: 'http',
      },
    },
  });
  await writeFile(
    rootDir,
    'adapters/hono/src/index.ts',
    'export const honoAdapter = {};\n'
  );
  await writeFile(
    rootDir,
    'adapters/hono/src/__tests__/conformance.test.ts',
    "import { createHttpAdapterConformanceCases, runConformance } from '@demo/http/testing';\n\nrunConformance({ name: '@demo/hono' }, createHttpAdapterConformanceCases());\n"
  );
};

const seedTopoStoreAt = (rootDir: string, graph = app()) => {
  const snapshot = createTopoSnapshot(graph, {
    createdAt: '2026-06-04T00:00:00.000Z',
    gitSha: 'abc123',
    rootDir,
  });
  if (snapshot.isErr()) {
    throw snapshot.error;
  }
  return snapshot.value;
};

const ctx = () => createTrailContext({ cwd: tempDir, workspaceRoot: tempDir });

const expectOk = async <TValue>(
  result: Promise<Result<TValue, unknown>>
): Promise<TValue> => {
  const awaited = await result;
  expect(awaited.isOk()).toBe(true);
  if (awaited.isErr()) {
    throw awaited.error;
  }
  return awaited.value;
};

beforeEach(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'wayfinder-queries-test-'));
  await writeArtifacts();
});

afterEach(async () => {
  await rm(tempDir, { force: true, recursive: true });
});

describe('wayfinder graph-read query trails', () => {
  test('exports the v0 query catalog as a topo', () => {
    expect([...wayfinderTopo.ids()].toSorted()).toEqual([
      'wayfind.adapters',
      'wayfind.contract',
      'wayfind.describe',
      'wayfind.diff',
      'wayfind.entities',
      'wayfind.errors',
      'wayfind.examples',
      'wayfind.impact',
      'wayfind.nearby',
      'wayfind.overlay',
      'wayfind.overview',
      'wayfind.resources',
      'wayfind.search',
      'wayfind.signals',
      'wayfind.surfaces',
      'wayfind.trailheads',
      'wayfind.trails',
      'wayfind.versions',
    ]);
  });

  test('lists adapter facts from workspace package evidence', async () => {
    await writeAdapterWorkspace(tempDir);

    const result = await expectOk(
      wayfindAdaptersTrail.implementation({ rootDir: tempDir }, ctx())
    );

    expect(result.counts).toEqual({
      available: 1,
      configured: 1,
      diagnostics: 0,
      observed: 0,
      used: 1,
    });
    expect(result.adapters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: '@demo/http:http:available',
          kind: 'available',
          ownerPackage: '@demo/http',
          target: 'http',
          targetKey: '@demo/http:http',
        }),
        expect.objectContaining({
          key: '@demo/hono:http:configured',
          kind: 'configured',
          packageName: '@demo/hono',
          target: 'http',
          targetKey: '@demo/http:http',
        }),
        expect.objectContaining({
          key: '@demo/hono:http:used',
          kind: 'used',
          packageName: '@demo/hono',
          provenance: expect.objectContaining({
            paths: [
              expect.stringContaining(
                'adapters/hono/src/__tests__/conformance.test.ts'
              ),
            ],
            source: 'conformance-test',
          }),
          target: 'http',
          targetKey: '@demo/http:http',
        }),
      ])
    );
    expect(
      result.adapters.filter((entry) => entry.kind === 'configured')
    ).toHaveLength(1);
    const configured = await expectOk(
      wayfindAdaptersTrail.implementation(
        { filters: { kind: 'configured' }, rootDir: tempDir },
        ctx()
      )
    );
    expect(configured.adapters.map((entry) => entry.kind)).toEqual([
      'configured',
    ]);
  });

  test('reads a namespaced lock overlay generically', async () => {
    await writeArtifacts((topoGraph) => ({
      ...topoGraph,
      overlays: {
        cloudflare: { workers: [{ name: 'edge' }] },
        'future.family': { facts: true },
      },
    }));

    const result = await expectOk(
      wayfindOverlayTrail.implementation(
        { namespace: 'cloudflare', rootDir: tempDir },
        ctx()
      )
    );

    expect(result.namespace).toBe('cloudflare');
    expect(result.namespaces).toEqual(['cloudflare', 'future.family']);
    expect(result.facts).toEqual({ workers: [{ name: 'edge' }] });
    expect(result.source.kind).toBe('topoGraph');
  });

  test('aliases cloudflare reads to the migrated deploy.cloudflare namespace', async () => {
    const facts = { bindings: [] };
    await writeArtifacts((graph) => ({
      ...graph,
      overlays: { 'deploy.cloudflare': facts },
    }));
    const context = ctx();
    const result = await expectOk(
      wayfindOverlayTrail.implementation(
        { namespace: 'cloudflare', rootDir: tempDir },
        context
      )
    );
    expect(result.namespace).toBe('deploy.cloudflare');
    expect(result.facts).toEqual(facts);
  });

  test('reads the app-authored surfaces overlay through the generic overlay read', async () => {
    await writeArtifacts();

    const result = await expectOk(
      wayfindOverlayTrail.implementation(
        { namespace: 'surfaces', rootDir: tempDir },
        ctx()
      )
    );

    expect(result.namespace).toBe('surfaces');
    expect(result.facts).toEqual({
      cli: { 'u.create': 'user.create' },
      mcp: { users: ['user.*'] },
    });
  });

  test('lists available namespaces when the requested overlay is missing', async () => {
    await writeArtifacts((topoGraph) => ({
      ...topoGraph,
      overlays: {
        cloudflare: { workers: [] },
        'future.family': { facts: true },
      },
    }));

    const result = await wayfindOverlayTrail.implementation(
      { namespace: 'missing', rootDir: tempDir },
      ctx()
    );

    expect(result.isErr()).toBe(true);
    expect(result.isErr() ? result.error.name : '').toBe('NotFoundError');
    const message = result.isErr() ? result.error.message : '';
    expect(message).toContain('No lock overlay named "missing"');
    expect(message).toContain('cloudflare');
    expect(message).toContain('future.family');
    expect(message).toContain('trails compile');
    expect(message).not.toMatch(/hand|edit the lock/i);
  });

  test('reports no overlays when the graph carries none', async () => {
    // The shared fixture embeds the app-authored `surfaces` overlay, so
    // rewrite the artifacts without any overlays for this scenario.
    await writeArtifacts(({ overlays: _overlays, ...rest }) => rest);

    const result = await wayfindOverlayTrail.implementation(
      { namespace: 'cloudflare', rootDir: tempDir },
      ctx()
    );

    expect(result.isErr()).toBe(true);
    expect(result.isErr() ? result.error.name : '').toBe('NotFoundError');
    expect(result.isErr() ? result.error.message : '').toContain(
      'Available overlays: none'
    );
  });

  test('summarizes saved graph shape and provenance', async () => {
    const overview = await expectOk(
      wayfindOverviewTrail.implementation({ rootDir: tempDir }, ctx())
    );

    expect(overview.drift).toEqual({
      artifacts: ['topoStore'],
      status: 'absent',
    });
    expect(overview.source.kind).toBe('topoGraph');
    expect(overview.generatedAt).toBe('2026-06-04T00:00:00.000Z');
    expect(overview.counts).toMatchObject({
      examples: 3,
      resources: 1,
      signals: 1,
      trailheads: 1,
      trails: 4,
      versions: 2,
    });
    // Entry files open surfaces, and the graph cannot see them. An app with a
    // CLI and HTTP entry but no trailheads would be counted as having none.
    expect(overview.counts).not.toHaveProperty('surfaces');
  });

  test('returns schema drift errors instead of missing-artifact errors', async () => {
    const topoGraph = {
      activationGraph: {
        edgeCount: 0,
        edges: [],
        sourceCount: 0,
        sourceKeys: [],
        trailIds: [],
      },
      activationSources: {},
      entries: [],
      generatedAt: '2026-06-04T00:00:00.000Z',
      topoGraphSchemaVersion: -1,
    };
    await Bun.write(
      join(tempDir, 'trails.lock'),
      `${JSON.stringify({
        scope: { app: 'demo' },
        summary: { entities: 0, resources: 0, signals: 0, trails: 0 },
        topoGraph,
        topoGraphHash: '0'.repeat(64),
        version: 5,
      })}\n`
    );

    const result = await wayfindOverviewTrail.implementation(
      { rootDir: tempDir },
      ctx()
    );

    expect(result.isErr()).toBe(true);
    expect(result.isErr() ? result.error.name : '').toBe('ValidationError');
    expect(result.isErr() ? result.error.context : {}).toMatchObject({
      artifact: 'topoGraph',
      artifactStatus: 'schema-version-drift',
    });
  });

  test('says how to recover a lock with Git conflict markers', async () => {
    await Bun.write(
      join(tempDir, 'trails.lock'),
      '<<<<<<< ours\n{"a":1}\n=======\n{"b":1}\n>>>>>>> theirs\n'
    );

    const result = await wayfindOverviewTrail.implementation(
      { rootDir: tempDir },
      ctx()
    );

    const error = result.isErr() ? result.error : undefined;
    expect(error?.name).toBe('ValidationError');
    expect(error?.message).toContain('Git conflict markers in trails.lock');
    expect(error?.message).toContain('If this is a copy');
    expect(error?.message).toContain('`trails resolve`');
  });

  test('names an artifact path that cannot be read', async () => {
    const invalidDir = join(tempDir, 'not-a-directory');
    await Bun.write(invalidDir, 'plain file');

    const result = await wayfindOverviewTrail.implementation(
      { dir: invalidDir },
      ctx()
    );

    expect(result.isErr()).toBe(true);
    expect(result.isErr() ? result.error.name : '').toBe('ValidationError');
    expect(result.isErr() ? result.error.context : {}).toMatchObject({
      artifact: 'topoGraph',
      path: join(invalidDir, 'trails.lock'),
    });
  });

  test('keeps explicit artifact directories isolated from mutable state', async () => {
    const artifactRoot = join(tempDir, 'artifact-root');
    const cwdRoot = join(tempDir, 'cwd-root');
    await mkdir(artifactRoot, { recursive: true });
    await mkdir(cwdRoot, { recursive: true });
    seedTopoStoreAt(
      artifactRoot,
      await writeLegacyPlainArtifactsAt(artifactRoot)
    );

    const overview = await expectOk(
      wayfindOverviewTrail.implementation(
        { dir: artifactsDirFor(artifactRoot) },
        createTrailContext({ cwd: cwdRoot, workspaceRoot: cwdRoot })
      )
    );

    expect(overview.drift).toEqual({
      artifacts: ['topoStore'],
      status: 'absent',
    });

    const overviewWithStateStore = await expectOk(
      wayfindOverviewTrail.implementation(
        {
          dir: artifactsDirFor(artifactRoot),
          trailsDbPath: deriveTrailsDbPath({ rootDir: artifactRoot }),
        },
        createTrailContext({ cwd: cwdRoot, workspaceRoot: cwdRoot })
      )
    );

    expect(overviewWithStateStore.drift).toEqual({ status: 'aligned' });
  });

  test('finds entities with typed filters', async () => {
    const search = await expectOk(
      wayfindSearchTrail.implementation(
        {
          filters: { kind: 'trail', surface: 'mcp' },
          limit: 100,
          rootDir: tempDir,
        },
        ctx()
      )
    );

    expect(search.matches.map((match) => match.id)).toEqual([
      'user.create',
      'user.show',
    ]);
  });

  test('resolves filtered populations through the navigation planner', async () => {
    const topoGraph = await writeArtifacts();

    const matches = resolveWayfinderPopulation(topoGraph, {
      filters: { surface: 'mcp' },
      kind: 'trail',
      limit: 100,
    });

    expect(matches.map((match) => match.id)).toEqual([
      'user.create',
      'user.show',
    ]);
  });

  test('finds current and historical versions with typed filters', async () => {
    const search = await expectOk(
      wayfindSearchTrail.implementation(
        {
          filters: { kind: 'version' },
          limit: 100,
          rootDir: tempDir,
        },
        ctx()
      )
    );

    expect(search.matches.map((match) => match.id)).toEqual([
      'invite.create@1',
      'invite.create@2',
    ]);
  });

  test('lists trail and surface summaries', async () => {
    const trails = await expectOk(
      wayfindTrailsTrail.implementation(
        { filters: { usesResource: 'db.main' }, limit: 100, rootDir: tempDir },
        ctx()
      )
    );
    const surfaces = await expectOk(
      wayfindSurfacesTrail.implementation(
        { filters: {}, limit: 100, rootDir: tempDir },
        ctx()
      )
    );

    expect(trails.trails.map((entry) => entry.id)).toEqual([
      'user.create',
      'user.show',
    ]);
    expect(trails.trails[0]?.cli).toMatchObject({
      path: ['user', 'create'],
      routes: [
        {
          kind: 'canonical',
          path: ['user', 'create'],
          source: 'derived',
          target: 'user.create',
        },
        {
          kind: 'alias',
          path: ['user', 'add'],
          source: 'trail',
          target: 'user.create',
        },
        {
          kind: 'alias',
          path: ['u', 'create'],
          source: 'surface',
          target: 'user.create',
        },
      ],
    });
    expect(surfaces.surfaces).toEqual([
      {
        id: 'cli',
        scopesSupported: [],
        trailheads: [],
        trails: ['user.create'],
      },
      {
        id: 'mcp',
        scopesSupported: [],
        trailheads: ['users'],
        trails: ['user.create', 'user.show'],
      },
    ]);
  });

  test('lists version and example records without executing trails', async () => {
    const versions = await expectOk(
      wayfindVersionsTrail.implementation(
        { filters: {}, limit: 100, rootDir: tempDir },
        ctx()
      )
    );
    const examples = await expectOk(
      wayfindExamplesTrail.implementation(
        { filters: {}, limit: 100, rootDir: tempDir },
        ctx()
      )
    );

    expect(versions.versions.map((version) => version.id)).toEqual([
      'invite.create@1',
      'invite.create@2',
    ]);
    expect(examples.examples.map((example) => example.targetId)).toEqual([
      'invite.create',
      'invite.create@1',
      'user.show',
    ]);
  });

  test('lists trail error facts without claiming exhaustive emitted errors', async () => {
    await writeArtifacts((topoGraph) => ({
      ...topoGraph,
      entries: topoGraph.entries.map((entry) =>
        entry.id === 'user.show'
          ? {
              ...entry,
              detours: [{ maxAttempts: 1, on: ConflictError.name }],
              examples: [
                ...(entry.examples ?? []),
                {
                  error: 'NotFoundError',
                  input: { id: 'missing' },
                  kind: 'error' as const,
                  name: 'Missing user',
                  provenance: { source: 'trail.examples' as const },
                },
              ],
            }
          : entry
      ),
    }));

    const errors = await expectOk(
      wayfindErrorsTrail.implementation(
        {
          filters: { id: 'user.show', kind: 'trail' },
          limit: 100,
          rootDir: tempDir,
        },
        ctx()
      )
    );

    expect(errors.errors).toHaveLength(1);
    expect(errors.errors[0]).toMatchObject({
      completeness: {
        emitted: {
          reason: 'no-exhaustive-emitted-error-contract',
          status: 'unknown',
        },
      },
      trailId: 'user.show',
    });
    expect(errors.errors[0]?.facts.map((fact) => fact.kind)).toEqual([
      'documented',
      'handled',
    ]);
    expect(errors.errors[0]?.facts.map((fact) => fact.taxonomy.name)).toEqual([
      'NotFoundError',
      'ConflictError',
    ]);
  });

  test('sorts version records by numeric version', async () => {
    await writeArtifacts((topoGraph) => ({
      ...topoGraph,
      entries: topoGraph.entries.map((entry) =>
        entry.id === 'invite.create'
          ? {
              ...entry,
              versions: {
                ...entry.versions,
                10: {
                  exampleCount: 0,
                  input: entry.input,
                  kind: 'revision',
                  marker: entry.marker,
                  output: entry.output,
                  status: { state: 'deprecated', successor: 2 },
                },
              },
            }
          : entry
      ),
    }));

    const versions = await expectOk(
      wayfindVersionsTrail.implementation(
        { filters: {}, limit: 100, rootDir: tempDir },
        ctx()
      )
    );

    expect(versions.versions.map((version) => version.id)).toEqual([
      'invite.create@1',
      'invite.create@2',
      'invite.create@10',
    ]);
  });

  test('filters examples through parent trails and exact versions', async () => {
    const byTrail = await expectOk(
      wayfindExamplesTrail.implementation(
        {
          filters: { id: 'invite.create', kind: 'trail' },
          limit: 100,
          rootDir: tempDir,
        },
        ctx()
      )
    );
    const byVersion = await expectOk(
      wayfindExamplesTrail.implementation(
        {
          filters: { id: 'invite.create@1', kind: 'version' },
          limit: 100,
          rootDir: tempDir,
        },
        ctx()
      )
    );
    const byCurrentVersion = await expectOk(
      wayfindExamplesTrail.implementation(
        {
          filters: { id: 'invite.create@2', kind: 'version' },
          limit: 100,
          rootDir: tempDir,
        },
        ctx()
      )
    );

    expect(byTrail.examples.map((example) => example.targetId)).toEqual([
      'invite.create',
      'invite.create@1',
    ]);
    expect(byVersion.examples.map((example) => example.targetId)).toEqual([
      'invite.create@1',
    ]);
    expect(
      byCurrentVersion.examples.map((example) => example.targetId)
    ).toEqual(['invite.create']);
  });

  test('does not widen examples through explicit non-trail kind filters', async () => {
    await writeArtifacts((topoGraph) => ({
      ...topoGraph,
      entries: topoGraph.entries.map((entry) =>
        entry.id === 'invite.create'
          ? { ...entry, resources: ['db.main'] }
          : entry
      ),
    }));

    const byResource = await expectOk(
      wayfindExamplesTrail.implementation(
        {
          filters: { kind: 'resource', usesResource: 'db.main' },
          limit: 100,
          rootDir: tempDir,
        },
        ctx()
      )
    );

    expect(byResource.examples).toEqual([]);
  });

  test('does not widen historical examples through exampleCoverage false', async () => {
    await writeArtifacts((topoGraph) => ({
      ...topoGraph,
      entries: topoGraph.entries.map((entry) =>
        entry.id === 'invite.create'
          ? {
              ...entry,
              exampleCount: 0,
              examples: [],
            }
          : entry
      ),
    }));

    const uncoveredTrail = await expectOk(
      wayfindExamplesTrail.implementation(
        {
          filters: {
            exampleCoverage: false,
            id: 'invite.create',
            kind: 'trail',
          },
          limit: 100,
          rootDir: tempDir,
        },
        ctx()
      )
    );

    expect(uncoveredTrail.examples).toEqual([]);
  });

  test('preserves trail ids containing @ when widening historical examples', async () => {
    await writeArtifacts((topoGraph) => ({
      ...topoGraph,
      entries: topoGraph.entries.map((entry) =>
        entry.id === 'invite.create'
          ? { ...entry, id: 'version.runtime.literal@alpha' }
          : entry
      ),
    }));

    const byTrail = await expectOk(
      wayfindExamplesTrail.implementation(
        {
          filters: { id: 'version.runtime.literal@alpha', kind: 'trail' },
          limit: 100,
          rootDir: tempDir,
        },
        ctx()
      )
    );

    expect(byTrail.examples.map((example) => example.targetId)).toEqual([
      'version.runtime.literal@alpha',
      'version.runtime.literal@alpha@1',
    ]);
  });

  test('does not widen current examples through non-version id collisions', async () => {
    await writeArtifacts((topoGraph) => ({
      ...topoGraph,
      entries: topoGraph.entries.map((entry) =>
        entry.id === 'db.main' ? { ...entry, id: 'invite.create@2' } : entry
      ),
    }));

    const byResource = await expectOk(
      wayfindExamplesTrail.implementation(
        {
          filters: { id: 'invite.create@2', kind: 'resource' },
          limit: 100,
          rootDir: tempDir,
        },
        ctx()
      )
    );

    expect(byResource.examples).toEqual([]);
  });

  test('describes entities and returns explicit not found results', async () => {
    const described = await expectOk(
      wayfindDescribeTrail.implementation(
        { id: 'users', kind: 'trailhead', rootDir: tempDir },
        ctx()
      )
    );
    const missing = await wayfindDescribeTrail.implementation(
      { id: 'missing.trail', kind: 'trail', rootDir: tempDir },
      ctx()
    );

    expect(described.entity).toMatchObject({
      id: 'users',
      kind: 'trailhead',
      memberIds: ['user.create', 'user.show'],
    });
    expect(missing.isErr()).toBe(true);
    expect(missing.isErr() ? missing.error.name : '').toBe('NotFoundError');
  });

  test('describes non-entry entities by id when the kind is omitted', async () => {
    const trailhead = await expectOk(
      wayfindDescribeTrail.implementation(
        { id: 'users', rootDir: tempDir },
        ctx()
      )
    );
    const surface = await expectOk(
      wayfindDescribeTrail.implementation(
        { id: 'cli', rootDir: tempDir },
        ctx()
      )
    );
    const version = await expectOk(
      wayfindDescribeTrail.implementation(
        { id: 'invite.create@1', rootDir: tempDir },
        ctx()
      )
    );

    expect(trailhead.entity).toMatchObject({ id: 'users', kind: 'trailhead' });
    expect(surface.entity).toMatchObject({ id: 'cli', kind: 'surface' });
    expect(version.entity).toMatchObject({
      id: 'invite.create@1',
      kind: 'version',
    });
  });

  test('returns ambiguous errors when id-only lookup matches multiple kinds', async () => {
    await writeArtifacts((topoGraph) => ({
      ...topoGraph,
      entries: topoGraph.entries.map((entry) =>
        entry.id === 'user.show'
          ? { ...entry, surfaces: [...entry.surfaces, 'user.show'] }
          : entry
      ),
    }));

    const described = await wayfindDescribeTrail.implementation(
      { id: 'user.show', rootDir: tempDir },
      ctx()
    );
    const contract = await wayfindContractTrail.implementation(
      { id: 'user.show', rootDir: tempDir },
      ctx()
    );

    expect(described.isErr()).toBe(true);
    expect(described.isErr() ? described.error.name : '').toBe(
      'AmbiguousError'
    );
    expect(contract.isErr()).toBe(true);
    expect(contract.isErr() ? contract.error.name : '').toBe('AmbiguousError');
  });

  test('returns contract details for current and historical trail versions', async () => {
    const current = await expectOk(
      wayfindContractTrail.implementation(
        { id: 'user.create', rootDir: tempDir },
        ctx()
      )
    );
    const historical = await expectOk(
      wayfindContractTrail.implementation(
        { id: 'invite.create', kind: 'version', rootDir: tempDir, version: 1 },
        ctx()
      )
    );

    expect(current.contract).toMatchObject({
      cli: {
        path: ['user', 'create'],
        routes: [
          {
            kind: 'canonical',
            path: ['user', 'create'],
            source: 'derived',
            target: 'user.create',
          },
          {
            kind: 'alias',
            path: ['user', 'add'],
            source: 'trail',
            target: 'user.create',
          },
          {
            kind: 'alias',
            path: ['u', 'create'],
            source: 'surface',
            target: 'user.create',
          },
        ],
      },
      id: 'user.create',
      kind: 'trail',
      resources: ['db.main'],
    });
    expect(historical.contract).toMatchObject({
      id: 'invite.create',
      kind: 'version',
      resources: ['db.main'],
      version: 1,
    });
  });

  test('returns contract details for non-entry entities by id when the kind is omitted', async () => {
    const surface = await expectOk(
      wayfindContractTrail.implementation(
        { id: 'cli', rootDir: tempDir },
        ctx()
      )
    );
    const version = await expectOk(
      wayfindContractTrail.implementation(
        { id: 'invite.create@1', rootDir: tempDir },
        ctx()
      )
    );

    expect(surface.contract).toMatchObject({ id: 'cli', kind: 'surface' });
    expect(version.contract).toMatchObject({
      id: 'invite.create',
      kind: 'version',
      version: 1,
    });
  });

  test('contract lookup honors explicit surface kind when IDs collide', async () => {
    await writeArtifacts((topoGraph) => ({
      ...topoGraph,
      entries: topoGraph.entries.map((entry) =>
        entry.id === 'user.show'
          ? { ...entry, surfaces: [...entry.surfaces, 'user.show'] }
          : entry
      ),
    }));

    const surface = await expectOk(
      wayfindContractTrail.implementation(
        { id: 'user.show', kind: 'surface', rootDir: tempDir },
        ctx()
      )
    );

    expect(surface.contract).toMatchObject({
      id: 'user.show',
      kind: 'surface',
      trails: ['user.show'],
    });
  });

  test('returns direct nearby graph relationships around an entity', async () => {
    const nearby = await expectOk(
      wayfindNearbyTrail.implementation(
        { id: 'user.create', kind: 'trail', rootDir: tempDir },
        ctx()
      )
    );

    expect(nearby.target).toEqual({ id: 'user.create', kind: 'trail' });
    expect(
      nearby.relations.map((relation) => ({
        direction: relation.direction,
        ids: relation.refs.map((ref) => ref.id),
        relation: relation.relation,
      }))
    ).toEqual([
      {
        direction: 'incoming',
        ids: ['user.created'],
        relation: 'fired-by',
      },
      {
        direction: 'incoming',
        ids: ['cli', 'mcp'],
        relation: 'surface-renders',
      },
      {
        direction: 'incoming',
        ids: ['users'],
        relation: 'trailhead-groups',
      },
      {
        direction: 'incoming',
        ids: ['db.main'],
        relation: 'used-by',
      },
    ]);
  });

  test('includes trailhead-rendered trails in surface graph relationships', async () => {
    const nearby = await expectOk(
      wayfindNearbyTrail.implementation(
        { id: 'mcp', kind: 'surface', rootDir: tempDir },
        ctx()
      )
    );

    expect(
      nearby.relations.map((relation) => ({
        direction: relation.direction,
        ids: relation.refs.map((ref) => ref.id),
        relation: relation.relation,
      }))
    ).toEqual([
      {
        direction: 'outgoing',
        ids: ['user.create', 'user.show'],
        relation: 'surface-renders',
      },
    ]);
  });

  test('traverses directional impact from a graph entity', async () => {
    const impact = await expectOk(
      wayfindImpactTrail.implementation(
        {
          id: 'db.main',
          kind: 'resource',
          limit: 100,
          maxDepth: 2,
          rootDir: tempDir,
        },
        ctx()
      )
    );

    expect(impact.direction).toBe('downstream');
    expect(impact.nodes.map((node) => [node.id, node.depth, node.via])).toEqual(
      [
        ['user.create', 1, 'used-by'],
        ['user.show', 1, 'used-by'],
      ]
    );
  });

  test('filters impact edges with the relation result set', async () => {
    const impact = await expectOk(
      wayfindImpactTrail.implementation(
        {
          direction: 'both',
          filters: { kind: 'resource' },
          id: 'user.create',
          kind: 'trail',
          limit: 100,
          maxDepth: 1,
          rootDir: tempDir,
        },
        ctx()
      )
    );

    expect(impact.nodes.map((node) => node.id)).toEqual(['db.main']);
    expect(
      impact.edges.map((edge) => [
        edge.from.kind,
        edge.from.id,
        edge.relation,
        edge.to.kind,
        edge.to.id,
      ])
    ).toEqual([['resource', 'db.main', 'used-by', 'trail', 'user.create']]);
  });

  test('resolves relation populations through deps and related planners', async () => {
    const topoGraph = await writeArtifacts();

    const inbound = resolveWayfinderRelations(topoGraph, {
      id: 'user.create',
      kind: 'trail',
      limit: 100,
      maxDepth: 1,
      mode: 'deps',
    });
    const vicinity = resolveWayfinderRelations(topoGraph, {
      id: 'user.create',
      kind: 'trail',
      limit: 100,
      maxDepth: 1,
      mode: 'related',
      view: 'groups',
    });
    const filtered = resolveWayfinderRelations(topoGraph, {
      filters: { kind: 'resource' },
      id: 'user.create',
      kind: 'trail',
      limit: 100,
      maxDepth: 1,
      mode: 'related',
      view: 'groups',
    });

    expect(inbound.isOk()).toBe(true);
    expect(
      inbound.isOk() ? inbound.value.nodes.map((node) => node.id) : []
    ).toEqual(['db.main', 'user.created', 'cli', 'mcp', 'users']);
    expect(vicinity.isOk()).toBe(true);
    expect(
      vicinity.isOk()
        ? vicinity.value.groups.map((group) => [
            group.direction,
            group.relation,
            group.refs.map((ref) => ref.id),
          ])
        : []
    ).toEqual([
      ['incoming', 'fired-by', ['user.created']],
      ['incoming', 'surface-renders', ['cli', 'mcp']],
      ['incoming', 'trailhead-groups', ['users']],
      ['incoming', 'used-by', ['db.main']],
    ]);
    expect(filtered.isOk()).toBe(true);
    expect(
      filtered.isOk()
        ? filtered.value.groups.map((group) => [
            group.relation,
            group.refs.map((ref) => ref.id),
          ])
        : []
    ).toEqual([['used-by', ['db.main']]]);
  });

  test('traverses upstream and both-direction impact', async () => {
    const upstream = await expectOk(
      wayfindImpactTrail.implementation(
        {
          direction: 'upstream',
          id: 'invite.create@1',
          kind: 'version',
          limit: 100,
          maxDepth: 2,
          rootDir: tempDir,
        },
        ctx()
      )
    );
    const both = await expectOk(
      wayfindImpactTrail.implementation(
        {
          direction: 'both',
          id: 'user.create',
          kind: 'trail',
          limit: 100,
          maxDepth: 1,
          rootDir: tempDir,
        },
        ctx()
      )
    );

    expect(
      upstream.nodes.map((node) => [node.id, node.depth, node.via])
    ).toEqual([['invite.create', 1, 'has-version']]);
    expect(both.nodes.map((node) => [node.id, node.depth, node.via])).toEqual([
      ['db.main', 1, 'used-by'],
      ['user.created', 1, 'fired-by'],
      ['cli', 1, 'surface-renders'],
      ['mcp', 1, 'surface-renders'],
      ['users', 1, 'trailhead-groups'],
    ]);
  });

  test('applies impact depth and limit boundaries', async () => {
    const limited = await expectOk(
      wayfindImpactTrail.implementation(
        {
          id: 'invite.create',
          kind: 'trail',
          limit: 1,
          maxDepth: 2,
          rootDir: tempDir,
        },
        ctx()
      )
    );
    const depthOne = await expectOk(
      wayfindImpactTrail.implementation(
        {
          id: 'invite.create',
          kind: 'trail',
          limit: 100,
          maxDepth: 1,
          rootDir: tempDir,
        },
        ctx()
      )
    );

    expect(limited.nodes.map((node) => node.id)).toEqual(['invite.create@1']);
    expect(depthOne.nodes.map((node) => node.id)).toEqual([
      'invite.create@1',
      'invite.create@2',
    ]);
    expect(depthOne.nodes.every((node) => node.depth === 1)).toBe(true);
  });

  test('nearby and impact return explicit ambiguity and not-found errors', async () => {
    await writeArtifacts((topoGraph) => ({
      ...topoGraph,
      entries: topoGraph.entries.map((entry) =>
        entry.id === 'user.show'
          ? { ...entry, surfaces: [...entry.surfaces, 'user.show'] }
          : entry
      ),
    }));

    const ambiguousNearby = await wayfindNearbyTrail.implementation(
      { id: 'user.show', rootDir: tempDir },
      ctx()
    );
    const missingNearby = await wayfindNearbyTrail.implementation(
      { id: 'missing.trail', kind: 'trail', rootDir: tempDir },
      ctx()
    );
    const ambiguousImpact = await wayfindImpactTrail.implementation(
      { id: 'user.show', rootDir: tempDir },
      ctx()
    );
    const missingImpact = await wayfindImpactTrail.implementation(
      { id: 'missing.trail', kind: 'trail', rootDir: tempDir },
      ctx()
    );

    expect(ambiguousNearby.isErr()).toBe(true);
    expect(ambiguousNearby.isErr() ? ambiguousNearby.error.name : '').toBe(
      'AmbiguousError'
    );
    expect(missingNearby.isErr()).toBe(true);
    expect(missingNearby.isErr() ? missingNearby.error.name : '').toBe(
      'NotFoundError'
    );
    expect(ambiguousImpact.isErr()).toBe(true);
    expect(ambiguousImpact.isErr() ? ambiguousImpact.error.name : '').toBe(
      'AmbiguousError'
    );
    expect(missingImpact.isErr()).toBe(true);
    expect(missingImpact.isErr() ? missingImpact.error.name : '').toBe(
      'NotFoundError'
    );
  });

  test('diffs the current graph against a baseline artifact snapshot', async () => {
    const baselineRoot = join(tempDir, 'baseline');
    await mkdir(baselineRoot, { recursive: true });
    await writeArtifactsAt(baselineRoot, (topoGraph) => ({
      ...topoGraph,
      entries: topoGraph.entries.filter((entry) => entry.id !== 'user.create'),
      trailheads: topoGraph.trailheads?.map((trailhead) =>
        trailhead.id === 'users'
          ? {
              ...trailhead,
              memberIds: trailhead.memberIds.filter(
                (id) => id !== 'user.create'
              ),
            }
          : trailhead
      ),
    }));

    const diff = await expectOk(
      wayfindDiffTrail.implementation(
        { againstRootDir: baselineRoot, rootDir: tempDir },
        ctx()
      )
    );

    expect(diff.against.source.path).toBe(join(baselineRoot, 'trails.lock'));
    expect(diff.diff.entries.some((entry) => entry.id === 'user.create')).toBe(
      true
    );
  });

  test('diff rejects missing and conflicting baselines through direct implementation calls', async () => {
    const missingBaseline = await wayfindDiffTrail.implementation(
      { rootDir: tempDir },
      ctx()
    );
    const conflictingBaseline = await wayfindDiffTrail.implementation(
      {
        againstDir: artifactsDir(),
        againstRootDir: tempDir,
        rootDir: tempDir,
      },
      ctx()
    );

    expect(missingBaseline.isErr()).toBe(true);
    expect(missingBaseline.isErr() ? missingBaseline.error.name : '').toBe(
      'ValidationError'
    );
    expect(conflictingBaseline.isErr()).toBe(true);
    expect(
      conflictingBaseline.isErr() ? conflictingBaseline.error.name : ''
    ).toBe('ValidationError');
  });

  test('enumerates matched kinds and disambiguates entity-vs-trailhead collisions via kind', async () => {
    const collidingTrail = trail('users.detail', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      intent: 'read',
      output: z.object({ ok: z.boolean() }),
    });
    const templateGraph = deriveTopoGraph(
      topo('collision', { collidingTrail })
    );
    const entityTemplate = templateGraph.entries.find(
      (entry) => entry.kind === 'trail'
    );
    await writeArtifacts((topoGraph) => ({
      ...topoGraph,
      entries: [
        ...topoGraph.entries,
        {
          exampleCount: 0,
          id: 'users',
          kind: 'entity',
          surfaces: [],
          ...(entityTemplate === undefined
            ? {}
            : { marker: entityTemplate.marker }),
        } as TopoGraphEntry,
      ],
    }));

    const ambiguousChecks = await Promise.all([
      wayfindDescribeTrail.implementation(
        { id: 'users', rootDir: tempDir },
        ctx()
      ),
      wayfindContractTrail.implementation(
        { id: 'users', rootDir: tempDir },
        ctx()
      ),
      wayfindNearbyTrail.implementation(
        { id: 'users', rootDir: tempDir },
        ctx()
      ),
      wayfindImpactTrail.implementation(
        { direction: 'downstream', id: 'users', rootDir: tempDir },
        ctx()
      ),
    ]);

    for (const check of ambiguousChecks) {
      expect(check.isErr()).toBe(true);
      if (check.isErr()) {
        expect(check.error.name).toBe('AmbiguousError');
        expect(check.error.message).toContain('entity, trailhead');
        expect(check.error.message).toContain('kind');
        expect(check.error.message).not.toContain('--kind');
        expect(check.error.context).toEqual({
          id: 'users',
          kinds: ['entity', 'trailhead'],
          selectorField: 'kind',
        });
      }
    }

    const describedEntity = await expectOk(
      wayfindDescribeTrail.implementation(
        { id: 'users', kind: 'entity', rootDir: tempDir },
        ctx()
      )
    );
    const describedTrailhead = await expectOk(
      wayfindDescribeTrail.implementation(
        { id: 'users', kind: 'trailhead', rootDir: tempDir },
        ctx()
      )
    );
    const contractTrailhead = await expectOk(
      wayfindContractTrail.implementation(
        { id: 'users', kind: 'trailhead', rootDir: tempDir },
        ctx()
      )
    );
    const impactTrailheadFiltered = await expectOk(
      wayfindImpactTrail.implementation(
        {
          direction: 'downstream',
          filters: { intent: 'read', kind: 'trail' },
          id: 'users',
          kind: 'trailhead',
          rootDir: tempDir,
        },
        ctx()
      )
    );

    expect(describedEntity.entity['kind']).toBe('entity');
    expect(describedTrailhead.entity['kind']).toBe('trailhead');
    expect(contractTrailhead.contract['kind']).toBe('trailhead');
    expect(impactTrailheadFiltered.target).toEqual({
      id: 'users',
      kind: 'trailhead',
    });
    expect(impactTrailheadFiltered.nodes.map((node) => node.id)).toEqual([
      'user.show',
    ]);
  });

  test('scopes wayfindVersionsTrail cleanly by trail kind and excludes non-trail kinds', async () => {
    await writeArtifacts((topoGraph) => ({
      ...topoGraph,
      entries: [
        ...topoGraph.entries,
        {
          exampleCount: 0,
          id: 'invite.create',
          kind: 'entity',
          surfaces: [],
        } as TopoGraphEntry,
      ],
    }));

    const trailVersions = await expectOk(
      wayfindVersionsTrail.implementation(
        {
          filters: { id: 'invite.create', kind: 'trail' },
          limit: 100,
          rootDir: tempDir,
        },
        ctx()
      )
    );
    const entityVersions = await expectOk(
      wayfindVersionsTrail.implementation(
        {
          filters: { id: 'invite.create', kind: 'entity' },
          limit: 100,
          rootDir: tempDir,
        },
        ctx()
      )
    );

    expect(trailVersions.versions.map((version) => version.id)).toEqual([
      'invite.create@1',
      'invite.create@2',
    ]);
    expect(entityVersions.versions).toEqual([]);
  });

  test('prevents cross-kind attachment leakage in errors, examples, surfaces, and versions when IDs collide', async () => {
    const collidingTrail = trail('invite.create', {
      implementation: (input) => Result.ok({ greeting: `Hi ${input.name}` }),
      input: z.object({ name: z.string() }),
      output: z.object({ greeting: z.string() }),
    });
    const templateEntry = deriveTopoGraph(
      topo('mcp-template', { collidingTrail })
    ).entries.find((entry) => entry.kind === 'trail');
    await writeArtifacts((topoGraph) => ({
      ...topoGraph,
      entries: [
        ...topoGraph.entries,
        {
          exampleCount: 0,
          id: 'invite.create',
          kind: 'entity',
          surfaces: [],
        } as TopoGraphEntry,
        {
          ...(templateEntry ?? {
            exampleCount: 0,
            id: 'mcp',
            kind: 'trail',
            surfaces: [],
          }),
          id: 'mcp',
        } as TopoGraphEntry,
      ],
    }));

    const [
      entityErrors,
      trailErrors,
      entityExamples,
      trailExamples,
      trailSurfaces,
      surfaceSurfaces,
    ] = await Promise.all([
      expectOk(
        wayfindErrorsTrail.implementation(
          {
            filters: { id: 'invite.create', kind: 'entity' },
            limit: 100,
            rootDir: tempDir,
          },
          ctx()
        )
      ),
      expectOk(
        wayfindErrorsTrail.implementation(
          {
            filters: { id: 'invite.create', kind: 'trail' },
            limit: 100,
            rootDir: tempDir,
          },
          ctx()
        )
      ),
      expectOk(
        wayfindExamplesTrail.implementation(
          {
            filters: { id: 'invite.create', kind: 'entity' },
            limit: 100,
            rootDir: tempDir,
          },
          ctx()
        )
      ),
      expectOk(
        wayfindExamplesTrail.implementation(
          {
            filters: { id: 'invite.create', kind: 'trail' },
            limit: 100,
            rootDir: tempDir,
          },
          ctx()
        )
      ),
      expectOk(
        wayfindSurfacesTrail.implementation(
          {
            filters: { id: 'mcp', kind: 'trail' },
            limit: 100,
            rootDir: tempDir,
          },
          ctx()
        )
      ),
      expectOk(
        wayfindSurfacesTrail.implementation(
          {
            filters: { id: 'mcp', kind: 'surface' },
            limit: 100,
            rootDir: tempDir,
          },
          ctx()
        )
      ),
    ]);

    expect(entityErrors.errors).toEqual([]);
    expect(trailErrors.errors.map((entry) => entry.trailId)).toEqual([
      'invite.create',
    ]);
    expect(entityExamples.examples).toEqual([]);
    expect(trailExamples.examples.map((entry) => entry.targetId)).toEqual([
      'invite.create',
      'invite.create@1',
    ]);
    expect(trailSurfaces.surfaces).toEqual([]);
    expect(surfaceSurfaces.surfaces.map((entry) => entry.id)).toEqual(['mcp']);
  });

  test('reads per-trail challenge scopes from trails.lock across contract, describe, trails, surfaces, and diff without storing scopes_supported', async () => {
    const authDir = await mkdtemp(join(tmpdir(), 'trails-wayfind-auth-'));
    const nextAuthDir = await mkdtemp(
      join(tmpdir(), 'trails-wayfind-auth-next-')
    );
    try {
      const listNotes = trail('notes.list', {
        description: 'List notes',
        implementation: () => Result.ok({ items: [] }),
        input: z.object({}),
        intent: 'read',
        output: z.object({ items: z.array(z.string()) }),
        permit: { scopes: ['notes:read', 'notes:read'] },
      });
      const createNote = trail('notes.create', {
        description: 'Create note',
        implementation: () => Result.ok({ id: '1' }),
        input: z.object({ title: z.string() }),
        intent: 'write',
        output: z.object({ id: z.string() }),
        permit: { scopes: ['notes:write', 'notes:read'] },
      });
      const healthCheck = trail('health.check', {
        description: 'Health check',
        implementation: () => Result.ok({ ok: true }),
        input: z.object({}),
        intent: 'read',
        output: z.object({ ok: z.boolean() }),
        permit: 'public',
      });
      const appV1 = topo('notes-app', { createNote, healthCheck, listNotes });
      const baseGraph = deriveTopoGraph(appV1);
      const graphV1 = {
        ...baseGraph,
        entries: baseGraph.entries.map((entry) => {
          if (entry.id === 'notes.list') {
            return { ...entry, surfaces: ['mcp', 'http'] };
          }
          if (entry.id === 'notes.create') {
            return { ...entry, surfaces: ['mcp'] };
          }
          return { ...entry, surfaces: ['http', 'cli'] };
        }),
      };
      const lockPath = await writeTrailsLock(
        {
          scope: { app: 'notes-app' },
          summary: { entities: 0, resources: 0, signals: 0, trails: 3 },
          topoGraph: graphV1,
          topoGraphHash: deriveTopoGraphHash(graphV1),
          version: 5,
        },
        { dir: authDir }
      );

      const rawLock = await readFile(lockPath, 'utf8');
      expect(rawLock).not.toContain('scopes_supported');
      expect(rawLock).not.toContain('scopesSupported');
      expect(rawLock).not.toContain('permits.challenges');

      const [
        contract,
        publicContract,
        described,
        trailsResult,
        surfacesResult,
      ] = await Promise.all([
        expectOk(
          wayfindContractTrail.implementation(
            { id: 'notes.create', rootDir: authDir },
            ctx()
          )
        ),
        expectOk(
          wayfindContractTrail.implementation(
            { id: 'health.check', rootDir: authDir },
            ctx()
          )
        ),
        expectOk(
          wayfindDescribeTrail.implementation(
            { id: 'notes.list', rootDir: authDir },
            ctx()
          )
        ),
        expectOk(
          wayfindTrailsTrail.implementation(
            { filters: { surface: 'mcp' }, limit: 100, rootDir: authDir },
            ctx()
          )
        ),
        expectOk(
          wayfindSurfacesTrail.implementation(
            { filters: {}, limit: 100, rootDir: authDir },
            ctx()
          )
        ),
      ]);

      expect(contract.contract).toMatchObject({
        challengeScopes: ['notes:read', 'notes:write'],
        id: 'notes.create',
        permit: { scopes: ['notes:read', 'notes:write'] },
      });
      expect(publicContract.contract).toMatchObject({
        challengeScopes: [],
        id: 'health.check',
        permit: 'public',
      });
      expect(described.entity).toMatchObject({
        challengeScopes: ['notes:read'],
        id: 'notes.list',
        permit: { scopes: ['notes:read'] },
      });
      expect(
        trailsResult.trails.map((entry) => ({
          challengeScopes: entry.challengeScopes,
          id: entry.id,
          permit: entry.permit,
        }))
      ).toEqual([
        {
          challengeScopes: ['notes:read', 'notes:write'],
          id: 'notes.create',
          permit: { scopes: ['notes:read', 'notes:write'] },
        },
        {
          challengeScopes: ['notes:read'],
          id: 'notes.list',
          permit: { scopes: ['notes:read'] },
        },
      ]);
      expect(surfacesResult.surfaces).toEqual([
        {
          id: 'cli',
          scopesSupported: [],
          trailheads: [],
          trails: ['health.check'],
        },
        {
          id: 'http',
          scopesSupported: ['notes:read'],
          trailheads: [],
          trails: ['health.check', 'notes.list'],
        },
        {
          id: 'mcp',
          scopesSupported: ['notes:read', 'notes:write'],
          trailheads: [],
          trails: ['notes.create', 'notes.list'],
        },
      ]);

      const graphV2 = {
        ...graphV1,
        entries: graphV1.entries.map((entry) =>
          entry.id === 'notes.list'
            ? { ...entry, permit: { scopes: ['notes:admin', 'notes:read'] } }
            : entry
        ),
      };
      await writeTrailsLock(
        {
          scope: { app: 'notes-app' },
          summary: { entities: 0, resources: 0, signals: 0, trails: 3 },
          topoGraph: graphV2,
          topoGraphHash: deriveTopoGraphHash(graphV2),
          version: 5,
        },
        { dir: nextAuthDir }
      );

      const diff = await expectOk(
        wayfindDiffTrail.implementation(
          { againstRootDir: authDir, rootDir: nextAuthDir },
          ctx()
        )
      );
      expect(diff.diff.hasBreaking).toBe(true);
      expect(diff.diff.breaking).toEqual([
        expect.objectContaining({
          id: 'notes.list',
          kind: 'trail',
          severity: 'breaking',
        }),
      ]);
      expect(diff.diff.breaking[0]?.details).toContain(
        'permit changed: {"scopes":["notes:read"]} -> {"scopes":["notes:admin","notes:read"]}'
      );
    } finally {
      await rm(authDir, { force: true, recursive: true });
      await rm(nextAuthDir, { force: true, recursive: true });
    }
  });
});
