import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import {
  ConflictError,
  DETOUR_MAX_ATTEMPTS_CAP,
  NotFoundError,
  Result,
  SURFACE_LAYER_NAMES_KEY,
  ValidationError,
  entity,
  deriveTrailsDbPath,
  openReadTrailsDb,
  resource,
  schedule,
  signal,
  surfaceOverlay,
  topo,
  trail,
  webhook,
} from '@ontrails/core';
import type { TrailSpec } from '@ontrails/core';
import { deriveCliCommands } from '@ontrails/cli';
import {
  deriveTopoGraph,
  deriveTopoGraphHash,
  deriveTopoGraphDiff,
  stripTopoGraphForces,
  TRAILS_LOCK_SCHEMA_VERSION,
  TOPO_GRAPH_SCHEMA_VERSION,
  writeTopoGraph,
  writeTrailsLock,
  loadWayfinderArtifacts,
} from '@ontrails/topography';
import type { TopoGraph, TrailsLock } from '@ontrails/topography';
import { z } from 'zod';
import { expectErr, expectOk } from '@ontrails/testing';

import {
  deriveBriefReport,
  deriveShippedSurfaceInventory,
  deriveSignalDetail,
  deriveSurveyList,
  deriveTrailDetail,
  surveyBriefTrail,
  surveyDiffTrail,
  surveyResourceTrail,
  surveySignalTrail,
  surveySurfacesTrail,
  surveyTrail,
  surveyTrailDetailTrail,
} from '../trails/survey.js';
import { loadApp } from '../trails/load-app.js';
import {
  deriveCurrentTopoMatches,
  deriveCurrentTrailDetail,
  readSurfaceLayerNamesFromContext,
} from '../trails/topo-read-support.js';
import {
  shippedSurfaceInventoryOutput,
  surfaceDerivedOutput,
  trailDetailOutput,
} from '../trails/topo-output-schemas.js';
import { compileTrail } from '../trails/compile.js';
import { validateTrail } from '../trails/validate.js';
import type {
  BriefReport,
  ShippedSurfaceInventoryReport,
  SignalDetailReport,
  SurveyListReport,
  TrailDetailReport,
} from '../trails/survey.js';
import { runTrail } from './run-trail.fixture.js';
import { workspaceFixtureRoot } from './workspace-fixture-root.fixture.js';

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const helloTrail = trail('hello', {
  description: 'Say hello',
  detours: [
    {
      on: ConflictError,
      /* oxlint-disable-next-line require-await -- test stub */
      recover: async () => Result.ok({ message: 'recovered' }),
    },
  ],
  examples: [
    {
      expected: { message: 'Hello, world!' },
      input: {},
      name: 'Default greeting',
    },
  ],
  implementation: (input) => {
    const name = input.name ?? 'world';
    return Result.ok({ message: `Hello, ${name}!` });
  },
  input: z.object({ name: z.string().optional() }),
  intent: 'read',
  output: z.object({ message: z.string() }),
  resources: [
    resource('db.main', {
      create: () => Result.ok({ source: 'factory' }),
    }),
  ],
});

const byeTrail = trail('bye', {
  description: 'Say goodbye',
  implementation: (input) => Result.ok({ message: `Goodbye, ${input.name}!` }),
  input: z.object({ name: z.string() }),
  output: z.object({ message: z.string() }),
});

const [dbResource] = helloTrail.resources;
if (!dbResource) {
  throw new Error('Expected helloTrail to declare db.main');
}

const app = topo('test-app', {
  bye: byeTrail,
  dbResource,
  hello: helloTrail,
});

const helloGreeted = signal('hello.greeted', {
  description: 'A greeting was produced',
  examples: [{ name: 'Ada' }],
  from: ['signal.producer'],
  payload: z.object({ name: z.string() }),
});

const signalProducer = trail('signal.producer', {
  fires: [helloGreeted],
  implementation: (input) => Result.ok({ name: input.name }),
  input: z.object({ name: z.string() }),
  output: z.object({ name: z.string() }),
});

const signalConsumer = trail('signal.consumer', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
  on: [helloGreeted],
  output: z.object({ ok: z.boolean() }),
});

const signalApp = topo('signal-app', {
  helloGreeted,
  signalConsumer,
  signalProducer,
});

const countTopoSnapshots = (rootDir: string): number => {
  const db = openReadTrailsDb({ rootDir });
  try {
    return (
      db
        .query<{ count: number }, []>(
          'SELECT COUNT(*) as count FROM topo_snapshots'
        )
        .get()?.count ?? 0
    );
  } finally {
    db.close();
  }
};

const writeSurveyAppFixture = (
  dir: string,
  options?: {
    readonly helloNameDescription?: string;
    readonly helloNameRequired?: boolean;
    readonly withBye?: boolean;
  }
) => {
  mkdirSync(join(dir, 'src'), { recursive: true });
  const byeSource = options?.withBye
    ? `
const bye = trail('bye', {
  implementation: async (input) => Result.ok({ message: \`Bye, \${input.name ?? 'world'}!\` }),
  input: z.object({ name: z.string().optional() }),
  intent: 'read',
  output: z.object({ message: z.string() }),
});
`
    : '';
  const topoMembers = options?.withBye
    ? '{ bye, dbMain, hello }'
    : '{ dbMain, hello }';
  writeFileSync(
    join(dir, 'src', 'app.ts'),
    `import { Result, resource, topo, trail } from '@ontrails/core';
import { z } from 'zod';

const hello = trail('hello', {
  implementation: async (input) => Result.ok({ message: \`Hello, \${input.name ?? 'world'}!\` }),
  input: z.object({ name: z.string()${options?.helloNameRequired ? '' : '.optional()'}${options?.helloNameDescription === undefined ? '' : `.describe('${options.helloNameDescription}')`} }),
  intent: 'read',
  output: z.object({ message: z.string() }),
  resources: [
    resource('db.main', {
      create: () => Result.ok({ source: 'factory' }),
    }),
  ],
});

const [dbMain] = hello.resources;
if (!dbMain) {
  throw new Error('expected hello to declare db.main');
}

${byeSource}

export const app = topo('survey-fixture', ${topoMembers});
`
  );
};

const writeVersionedDiffAppFixture = (
  dir: string,
  options?: {
    readonly archiveV1?: boolean;
    readonly deprecateV1?: boolean;
    readonly deprecateV2?: boolean;
    readonly omitV1?: boolean;
  }
) => {
  const versionOneSource = options?.omitV1
    ? ''
    : `    1: {
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
      ${options?.archiveV1 ? "status: { reason: 'No callers remain.', state: 'archived' }," : ''}
      ${options?.deprecateV1 ? "status: { migration: ['Use v3.'], state: 'deprecated' }," : ''}
    },
`;
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(
    join(dir, 'src', 'app.ts'),
    `import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

const versioned = trail('versioned', {
  implementation: async () => Result.ok({ ok: true }),
  input: z.object({}),
  output: z.object({ ok: z.boolean() }),
  version: 3,
  versions: {
${versionOneSource}\
    2: {
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
      ${options?.deprecateV2 ? "status: { migration: ['Use v3.'], state: 'deprecated' }," : ''}
      transpose: {
        input: ({ input }) => input,
        output: ({ output }) => output,
      },
    },
  },
});

export const app = topo('versioned-diff-fixture', { versioned });
`
  );
};

const writeMultiMatchAppFixture = (dir: string) => {
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(
    join(dir, 'src', 'app.ts'),
    `import { Result, resource, signal, topo, trail } from '@ontrails/core';
import { z } from 'zod';

const sharedResource = resource('shared', {
  create: () => Result.ok({ source: 'factory' }),
});

const sharedSignal = signal('shared', {
  payload: z.object({ ok: z.boolean() }),
});

const sharedTrail = trail('shared', {
  implementation: async () => Result.ok({ ok: true }),
  fires: [sharedSignal],
  input: z.object({}),
  intent: 'read',
  output: z.object({ ok: z.boolean() }),
  resources: [sharedResource],
});

export const app = topo('multi-match-fixture', {
  sharedResource,
  sharedSignal,
  sharedTrail,
});
`
  );
};

const repoTempDir = (): string =>
  join(
    workspaceFixtureRoot,
    `trails-survey-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );

const standaloneModuleInput = (rootDir: string) => ({
  module: './src/app.ts' as const,
  rootDir,
});

let testStateHome: string | undefined;
let originalTrailsStateHome: string | undefined;

beforeEach(() => {
  originalTrailsStateHome = process.env['TRAILS_STATE_HOME'];
  testStateHome = repoTempDir();
  process.env['TRAILS_STATE_HOME'] = testStateHome;
});

afterEach(() => {
  if (originalTrailsStateHome === undefined) {
    delete process.env['TRAILS_STATE_HOME'];
  } else {
    process.env['TRAILS_STATE_HOME'] = originalTrailsStateHome;
  }
  if (testStateHome !== undefined) {
    rmSync(testStateHome, { force: true, recursive: true });
    testStateHome = undefined;
  }
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('trails survey', () => {
  test('deriveTopoGraph includes all trails', () => {
    const surfaceMap = deriveTopoGraph(app);
    expect(surfaceMap.entries.length).toBe(3);
    const ids = surfaceMap.entries.map((e) => e.id);
    expect(ids).toContain('hello');
    expect(ids).toContain('bye');
    expect(ids).toContain('db.main');
  });

  test('TopoGraph entries have expected fields', () => {
    const surfaceMap = deriveTopoGraph(app);
    const hello = surfaceMap.entries.find((e) => e.id === 'hello');
    expect(hello).toBeDefined();
    expect(hello?.cli?.path).toEqual(['hello']);
    expect(hello?.kind).toBe('trail');
    expect(hello?.intent).toBe('read');
    expect(hello?.exampleCount).toBe(1);
    expect(hello?.resources).toEqual(['db.main']);
  });

  test('JSON output is valid JSON', () => {
    const surfaceMap = deriveTopoGraph(app);
    const json = JSON.stringify(surfaceMap, null, 2);
    const parsed = JSON.parse(json) as TopoGraph;
    expect(parsed.topoGraphSchemaVersion).toBe(TOPO_GRAPH_SCHEMA_VERSION);
    expect(parsed.entries.length).toBe(3);
  });

  test('deriveTopoGraphHash produces stable hash', () => {
    const surfaceMap = deriveTopoGraph(app);
    const hash1 = deriveTopoGraphHash(surfaceMap);
    const hash2 = deriveTopoGraphHash(surfaceMap);
    expect(hash1).toBe(hash2);
    // SHA-256 hex
    expect(hash1.length).toBe(64);
  });

  test('deriveTopoGraphDiff detects added trails', () => {
    const prev = deriveTopoGraph(
      topo('test', { dbResource, hello: helloTrail })
    );
    const curr = deriveTopoGraph(app);
    const diff = deriveTopoGraphDiff(prev, curr);

    expect(diff.info.length).toBeGreaterThan(0);
    const addedBye = diff.info.find((e) => e.id === 'bye');
    expect(addedBye).toBeDefined();
    expect(addedBye?.change).toBe('added');
  });

  test('deriveTopoGraphDiff detects removed trails', () => {
    const prev = deriveTopoGraph(app);
    const curr = deriveTopoGraph(
      topo('test', { dbResource, hello: helloTrail })
    );
    const diff = deriveTopoGraphDiff(prev, curr);

    expect(diff.hasBreaking).toBe(true);
    const removedBye = diff.breaking.find((e) => e.id === 'bye');
    expect(removedBye).toBeDefined();
    expect(removedBye?.change).toBe('removed');
  });

  test('deriveTopoGraphDiff returns empty for identical maps', () => {
    const surfaceMap = deriveTopoGraph(app);
    const diff = deriveTopoGraphDiff(surfaceMap, surfaceMap);
    expect(diff.entries.length).toBe(0);
    expect(diff.hasBreaking).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Brief mode (formerly scout)
// ---------------------------------------------------------------------------

describe('trails survey brief', () => {
  test('produces a valid capability report', () => {
    const report = deriveBriefReport(app);
    expect(report.name).toBe('test-app');
    expect(report.contractVersion).toBe('2026-03');
  });

  test('report includes correct trail count', () => {
    const report = deriveBriefReport(app);
    expect(report.trails).toBe(2);
    expect(report.signals).toBe(0);
    expect(report.resources).toBe(1);
  });

  test('detects features in use', () => {
    const report = deriveBriefReport(app);
    expect(report.features.outputSchemas).toBe(true);
    expect(report.features.examples).toBe(true);
    expect(report.features.detours).toBe(true);
    expect(report.features.signals).toBe(false);
    expect(report.features.resources).toBe(true);
  });

  test('detects and counts live version-entry examples', () => {
    const versioned = trail('brief.versioned', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({ name: z.string() }),
      output: z.object({ ok: z.boolean() }),
      version: 3,
      versions: {
        1: {
          examples: [
            {
              expected: { ok: true },
              input: { name: 'legacy' },
              name: 'Legacy brief example',
            },
          ],
          input: z.object({ name: z.string() }),
          output: z.object({ ok: z.boolean() }),
          status: { note: 'Use the current version.', state: 'deprecated' },
        },
        2: {
          examples: [
            {
              expected: { ok: true },
              input: { name: 'archived' },
              name: 'Archived brief example',
            },
          ],
          input: z.object({ name: z.string() }),
          output: z.object({ ok: z.boolean() }),
          status: { state: 'archived' },
        },
      },
    });
    const versionedApp = topo('brief-versioned-app', { versioned });

    expect(deriveBriefReport(versionedApp).features.examples).toBe(true);
    expect(deriveSurveyList(versionedApp).entries).toEqual([
      expect.objectContaining({ examples: 1, id: 'brief.versioned' }),
    ]);
  });

  test('JSON output is valid', () => {
    const report = deriveBriefReport(app);
    const json = JSON.stringify(report, null, 2);
    const parsed = JSON.parse(json) as BriefReport;
    expect(parsed.name).toBe('test-app');
    expect(parsed.trails).toBe(2);
    expect(parsed.resources).toBe(1);
  });

  test('empty app reports zero features', () => {
    const emptyApp = topo('empty', {});
    const report = deriveBriefReport(emptyApp);
    expect(report.trails).toBe(0);
    expect(report.features.outputSchemas).toBe(false);
    expect(report.features.examples).toBe(false);
    expect(report.features.detours).toBe(false);
    expect(report.features.resources).toBe(false);
  });

  test('survey.brief returns the brief report directly', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);

      const report = expectOk(
        await surveyBriefTrail.implementation({ module: './src/app.ts' }, {
          cwd: dir,
        } as never)
      ) as BriefReport;

      expect(report).toMatchObject({
        name: 'survey-fixture',
        resources: 1,
        trails: 1,
      });
      expect('mode' in report).toBe(false);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('survey.surfaces returns the shipped derived fact inventory directly', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);

      const report = expectOk(
        await surveySurfacesTrail.implementation({ module: './src/app.ts' }, {
          cwd: dir,
        } as never)
      ) as ShippedSurfaceInventoryReport;

      expect(report).toMatchObject({
        count: 1,
        shippedSurfaces: ['cli', 'mcp', 'http'],
      });
      expect(report.derivedSurfaces).toHaveLength(3);
      expect(shippedSurfaceInventoryOutput.safeParse(report).success).toBe(
        true
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });
});

describe('trails survey detail', () => {
  test('trail detail includes declared resources, compositions, and intent', () => {
    const detail = deriveTrailDetail(helloTrail);
    const parsed = structuredClone(detail) as TrailDetailReport;

    expect(parsed.activatedBy).toEqual([]);
    expect(parsed.activates).toEqual([]);
    expect(parsed.activationChains).toEqual([]);
    expect(parsed.activationEdges).toEqual([]);
    expect(parsed.activationSources).toEqual([]);
    expect(parsed.composes).toEqual([]);
    expect(parsed.fires).toEqual([]);
    expect(parsed.intent).toBe('read');
    expect(parsed.on).toEqual([]);
    expect(parsed.resources).toEqual(['db.main']);
    expect(parsed.composedLayers).toEqual({
      surface: { cli: [], http: [], mcp: [] },
      topo: [],
      trail: [],
    });
  });

  test('trail detail reports version-entry example coverage', () => {
    const versioned = trail('survey.versioned', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({ id: z.string() }),
      output: z.object({ ok: z.boolean() }),
      version: 2,
      versions: {
        1: {
          examples: [
            {
              expected: { ok: true },
              input: { legacyId: 'old' },
              name: 'Legacy survey example',
            },
          ],
          input: z.object({ legacyId: z.string() }),
          output: z.object({ ok: z.boolean() }),
          status: { note: 'Use the current version.', state: 'deprecated' },
          transpose: {
            input: ({ input }) => ({
              id: (input as { legacyId: string }).legacyId,
            }),
            output: ({ output }) => output,
          },
        },
      },
    });
    const detail = structuredClone(
      deriveTrailDetail(versioned, topo('version-survey-app', { versioned }))
    ) as TrailDetailReport;

    expect(detail.version).toBe(2);
    expect(detail.supports).toEqual([1, 2]);
    expect(detail.versions['1']).toMatchObject({
      exampleCount: 1,
      examples: [
        expect.objectContaining({
          name: 'Legacy survey example',
          provenance: { source: 'trail.versions.examples' },
        }),
      ],
      kind: 'revision',
      status: { note: 'Use the current version.', state: 'deprecated' },
    });
    expect(trailDetailOutput.safeParse(detail).success).toBe(true);
  });

  test('trail detail surfaces composed layers from every scope', () => {
    const trailLayer = {
      name: 'trail-A',
      wrap: (_t: unknown, impl: unknown) => impl as never,
    };
    const topoLayer = {
      name: 'topo-Z',
      wrap: (_t: unknown, impl: unknown) => impl as never,
    };
    const layered = trail('layered.surveyed', {
      implementation: () => Result.ok({}),
      input: z.object({}),
      layers: [trailLayer],
    });
    const layeredApp = topo(
      'layered-app',
      { layered },
      { layers: [topoLayer] }
    );

    const parsed = structuredClone(
      deriveTrailDetail(layered, layeredApp, undefined, {
        surfaceLayerNames: { cli: ['cli-B'] },
      })
    ) as TrailDetailReport;

    expect(parsed.composedLayers.trail).toEqual(['trail-A']);
    expect(parsed.composedLayers.topo).toEqual(['topo-Z']);
    expect(parsed.composedLayers.surface).toEqual({
      cli: ['cli-B'],
      http: [],
      mcp: [],
    });
  });

  test('current topo read support forwards surface layer names', () => {
    const layer = {
      name: 'trail-A',
      wrap: (_t: unknown, impl: unknown) => impl as never,
    };
    const layered = trail('layered.current', {
      implementation: () => Result.ok({}),
      input: z.object({}),
      layers: [layer],
    });
    const layeredApp = topo('layered-app', { layered });

    const detail = deriveCurrentTrailDetail(layeredApp, layered.id, {
      surfaceLayerNames: { cli: ['cli-B'], http: ['http-C'] },
    });
    const matches = deriveCurrentTopoMatches(layeredApp, layered.id, {
      surfaceLayerNames: { mcp: ['mcp-D'] },
    });

    expect(detail?.composedLayers.surface).toEqual({
      cli: ['cli-B'],
      http: ['http-C'],
      mcp: [],
    });
    expect(matches[0]?.detail.kind).toBe('trail');
    expect(
      matches[0]?.detail.kind === 'trail'
        ? matches[0].detail.composedLayers.surface
        : undefined
    ).toEqual({
      cli: [],
      http: [],
      mcp: ['mcp-D'],
    });
  });

  test('surface layer names tolerate explicit undefined values', () => {
    const parsed = structuredClone(
      deriveTrailDetail(helloTrail, undefined, undefined, {
        surfaceLayerNames: {
          // A caller without strict optional types can pass this.
          cli: undefined as unknown as readonly string[],
          mcp: ['mcp-A'],
        },
      })
    ) as TrailDetailReport;

    expect(parsed.composedLayers.surface).toEqual({
      cli: [],
      http: [],
      mcp: ['mcp-A'],
    });
  });

  test('surface layer names can be read from execution context', () => {
    expect(
      readSurfaceLayerNamesFromContext({
        abortSignal: new AbortController().signal,
        extensions: {
          [SURFACE_LAYER_NAMES_KEY]: { cli: ['cli-A'], http: ['http-B'] },
        },
        requestId: 'req-1',
      })
    ).toEqual({ cli: ['cli-A'], http: ['http-B'] });
  });

  test('trail detail includes static activation graph chains', () => {
    const producer = structuredClone(
      deriveTrailDetail(signalProducer, signalApp)
    ) as TrailDetailReport;
    const consumer = structuredClone(
      deriveTrailDetail(signalConsumer, signalApp)
    ) as TrailDetailReport;
    const chain = {
      consumer: 'signal.consumer',
      producer: 'signal.producer',
      signal: 'hello.greeted',
    };

    expect(producer).toMatchObject({
      activatedBy: [],
      activates: ['signal.consumer'],
      activationChains: [chain],
      fires: ['hello.greeted'],
      on: [],
    });
    expect(consumer).toMatchObject({
      activatedBy: ['signal.producer'],
      activates: [],
      activationChains: [chain],
      activationEdges: [
        {
          hasWhere: false,
          sourceId: 'hello.greeted',
          sourceKey: 'signal:hello.greeted',
          sourceKind: 'signal',
          trailId: 'signal.consumer',
        },
      ],
      activationSources: [
        {
          id: 'hello.greeted',
          key: 'signal:hello.greeted',
          kind: 'signal',
        },
      ],
      fires: [],
      on: ['hello.greeted'],
    });
  });

  test('trail detail includes resolved TopoGraph contract fields for blind agents', () => {
    const account = entity(
      'account',
      {
        id: z.string(),
        name: z.string(),
      },
      { identity: 'id' }
    );
    const entityRecord = entity(
      'entity',
      {
        accountId: account.id(),
        id: z.string(),
      },
      { identity: 'id' }
    );
    const topoPolicy = {
      input: z.object({ tenant: z.string() }),
      name: 'topo.policy',
      wrap: (_trail: unknown, implementation: unknown) =>
        implementation as never,
    };
    const trailAudit = {
      input: z.object({ requestId: z.string() }),
      name: 'trail.audit',
      wrap: (_trail: unknown, implementation: unknown) =>
        implementation as never,
    };
    const created = signal('entity.created', {
      payload: z.object({ id: z.string() }),
    });
    const auditSchedule = schedule('schedule.entity.audit', {
      cron: '0 2 * * *',
      input: { id: 'daily' },
      meta: { owner: 'entity' },
      timezone: 'UTC',
    });
    const process = trail('entity.process', {
      entities: [entityRecord],
      fields: { id: { hint: 'Entity id to process' } },
      fires: [created],
      implementation: () => Result.ok({ ok: true }),
      input: z.object({ id: z.string() }),
      layers: [trailAudit],
      on: [auditSchedule],
      output: z.object({ ok: z.boolean() }),
    });
    const appWithGraphDetail = topo(
      'graph-detail-app',
      {
        account,
        created,
        entity: entityRecord,
        process,
      },
      { layers: [topoPolicy] }
    );

    const detail = structuredClone(
      deriveTrailDetail(process, appWithGraphDetail)
    ) as TrailDetailReport;

    expect(detail).toMatchObject({
      activationContext: {
        edgeCount: 1,
        sourceCount: 1,
        sourceKeys: ['schedule:schedule.entity.audit'],
        trailIds: ['entity.process'],
      },
      activationEdges: [
        {
          hasWhere: false,
          sourceId: 'schedule.entity.audit',
          sourceKey: 'schedule:schedule.entity.audit',
          sourceKind: 'schedule',
          trailId: 'entity.process',
        },
      ],
      cli: { path: ['entity', 'process'] },
      derivedSurfaces: [],
      entities: ['entity'],
      fieldOverrides: [
        {
          field: 'id',
          overrides: ['hint'],
          provenance: { source: 'trail.fields' },
        },
      ],
      governance: null,
      layers: [
        {
          name: 'topo.policy',
          scope: 'topo',
        },
        {
          name: 'trail.audit',
          scope: 'trail',
        },
      ],
      surfaces: [],
    });
    expect(detail.entityDetails).toEqual([
      expect.objectContaining({
        id: 'entity',
        references: [
          {
            entity: 'account',
            field: 'accountId',
            identity: 'id',
          },
        ],
      }),
    ]);
    expect(detail.input).toMatchObject({ type: 'object' });
    expect(detail.output).toMatchObject({ type: 'object' });
    expect(trailDetailOutput.safeParse(detail).success).toBe(true);
  });

  test('trail detail scopes activation context to the requested trail', () => {
    const rebuildSchedule = schedule('schedule.report.rebuild', {
      cron: '0 3 * * *',
      timezone: 'UTC',
    });
    const pruneSchedule = schedule('schedule.report.prune', {
      cron: '0 4 * * *',
      timezone: 'UTC',
    });
    const rebuild = trail('report.rebuild', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      on: [rebuildSchedule],
      output: z.object({ ok: z.boolean() }),
    });
    const prune = trail('report.prune', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      on: [pruneSchedule],
      output: z.object({ ok: z.boolean() }),
    });
    const multiActivationApp = topo('multi-activation-app', { prune, rebuild });
    const topoGraph = deriveTopoGraph(multiActivationApp);

    const detail = structuredClone(
      deriveTrailDetail(rebuild, multiActivationApp, undefined, { topoGraph })
    ) as TrailDetailReport;

    expect(detail.activationContext).toEqual({
      edgeCount: 1,
      sourceCount: 1,
      sourceKeys: ['schedule:schedule.report.rebuild'],
      trailIds: ['report.rebuild'],
    });
    expect(detail.activationEdges).toEqual([
      {
        hasWhere: false,
        sourceId: 'schedule.report.rebuild',
        sourceKey: 'schedule:schedule.report.rebuild',
        sourceKind: 'schedule',
        trailId: 'report.rebuild',
      },
    ]);
  });

  test('trail detail reports complete shipped derived facts with authored provenance', () => {
    const httpVisible = trail('entity.http', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
      surfaces: ['http'],
    } satisfies TrailSpec<unknown, { readonly ok: boolean }> & {
      readonly surfaces: readonly string[];
    });
    const authoredSurfaceApp = topo('authored-surface-app', { httpVisible });

    const detail = structuredClone(
      deriveTrailDetail(httpVisible, authoredSurfaceApp)
    ) as TrailDetailReport;

    expect(detail.surfaces).toEqual(['http']);
    expect(detail.derivedSurfaces).toEqual([
      {
        commandPath: ['entity', 'http'],
        derivedName: 'entity http',
        method: null,
        source: 'default-derived',
        surface: 'cli',
        trailId: 'entity.http',
      },
      {
        derivedName: 'authored_surface_app_entity_http',
        method: null,
        source: 'default-derived',
        surface: 'mcp',
        toolName: 'authored_surface_app_entity_http',
        trailId: 'entity.http',
      },
      {
        derivedName: '/entity/http',
        method: 'POST',
        path: '/entity/http',
        source: 'authored',
        surface: 'http',
        trailId: 'entity.http',
      },
    ]);
  });

  test('explicit availability restricts survey facts without reinterpreting authored hints', () => {
    const local = trail('account.login', {
      allowedSurfaces: ['cli'],
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
      surfaces: ['http'],
    });
    const localApp = topo('local-app', { local });
    const detail = deriveTrailDetail(local, localApp);
    expect(detail.surfaces).toEqual(['http']);
    expect(detail.derivedSurfaces.map((fact) => fact.surface)).toEqual(['cli']);
    const inventory = deriveShippedSurfaceInventory(localApp);
    expect(inventory.trails.map((row) => row.trailId)).toEqual([local.id]);
    expect(inventory.derivedSurfaces.map((fact) => fact.surface)).toEqual([
      'cli',
    ]);
  });

  test('surface derived fact output enforces surface-specific fields', () => {
    expect(
      surfaceDerivedOutput.safeParse({
        commandPath: ['entity', 'show'],
        derivedName: 'entity show',
        method: null,
        source: 'default-derived',
        surface: 'cli',
        trailId: 'entity.show',
      }).success
    ).toBe(true);
    expect(
      surfaceDerivedOutput.safeParse({
        derivedName: '/entity/show',
        method: 'GET',
        source: 'default-derived',
        surface: 'http',
        trailId: 'entity.show',
      }).success
    ).toBe(false);
  });

  test('shipped surface inventory covers public trails and planned websocket exclusion', () => {
    const internal = trail('entity.internal', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
      visibility: 'internal',
    });
    const rebuildSchedule = schedule('schedule.entity.rebuild', {
      cron: '0 5 * * *',
    });
    const activated = trail('entity.activated', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      on: [rebuildSchedule],
      output: z.object({ ok: z.boolean() }),
    });
    const show = trail('entity.show', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      intent: 'read',
      output: z.object({ ok: z.boolean() }),
      surfaces: ['mcp'],
    } satisfies TrailSpec<unknown, { readonly ok: boolean }> & {
      readonly surfaces: readonly string[];
    });
    const inventoryApp = topo('inventory-app', { activated, internal, show });

    const report = deriveShippedSurfaceInventory(inventoryApp);

    expect(report.shippedSurfaces).toEqual(['cli', 'mcp', 'http']);
    expect(report.excludedSurfaces).toEqual([
      expect.objectContaining({
        status: 'planned',
        surface: 'websocket',
      }),
    ]);
    expect(report.trails.map((row) => row.trailId)).toEqual(['entity.show']);
    expect(report.derivedSurfaces).toEqual([
      {
        commandPath: ['entity', 'show'],
        derivedName: 'entity show',
        method: null,
        source: 'default-derived',
        surface: 'cli',
        trailId: 'entity.show',
      },
      {
        derivedName: 'inventory_app_entity_show',
        method: null,
        source: 'authored',
        surface: 'mcp',
        toolName: 'inventory_app_entity_show',
        trailId: 'entity.show',
      },
      {
        derivedName: '/entity/show',
        method: 'GET',
        path: '/entity/show',
        source: 'default-derived',
        surface: 'http',
        trailId: 'entity.show',
      },
    ]);
    expect(shippedSurfaceInventoryOutput.safeParse(report).success).toBe(true);
  });

  test('trail detail clamps detour maxAttempts to the owner cap', () => {
    const detail = deriveTrailDetail(
      trail('retrying', {
        detours: [
          {
            maxAttempts: 100,
            on: ConflictError,
            recover: async () => Result.ok(),
          },
        ],
        implementation: () => Result.ok(),
        input: z.object({}),
      })
    );

    expect(detail.detours).toEqual([
      { maxAttempts: DETOUR_MAX_ATTEMPTS_CAP, on: 'ConflictError' },
    ]);
  });
});

describe('trails survey lookup', () => {
  test('isolated survey examples keep their rootDir through input validation', () => {
    const overviewExample = surveyTrail.examples?.find(
      (example) => example.name === 'Overview'
    );
    const detailExample = surveyTrailDetailTrail.examples?.find(
      (example) => example.name === 'Trail detail'
    );
    const briefExample = surveyBriefTrail.examples?.find(
      (example) => example.name === 'Brief capability report'
    );
    const overviewInput = overviewExample?.input as
      | { readonly module?: string; readonly rootDir?: string }
      | undefined;
    const detailInput = detailExample?.input as
      | { readonly module?: string; readonly rootDir?: string }
      | undefined;
    const briefInput = briefExample?.input as
      | { readonly module?: string; readonly rootDir?: string }
      | undefined;

    expect(overviewInput?.rootDir).toBeDefined();
    expect(detailInput?.rootDir).toBeDefined();
    expect(briefInput?.rootDir).toBeDefined();

    const parsedOverview = surveyTrail.input.safeParse(overviewInput);
    const parsedDetail = surveyTrailDetailTrail.input.safeParse(detailInput);
    const parsedBrief = surveyBriefTrail.input.safeParse(briefInput);

    expect(parsedOverview.success).toBe(true);
    expect(parsedDetail.success).toBe(true);
    expect(parsedBrief.success).toBe(true);
    if (parsedOverview.success && parsedDetail.success && parsedBrief.success) {
      expect(parsedOverview.data.rootDir).toBe(overviewInput?.rootDir);
      expect(parsedDetail.data.rootDir).toBe(detailInput?.rootDir);
      expect(parsedBrief.data.rootDir).toBe(briefInput?.rootDir);
    }
  });

  test('surface inventory survey example keeps its rootDir through input validation', () => {
    const example = surveySurfacesTrail.examples?.find(
      (item) => item.name === 'Shipped surface inventory'
    );
    const input = example?.input as
      | { readonly module?: string; readonly rootDir?: string }
      | undefined;

    expect(input?.rootDir).toBeDefined();

    const parsed = surveySurfacesTrail.input.safeParse(input);

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.rootDir).toBe(input?.rootDir);
    }
  });

  test('bare survey returns the overview shape', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);

      const overview = expectOk(
        await surveyTrail.implementation({ module: './src/app.ts' }, {
          cwd: dir,
        } as never)
      );

      expect(overview).toMatchObject({
        count: 1,
        mode: 'overview',
        resourceCount: 1,
        signalCount: 0,
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('id lookup returns all matching entity kinds', async () => {
    const dir = repoTempDir();

    try {
      writeMultiMatchAppFixture(dir);

      const lookup = expectOk(
        await surveyTrail.implementation(
          { id: 'shared', module: './src/app.ts' },
          {
            cwd: dir,
          } as never
        )
      ) as {
        readonly matches: readonly {
          readonly detail: { readonly id: string };
          readonly kind: string;
        }[];
        readonly mode: 'lookup';
      };

      expect(lookup.mode).toBe('lookup');
      expect(lookup.matches.map((match) => match.kind)).toEqual([
        'trail',
        'resource',
        'signal',
      ]);
      expect(
        lookup.matches.every((match) => match.detail.id === 'shared')
      ).toBe(true);

      const detailByKind = new Map(
        lookup.matches.map((match) => [match.kind, match.detail])
      );
      expect(detailByKind.get('trail')).toMatchObject({
        activationChains: [],
        fires: ['shared'],
      });
      expect(detailByKind.get('resource')).toMatchObject({
        usedBy: ['shared'],
      });
      expect(detailByKind.get('signal')).toMatchObject({
        consumers: [],
        producers: ['shared'],
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('id lookup returns an empty match list when nothing matches', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);

      const lookup = expectOk(
        await surveyTrail.implementation(
          { id: 'missing', module: './src/app.ts' },
          {
            cwd: dir,
          } as never
        )
      ) as {
        readonly matches: readonly unknown[];
        readonly mode: 'lookup';
      };

      expect(lookup).toEqual({ matches: [], mode: 'lookup' });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('typed survey accessors return one kind or NotFound', async () => {
    const dir = repoTempDir();

    try {
      writeMultiMatchAppFixture(dir);

      const trailDetail = expectOk(
        await surveyTrailDetailTrail.implementation(
          { id: 'shared', module: './src/app.ts' },
          { cwd: dir } as never
        )
      );
      expect(trailDetail).toMatchObject({ kind: 'trail' });

      const resourceDetail = expectOk(
        await surveyResourceTrail.implementation(
          { id: 'shared', module: './src/app.ts' },
          { cwd: dir } as never
        )
      );
      expect(resourceDetail).toMatchObject({ kind: 'resource' });

      const signalDetail = expectOk(
        await surveySignalTrail.implementation(
          { id: 'shared', module: './src/app.ts' },
          { cwd: dir } as never
        )
      );
      expect(signalDetail).toMatchObject({ kind: 'signal' });

      const missing = await surveyTrailDetailTrail.implementation(
        { id: 'missing', module: './src/app.ts' },
        { cwd: dir } as never
      );
      const missingError = expectErr(missing);
      expect(missingError.message).toBe('Trail not found: missing');
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });
});

describe('trails survey resources section', () => {
  test('list output includes resource lifetime and health status', () => {
    const report = deriveSurveyList(app);
    const parsed = structuredClone(report) as SurveyListReport;
    const db = parsed.resources.find((entry) => entry.id === 'db.main');

    expect(parsed.resourceCount).toBe(1);
    expect(db).toEqual({
      description: null,
      health: 'none',
      id: 'db.main',
      kind: 'resource',
      lifetime: 'singleton',
      usedBy: ['hello'],
    });
  });
});

describe('trails survey activation graph', () => {
  test('list output includes static activation overview and trail relations', () => {
    const report = deriveSurveyList(signalApp);
    const parsed = structuredClone(report) as SurveyListReport;
    const consumer = parsed.entries.find(
      (entry) => entry.id === 'signal.consumer'
    );
    const producer = parsed.entries.find(
      (entry) => entry.id === 'signal.producer'
    );

    expect(parsed.activation).toEqual({
      chainCount: 1,
      chains: [
        {
          consumer: 'signal.consumer',
          producer: 'signal.producer',
          signal: 'hello.greeted',
        },
      ],
      edgeCount: 1,
      edges: [
        {
          hasWhere: false,
          sourceId: 'hello.greeted',
          sourceKey: 'signal:hello.greeted',
          sourceKind: 'signal',
          trailId: 'signal.consumer',
        },
      ],
      signalIds: ['hello.greeted'],
      sourceCount: 1,
      sourceKeys: ['signal:hello.greeted'],
      trailIds: ['signal.consumer', 'signal.producer'],
    });
    expect(producer).toMatchObject({
      activatedBy: [],
      activates: ['signal.consumer'],
    });
    expect(consumer).toMatchObject({
      activatedBy: ['signal.producer'],
      activates: [],
    });
  });

  test('list and detail output include generic activation source edges', () => {
    const nightly = schedule('schedule.report.rebuild', {
      cron: '0 3 * * *',
      input: { id: 'nightly' },
      meta: { owner: 'reports' },
      timezone: 'UTC',
    });
    const scheduledTrail = trail('report.rebuild', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({ id: z.string() }),
      on: [nightly],
      output: z.object({ ok: z.boolean() }),
    });
    const scheduledApp = topo('scheduled-app', { scheduledTrail });

    const overview = structuredClone(
      deriveSurveyList(scheduledApp)
    ) as SurveyListReport;
    const detail = structuredClone(
      deriveTrailDetail(scheduledTrail, scheduledApp)
    ) as TrailDetailReport;

    expect(overview.activation).toMatchObject({
      chainCount: 0,
      edgeCount: 1,
      signalIds: [],
      sourceCount: 1,
      sourceKeys: ['schedule:schedule.report.rebuild'],
      trailIds: ['report.rebuild'],
    });
    expect(overview.activation.edges).toEqual([
      {
        hasWhere: false,
        sourceId: 'schedule.report.rebuild',
        sourceKey: 'schedule:schedule.report.rebuild',
        sourceKind: 'schedule',
        trailId: 'report.rebuild',
      },
    ]);
    expect(detail.activationSources).toEqual([
      {
        cron: '0 3 * * *',
        id: 'schedule.report.rebuild',
        input: { id: 'nightly' },
        key: 'schedule:schedule.report.rebuild',
        kind: 'schedule',
        meta: { owner: 'reports' },
        timezone: 'UTC',
      },
    ]);
    expect(detail.activationEdges).toEqual(overview.activation.edges);
  });

  test('trail detail activation sources preserve parse and payload schemas', () => {
    const webhookSource = webhook('webhook.user.upsert', {
      method: 'post',
      parse: {
        output: z.object({
          email: z.string().optional(),
          userId: z.string(),
        }),
      },
      path: '/webhooks/users/upsert',
      payload: z.object({ userId: z.string() }),
      verify: () => Result.ok(),
    });
    const receiver = trail('user.webhook.receive', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({ userId: z.string() }),
      on: [webhookSource],
      output: z.object({ ok: z.boolean() }),
    });
    const webhookApp = topo('webhook-app', { receiver });

    const detail = structuredClone(
      deriveTrailDetail(receiver, webhookApp)
    ) as TrailDetailReport;

    expect(trailDetailOutput.safeParse(detail).success).toBe(true);
    expect(detail.activationSources).toEqual([
      {
        hasParse: true,
        hasPayloadSchema: true,
        hasVerify: true,
        id: 'webhook.user.upsert',
        key: 'webhook:webhook.user.upsert',
        kind: 'webhook',
        method: 'POST',
        parseOutputSchema: {
          properties: {
            email: { type: 'string' },
            userId: { type: 'string' },
          },
          required: ['userId'],
          type: 'object',
        },
        path: '/webhooks/users/upsert',
        payloadSchema: {
          properties: {
            userId: { type: 'string' },
          },
          required: ['userId'],
          type: 'object',
        },
      },
    ]);
  });
});

describe('trails survey signals section', () => {
  test('list output includes signal examples and graph relations', () => {
    const report = deriveSurveyList(signalApp);
    const parsed = structuredClone(report) as SurveyListReport;
    const entry = parsed.signals.find(
      (signalEntry) => signalEntry.id === 'hello.greeted'
    );

    expect(parsed.signalCount).toBe(1);
    expect(entry).toEqual({
      consumers: ['signal.consumer'],
      description: 'A greeting was produced',
      examples: 1,
      from: ['signal.producer'],
      id: 'hello.greeted',
      kind: 'signal',
      payloadSchema: true,
      producers: ['signal.producer'],
    });
  });

  test('signal detail includes payload schema, examples, and relations', () => {
    const detail = deriveSignalDetail(signalApp, 'hello.greeted');
    const parsed = structuredClone(detail) as SignalDetailReport;

    expect(parsed).toMatchObject({
      consumers: ['signal.consumer'],
      description: 'A greeting was produced',
      examples: [{ name: 'Ada' }],
      from: ['signal.producer'],
      id: 'hello.greeted',
      kind: 'signal',
      producers: ['signal.producer'],
    });
    expect(parsed.payload).toMatchObject({
      properties: { name: { type: 'string' } },
      type: 'object',
    });
  });
});

describe('trails compile', () => {
  test('writes the structured topo artifacts', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);

      const compiled = expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      ) as {
        readonly hash: string;
        readonly lockPath: string;
        readonly snapshot: unknown;
      };

      expect(compiled.hash).toHaveLength(64);
      expect(compiled.lockPath).toBe(join(dir, 'trails.lock'));
      expect(existsSync(join(dir, 'trails.lock'))).toBe(true);
      expect(existsSync(join(dir, '.trails', 'topo.lock'))).toBe(false);
      expect(existsSync(join(dir, '.trails', 'trails.lock'))).toBe(false);
      expect(
        JSON.parse(readFileSync(join(dir, 'trails.lock'), 'utf8'))
      ).toMatchObject({
        topoGraphHash: compiled.hash,
        version: 5,
      });
      mkdirSync(join(dir, '.trails'), { recursive: true });
      writeFileSync(join(dir, '.trails', 'topo.lock'), '{}\n');
      writeFileSync(join(dir, '.trails', 'trails.lock'), '{}\n');
      expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );
      expect(existsSync(join(dir, '.trails', 'topo.lock'))).toBe(false);
      expect(existsSync(join(dir, '.trails', 'trails.lock'))).toBe(false);
      expect(compileTrail.output?.safeParse(compiled).success).toBe(true);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('preserves unsupported committed lock schemas and rejects compile', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );
      const lockPath = join(dir, 'trails.lock');
      const staleLock = JSON.parse(readFileSync(lockPath, 'utf8')) as Record<
        string,
        unknown
      >;
      const damagedLock = `${JSON.stringify({ ...staleLock, version: 4 }, null, 2)}\n`;
      writeFileSync(lockPath, damagedLock);

      const rejected = await runTrail(
        compileTrail,
        standaloneModuleInput(dir),
        { cwd: dir } as never
      );
      const rejectedError = expectErr(rejected);
      expect(rejectedError).toBeInstanceOf(ValidationError);
      expect(rejectedError.message).toContain('Unsupported trails.lock format');
      expect(rejectedError.message).toContain(
        'Restore a verified copy from Git'
      );
      expect(readFileSync(lockPath, 'utf8')).toBe(damagedLock);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('diff names a lock that Git left conflicted', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      writeFileSync(
        join(dir, 'trails.lock'),
        '<<<<<<< ours\n{}\n=======\n{"a":1}\n>>>>>>> theirs\n'
      );

      const rejected = await runTrail(
        surveyDiffTrail,
        standaloneModuleInput(dir),
        { cwd: dir } as never
      );

      const rejectedError = expectErr(rejected);
      expect(rejectedError).toBeInstanceOf(ValidationError);
      expect(rejectedError.message).toContain('`trails resolve`');
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('a poisoned per-user store never reaches the lock, with or without --force', async () => {
    // TRL-1196: the store is a cache, never an authority. Corrupt every
    // stored export and cached schema row, then prove compile output is
    // derived fresh from source on both the normal and --force paths.
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );

      const { Database } = await import('bun:sqlite');
      const db = new Database(deriveTrailsDbPath({ rootDir: dir }));
      db.run(
        `UPDATE topo_schemas SET json_schema = '{"properties":{"poisoned":{"type":"string"}},"type":"object"}'`
      );
      db.run(
        `UPDATE topo_exports SET topo_graph = replace(topo_graph, '"hello"', '"poisoned"')`
      );
      db.close();

      expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );
      expect(readFileSync(join(dir, 'trails.lock'), 'utf8')).not.toContain(
        'poisoned'
      );

      expectOk(
        await runTrail(
          compileTrail,
          { ...standaloneModuleInput(dir), force: true },
          {
            cwd: dir,
          } as never
        )
      );
      expect(readFileSync(join(dir, 'trails.lock'), 'utf8')).not.toContain(
        'poisoned'
      );

      const validated = expectOk(
        await validateTrail.implementation(standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );
      expect(validated.stale).toBe(false);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('compile records a source fingerprint and consumers flag source drift', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      const compiled = expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      ) as {
        readonly snapshot: { readonly sourceFingerprint?: string };
      };
      expect(compiled.snapshot.sourceFingerprint).toMatch(/^[0-9a-f]{64}$/);

      const fresh = await loadWayfinderArtifacts({ rootDir: dir });
      expect(fresh.artifactStatus).toEqual({ status: 'fresh' });

      writeSurveyAppFixture(dir, { helloNameDescription: 'Edited source' });
      const stale = await loadWayfinderArtifacts({ rootDir: dir });
      expect(stale.artifactStatus.status).toBe('stale');
      if (stale.artifactStatus.status === 'stale') {
        expect(stale.artifactStatus.reasons).toEqual([
          expect.objectContaining({
            expected: compiled.snapshot.sourceFingerprint,
            reason: 'topo-store-source-fingerprint-mismatch',
          }),
        ]);
      }
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('compile → validate round-trips green and recompiles byte-identical', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);

      expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );
      const firstLock = readFileSync(join(dir, 'trails.lock'), 'utf8');
      expect(firstLock).not.toContain('"generatedAt"');

      const validated = expectOk(
        await validateTrail.implementation(standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );
      expect(validated.stale).toBe(false);

      expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );
      const secondLock = readFileSync(join(dir, 'trails.lock'), 'utf8');
      expect(secondLock).toBe(firstLock);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('schema description edits reach the lock through a warm store and stay validate-green', async () => {
    // Regression for TRL-1191: the warm per-user store used to serve stale
    // JSON Schema bytes for zod-hash-invisible edits (`.describe()`, field
    // reorders), making a fresh compile → validate immediately stale.
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );

      writeSurveyAppFixture(dir, { helloNameDescription: 'The caller name' });
      expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );

      const lock = readFileSync(join(dir, 'trails.lock'), 'utf8');
      expect(lock).toContain('The caller name');
      const validated = expectOk(
        await validateTrail.implementation(standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );
      expect(validated.stale).toBe(false);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('blocks breaking topo changes unless forced and records force events', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );

      writeSurveyAppFixture(dir, { helloNameRequired: true });
      const blocked = await runTrail(compileTrail, standaloneModuleInput(dir), {
        cwd: dir,
      } as never);
      const blockedError = expectErr(blocked);
      expect(blockedError).toBeInstanceOf(ConflictError);
      expect(blockedError.message).toContain('breaking change');

      const forced = expectOk(
        await runTrail(
          compileTrail,
          { ...standaloneModuleInput(dir), force: true },
          {
            cwd: dir,
          } as never
        )
      ) as {
        readonly hash: string;
        readonly lockPath: string;
      };
      const graph = JSON.parse(readFileSync(join(dir, 'trails.lock'), 'utf8'))
        .topoGraph as TopoGraph;
      const hello = graph.entries.find((entry) => entry.id === 'hello');

      expect(hello?.forces?.[0]).toMatchObject({
        severity: 'breaking',
        source: 'trails compile --force',
      });
      expect(
        JSON.parse(readFileSync(join(dir, 'trails.lock'), 'utf8'))
      ).toMatchObject({
        topoGraphHash: forced.hash,
      });
      const validated = expectOk(
        await validateTrail.implementation(standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );
      expect(validated.stale).toBe(false);
      const forcedArtifacts = await loadWayfinderArtifacts({ rootDir: dir });
      expect(forcedArtifacts.artifactStatus).toEqual({ status: 'fresh' });
      const currentHash = deriveTopoGraphHash(stripTopoGraphForces(graph));
      expect(validated).toMatchObject({ currentHash });
      expect(validated).not.toMatchObject({ committedHash: currentHash });
      const recompiled = expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      ) as {
        readonly hash: string;
      };
      const recompiledGraph = JSON.parse(
        readFileSync(join(dir, 'trails.lock'), 'utf8')
      ).topoGraph as TopoGraph;
      const recompiledHello = recompiledGraph.entries.find(
        (entry) => entry.id === 'hello'
      );

      expect(recompiledHello?.forces?.[0]).toMatchObject({
        severity: 'breaking',
        source: 'trails compile --force',
      });
      expect(recompiled.hash).toBe(forced.hash);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('blocked breaking compile does not corrupt saved Wayfinder artifacts', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );
      const snapshotCountAfterExport = countTopoSnapshots(dir);

      writeSurveyAppFixture(dir, { helloNameRequired: true });
      const blocked = await runTrail(compileTrail, standaloneModuleInput(dir), {
        cwd: dir,
      } as never);
      const blockedError = expectErr(blocked);
      expect(blockedError).toBeInstanceOf(ConflictError);
      expect(blockedError.message).toContain('breaking change');
      expect(countTopoSnapshots(dir)).toBe(snapshotCountAfterExport);

      // The rejected compile leaves lock, store, and their hashes intact;
      // the only staleness signal is the source fingerprint, which honestly
      // reports that sources changed after the last successful compile.
      const loaded = await loadWayfinderArtifacts({ rootDir: dir });
      expect(loaded.artifactStatus.status).toBe('stale');
      if (loaded.artifactStatus.status === 'stale') {
        expect(loaded.artifactStatus.reasons).toEqual([
          expect.objectContaining({
            reason: 'topo-store-source-fingerprint-mismatch',
          }),
        ]);
      }
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('validate rejects a root lock whose embedded TopoGraph hash drifts', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );
      const lockPath = join(dir, 'trails.lock');
      const originalLock = JSON.parse(readFileSync(lockPath, 'utf8')) as {
        readonly summary: {
          readonly entities: number;
          readonly resources: number;
          readonly signals: number;
          readonly trails: number;
        };
        readonly topoGraphHash: string;
      };

      writeSurveyAppFixture(dir, { withBye: true });
      const mismatchedTopoGraph = deriveTopoGraph(
        await loadApp('./src/app.ts', dir)
      );
      await writeTrailsLock(
        {
          scope: { app: 'survey-fixture' },
          summary: originalLock.summary,
          topoGraph: mismatchedTopoGraph as TrailsLock['topoGraph'],
          topoGraphHash: originalLock.topoGraphHash,
          version: TRAILS_LOCK_SCHEMA_VERSION,
        },
        { dir }
      );

      const validated = await validateTrail.implementation(
        standaloneModuleInput(dir),
        {
          cwd: dir,
        } as never
      );

      const validatedError = expectErr(validated);
      expect(validatedError).toBeInstanceOf(ValidationError);
      expect(validatedError.message).toContain(
        'graph hash does not match its embedded TopoGraph'
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('forced removed trails are recorded as graph force events', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir, { withBye: true });
      expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );

      writeSurveyAppFixture(dir);
      const forced = expectOk(
        await runTrail(
          compileTrail,
          { ...standaloneModuleInput(dir), force: true },
          {
            cwd: dir,
          } as never
        )
      ) as {
        readonly hash: string;
      };
      const graph = JSON.parse(readFileSync(join(dir, 'trails.lock'), 'utf8'))
        .topoGraph as TopoGraph;

      expect(graph.entries.some((entry) => entry.id === 'bye')).toBe(false);
      expect(graph.forces?.[0]).toMatchObject({
        change: 'removed',
        id: 'bye',
        kind: 'trail',
        source: 'trails compile --force',
      });
      expect(
        JSON.parse(readFileSync(join(dir, 'trails.lock'), 'utf8'))
      ).toMatchObject({
        topoGraphHash: forced.hash,
      });
      const validated = expectOk(
        await validateTrail.implementation(standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );
      expect(validated.stale).toBe(false);
      const recompiled = expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      ) as {
        readonly hash: string;
      };
      const recompiledGraph = JSON.parse(
        readFileSync(join(dir, 'trails.lock'), 'utf8')
      ).topoGraph as TopoGraph;

      expect(recompiledGraph.forces?.[0]).toMatchObject({
        change: 'removed',
        id: 'bye',
        kind: 'trail',
        source: 'trails compile --force',
      });
      expect(recompiled.hash).toBe(forced.hash);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });
});

describe('trails survey diff', () => {
  test('top-level diff renders as a root CLI alias with target arg', () => {
    const commands = expectOk(
      deriveCliCommands(topo('diff-cli', { surveyDiffTrail }), {
        overlays: [surfaceOverlay({ cli: { diff: 'survey.diff' } })],
      })
    );
    const command = commands.find(
      (candidate) => candidate.trail.id === 'survey.diff'
    );

    expect(command?.path).toEqual(['survey', 'diff']);
    expect(command?.routes).toContainEqual({
      kind: 'alias',
      path: ['diff'],
      source: 'surface',
      target: 'survey.diff',
    });
    expect(command?.args.map((arg) => arg.name)).toContain('target');
    expect(command?.flags.map((flag) => flag.name)).toContain('breaks');
    expect(command?.flags.map((flag) => flag.name)).toContain('forces');
  });

  test('input validation preserves an isolated example rootDir', () => {
    const parsed = surveyDiffTrail.input.safeParse({
      against: 'saved',
      module: './src/app.ts',
      rootDir: '/tmp/trails-survey-diff',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.rootDir).toBe('/tmp/trails-survey-diff');
    }
  });

  test('returns an error when no saved TopoGraph exists yet', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse(standaloneModuleInput(dir)),
        {
          cwd: dir,
        } as never
      );

      const error = expectErr(result);
      expect(error.message).toContain('Run `trails compile` first');
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('diffs against the saved local TopoGraph', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      const baselineApp = await loadApp('./src/app.ts', dir);
      await writeTopoGraph(deriveTopoGraph(baselineApp), {
        dir: join(dir, '.trails'),
      });

      writeSurveyAppFixture(dir, { withBye: true });

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse(standaloneModuleInput(dir)),
        {
          cwd: dir,
        } as never
      );

      const value = expectOk(result);
      expect(value).toMatchObject({
        against: 'saved',
        hasBreaking: false,
        info: [
          expect.objectContaining({
            change: 'added',
            id: 'bye',
          }),
        ],
        mode: 'diff',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('top-level diff filters by trail target', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      const baselineApp = await loadApp('./src/app.ts', dir);
      await writeTopoGraph(deriveTopoGraph(baselineApp), {
        dir: join(dir, '.trails'),
      });

      writeSurveyAppFixture(dir, { withBye: true });

      const byeDiff = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({ module: './src/app.ts', target: 'bye' }),
        { cwd: dir } as never
      );
      const helloDiff = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          module: './src/app.ts',
          target: 'hello',
        }),
        { cwd: dir } as never
      );

      const byeDiffValue = expectOk(byeDiff);
      expect(byeDiffValue.info).toEqual([
        expect.objectContaining({ id: 'bye' }),
      ]);
      const helloDiffValue = expectOk(helloDiff);
      expect(helloDiffValue.info).toEqual([]);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('top-level diff leaves out an overlay that shares the target ID', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      const baselineApp = await loadApp('./src/app.ts', dir);
      writeFileSync(
        join(dir, 'baseline.json'),
        JSON.stringify({
          ...deriveTopoGraph(baselineApp),
          overlays: { hello: { region: 'east' } },
        } satisfies TopoGraph)
      );
      const input = { against: 'baseline.json', module: './src/app.ts' };

      const whole = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse(input),
        {
          cwd: dir,
        } as never
      );
      const targeted = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({ ...input, target: 'hello' }),
        { cwd: dir } as never
      );

      const wholeValue = expectOk(whole);
      expect(wholeValue.warnings).toEqual([
        expect.objectContaining({ id: 'hello', kind: 'overlay' }),
      ]);
      const targetedValue = expectOk(targeted);
      expect(targetedValue.warnings).toEqual([]);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('top-level diff rejects unknown plain trail targets', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      const baselineApp = await loadApp('./src/app.ts', dir);
      await writeTopoGraph(deriveTopoGraph(baselineApp), {
        dir: join(dir, '.trails'),
      });

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          module: './src/app.ts',
          target: 'missing.plain',
        }),
        { cwd: dir } as never
      );

      const error = expectErr(result);
      expect(error.message).toContain(
        'Trail not found for diff: missing.plain'
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('top-level diff filters graph-only force audit events', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      const baselineApp = await loadApp('./src/app.ts', dir);
      const baseline = deriveTopoGraph(baselineApp);
      const hello = baseline.entries.find((entry) => entry.id === 'hello');
      if (hello === undefined) {
        throw new Error('expected fixture topo entry');
      }
      writeFileSync(
        join(dir, 'baseline.json'),
        JSON.stringify({
          ...baseline,
          entries: [
            {
              ...hello,
              forces: [
                {
                  acceptedAt: '2026-05-20T00:00:00.000Z',
                  change: 'modified',
                  detail: 'Required input field "name" added',
                  id: 'hello',
                  kind: 'trail',
                  severity: 'breaking',
                  source: 'trails compile --force',
                },
              ],
            },
          ],
        } satisfies TopoGraph)
      );

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          against: 'baseline.json',
          forces: true,
          module: './src/app.ts',
          target: 'hello@1..2',
        }),
        { cwd: dir } as never
      );

      const value = expectOk(result);
      expect(value.warnings[0]?.details).toEqual([
        'Force event removed: modified Required input field "name" added',
      ]);
      expect(value.info).toEqual([]);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('can diff against a workspace-relative TopoGraph directory', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      const baselineApp = await loadApp('./src/app.ts', dir);
      await writeTopoGraph(deriveTopoGraph(baselineApp), {
        dir: join(dir, 'baselines'),
      });

      writeSurveyAppFixture(dir, { withBye: true });

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          against: 'baselines',
          breakingOnly: true,
          module: './src/app.ts',
        }),
        { cwd: dir } as never
      );

      const value = expectOk(result);
      expect(value).toMatchObject({
        against: 'baselines',
        hasBreaking: false,
        info: [],
        mode: 'diff',
        warnings: [],
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('version-range diff keeps supported-version details in range', async () => {
    const dir = repoTempDir();

    try {
      writeVersionedDiffAppFixture(dir);
      const baselineApp = await loadApp('./src/app.ts', dir);
      await writeTopoGraph(deriveTopoGraph(baselineApp), {
        dir: join(dir, 'baselines'),
      });

      writeVersionedDiffAppFixture(dir, { archiveV1: true });

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          against: 'baselines',
          module: './src/app.ts',
          target: 'versioned@1..1',
        }),
        { cwd: dir } as never
      );

      const value = expectOk(result);
      expect(value.breaking[0]?.details).toContain(
        'Supported versions removed: 1'
      );
      expect(value.breaking[0]?.details).toContain(
        'Version 1 status changed: live -> archived'
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('version-range diff recomputes severity after filtering details', async () => {
    const dir = repoTempDir();

    try {
      writeVersionedDiffAppFixture(dir);
      const baselineApp = await loadApp('./src/app.ts', dir);
      await writeTopoGraph(deriveTopoGraph(baselineApp), {
        dir: join(dir, 'baselines'),
      });

      writeVersionedDiffAppFixture(dir, {
        archiveV1: true,
        deprecateV2: true,
      });

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          against: 'baselines',
          module: './src/app.ts',
          target: 'versioned@2..2',
        }),
        { cwd: dir } as never
      );

      const value = expectOk(result);
      expect(value).toMatchObject({
        breaking: [],
        hasBreaking: false,
        warnings: [],
      });
      expect(value.info[0]).toMatchObject({
        details: ['Version 2 status changed: live -> deprecated'],
        severity: 'info',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('version-range diff keeps removed deprecated versions breaking', async () => {
    const dir = repoTempDir();

    try {
      writeVersionedDiffAppFixture(dir, { deprecateV1: true });
      const baselineApp = await loadApp('./src/app.ts', dir);
      const baselineGraph = deriveTopoGraph(baselineApp);
      await writeTopoGraph(
        {
          ...baselineGraph,
          entries: baselineGraph.entries.map((entry) =>
            entry.id === 'versioned'
              ? {
                  ...entry,
                  supports: entry.supports?.filter((version) => version !== 1),
                }
              : entry
          ),
        },
        { dir: join(dir, 'baselines') }
      );

      writeVersionedDiffAppFixture(dir, { omitV1: true });

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          against: 'baselines',
          module: './src/app.ts',
          target: 'versioned@1..1',
        }),
        { cwd: dir } as never
      );

      const value = expectOk(result);
      expect(value).toMatchObject({
        hasBreaking: true,
        info: [],
        warnings: [],
      });
      expect(value.breaking[0]).toMatchObject({
        details: ['Version 1 removed (deprecated)'],
        severity: 'breaking',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('version-range diff rejects unknown trail ids', async () => {
    const dir = repoTempDir();

    try {
      writeVersionedDiffAppFixture(dir);
      const baselineApp = await loadApp('./src/app.ts', dir);
      await writeTopoGraph(deriveTopoGraph(baselineApp), {
        dir: join(dir, 'baselines'),
      });

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          against: 'baselines',
          module: './src/app.ts',
          target: 'missing.versioned@1..2',
        }),
        { cwd: dir } as never
      );

      const error = expectErr(result);
      expect(error.message).toContain(
        'Trail not found for diff: missing.versioned'
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('can diff against a workspace-relative JSON TopoGraph file', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      const baselineApp = await loadApp('./src/app.ts', dir);
      writeFileSync(
        join(dir, 'baseline.json'),
        JSON.stringify(deriveTopoGraph(baselineApp))
      );

      writeSurveyAppFixture(dir, { withBye: true });

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          against: 'baseline.json',
          module: './src/app.ts',
        }),
        { cwd: dir } as never
      );

      const value = expectOk(result);
      expect(value).toMatchObject({
        against: 'baseline.json',
        hasBreaking: false,
        info: [
          expect.objectContaining({
            change: 'added',
            id: 'bye',
          }),
        ],
        mode: 'diff',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('can diff against a workspace-relative topo.lock file', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      const baselineApp = await loadApp('./src/app.ts', dir);
      await writeTopoGraph(deriveTopoGraph(baselineApp), {
        dir: join(dir, 'baseline-dir'),
      });

      writeSurveyAppFixture(dir, { withBye: true });

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          against: 'baseline-dir/topo.lock',
          module: './src/app.ts',
        }),
        { cwd: dir } as never
      );

      const value = expectOk(result);
      expect(value).toMatchObject({
        against: 'baseline-dir/topo.lock',
        hasBreaking: false,
        info: [
          expect.objectContaining({
            change: 'added',
            id: 'bye',
          }),
        ],
        mode: 'diff',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('can diff against a workspace-relative trails.lock file', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      expectOk(
        await runTrail(compileTrail, standaloneModuleInput(dir), {
          cwd: dir,
        } as never)
      );

      writeSurveyAppFixture(dir, { withBye: true });

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          against: 'trails.lock',
          module: './src/app.ts',
        }),
        { cwd: dir } as never
      );

      const value = expectOk(result);
      expect(value).toMatchObject({
        against: 'trails.lock',
        hasBreaking: false,
        info: [expect.objectContaining({ change: 'added', id: 'bye' })],
        mode: 'diff',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('names the missing trails.lock file target', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          against: 'nowhere/trails.lock',
          module: './src/app.ts',
        }),
        { cwd: dir } as never
      );

      const error = expectErr(result);
      expect(error).toBeInstanceOf(NotFoundError);
      expect(error.message).toContain('workspace-relative trails.lock file');
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('rejects a diff target file that holds no TopoGraph', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      writeFileSync(join(dir, 'notes.txt'), 'not a graph');

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          against: 'notes.txt',
          module: './src/app.ts',
        }),
        { cwd: dir } as never
      );

      const error = expectErr(result);
      expect(error).toBeInstanceOf(ValidationError);
      expect(error.message).toContain('notes.txt');
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test.each([
    ['trails.lock', 'not json'],
    ['trails.lock', '{}'],
    ['baseline.json', 'not json'],
    ['baseline.json', '{}'],
    ['baseline.json', 'null'],
    ['baseline.json', '{"entries":[null]}'],
    ['topo.lock', '{"entries":[{"id":"hello"}]}'],
  ])('rejects a %s diff target that holds %p', async (name, content) => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      writeFileSync(join(dir, name), content);

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({ against: name, module: './src/app.ts' }),
        { cwd: dir } as never
      );

      const error = expectErr(result);
      expect(error).toBeInstanceOf(ValidationError);
      expect(error.message).toContain(
        `Cannot read a TopoGraph from file: ${name}. Pass trails.lock`
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('names what is wrong in a .json diff target', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      const graph = deriveTopoGraph(await loadApp('./src/app.ts', dir));
      writeFileSync(
        join(dir, 'baseline.json'),
        JSON.stringify({ ...graph, entries: [...graph.entries, null] })
      );

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          against: 'baseline.json',
          module: './src/app.ts',
        }),
        { cwd: dir } as never
      );

      const error = expectErr(result);
      expect(error).toBeInstanceOf(ValidationError);
      expect(error.message).toContain(`(entries.${graph.entries.length}: `);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test.each([
    [undefined, 'not json'],
    [undefined, '{}'],
    ['saved', 'not json'],
    ['saved', '{}'],
  ])(
    'rejects a damaged committed lock when against is %p',
    async (against, content) => {
      const dir = repoTempDir();

      try {
        writeSurveyAppFixture(dir);
        writeFileSync(join(dir, 'trails.lock'), content);

        const result = await surveyDiffTrail.implementation(
          surveyDiffTrail.input.parse({ against, module: './src/app.ts' }),
          { cwd: dir } as never
        );

        const error = expectErr(result);
        expect(error).toBeInstanceOf(ValidationError);
        expect(error.message).toStartWith('Cannot read the saved TopoGraph. ');
        expect(error.message).toContain('Unsupported trails.lock format.');
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );

  test('reports attempted resolution strategies for missing diff targets', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          against: 'baselins',
          module: './src/app.ts',
        }),
        { cwd: dir } as never
      );

      const error = expectErr(result);
      expect(error.message).toContain('No TopoGraph found for: baselins');
      expect(error.message).toContain(
        'workspace-relative directory containing trails.lock or topo.lock'
      );
      expect(error.message).toContain('topo-store pin and snapshot references');
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('reads explicit diff paths before opening the topo store', async () => {
    const dir = repoTempDir();

    try {
      writeSurveyAppFixture(dir);
      const baselineApp = await loadApp('./src/app.ts', dir);
      await writeTopoGraph(deriveTopoGraph(baselineApp), {
        dir: join(dir, 'baselines'),
      });
      mkdirSync(join(dir, '.trails', 'state'), { recursive: true });
      writeFileSync(join(dir, '.trails', 'state', 'trails.db'), 'not sqlite');

      writeSurveyAppFixture(dir, { withBye: true });

      const result = await surveyDiffTrail.implementation(
        surveyDiffTrail.input.parse({
          against: 'baselines',
          module: './src/app.ts',
        }),
        { cwd: dir } as never
      );

      const value = expectOk(result);
      expect(value).toMatchObject({
        against: 'baselines',
        hasBreaking: false,
        info: [
          expect.objectContaining({
            change: 'added',
            id: 'bye',
          }),
        ],
        mode: 'diff',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });
});

describe('trails survey output schema', () => {
  test('uses mode as the public discriminant', () => {
    expect(
      surveyTrail.output?.safeParse({
        ...deriveSurveyList(app),
        mode: 'overview',
      }).success
    ).toBe(true);
    expect(
      surveyTrail.output?.safeParse({
        matches: [
          { detail: deriveTrailDetail(helloTrail), kind: 'trail' },
          {
            detail: {
              description: null,
              health: 'none',
              id: 'db.main',
              kind: 'resource',
              lifetime: 'singleton',
              usedBy: ['hello'],
            },
            kind: 'resource',
          },
          {
            detail: deriveSignalDetail(signalApp, 'hello.greeted'),
            kind: 'signal',
          },
        ],
        mode: 'lookup',
      }).success
    ).toBe(true);
    expect(
      surveyBriefTrail.output?.safeParse(deriveBriefReport(app)).success
    ).toBe(true);
    expect(
      surveySurfacesTrail.output?.safeParse(deriveShippedSurfaceInventory(app))
        .success
    ).toBe(true);
    expect(
      surveyDiffTrail.output?.safeParse({
        against: 'saved',
        breaking: [],
        hasBreaking: false,
        info: [],
        mode: 'diff',
        warnings: [],
      }).success
    ).toBe(true);
    expect(
      surveyDiffTrail.output?.safeParse({
        against: 'saved',
        breaking: [],
        hasBreaking: false,
        info: [],
        mode: 'diff',
        warnings: [],
      }).success
    ).toBe(true);
    expect(
      compileTrail.output?.safeParse({
        hash: 'a'.repeat(64),
        lockPath: 'trails.lock',
        project: {
          appId: 'survey-fixture',
          appRoot: '.',
          artifactPath: 'trails.lock',
          completeness: 'complete',
          configuredAppIds: [],
          modulePath: './src/app.ts',
          moduleSource: 'module',
          projectRoot: '.',
          selectedExtent: 'standalone-app',
          selectionProvenance: 'root-dir',
        },
        snapshot: {
          createdAt: new Date(0).toISOString(),
          gitDirty: false,
          id: 'snapshot-1',
          resourceCount: 1,
          signalCount: 0,
          trailCount: 2,
        },
      }).success
    ).toBe(true);
    expect(
      surveyTrailDetailTrail.output?.safeParse(deriveTrailDetail(helloTrail))
        .success
    ).toBe(true);
    expect(
      surveyResourceTrail.output?.safeParse({
        description: null,
        health: 'none',
        id: 'db.main',
        kind: 'resource',
        lifetime: 'singleton',
        usedBy: ['hello'],
      }).success
    ).toBe(true);
    expect(
      surveySignalTrail.output?.safeParse(
        deriveSignalDetail(signalApp, 'hello.greeted')
      ).success
    ).toBe(true);
  });
});
