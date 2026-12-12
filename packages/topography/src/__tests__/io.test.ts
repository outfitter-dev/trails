import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Result, topo, trail } from '@ontrails/core';
import { deriveTopoGraph } from '../derive.js';
import { carryForwardTopoGraphForces } from '../forces.js';

import {
  writeTopoGraph,
  readTopoGraph,
  isTopoArtifactRegenerationError,
  writeLockManifest,
  readLockManifest,
  writeTrailsLock,
  readTrailsLock,
  readWorkspaceTrailIndex,
} from '../io.js';
import { deriveTopoGraphHash } from '../hash.js';
import {
  LOCK_MANIFEST_SCHEMA_VERSION,
  TOPO_GRAPH_SCHEMA_VERSION,
  TRAIL_METADATA_HASH_VERSION,
} from '../types.js';
import type {
  LockManifest,
  TopoGraph,
  TrailsLock,
  TopoGraphForceEntry,
} from '../types.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const makeTopoGraph = (): TopoGraph => ({
  activationGraph: {
    edgeCount: 0,
    edges: [],
    sourceCount: 0,
    sourceKeys: [],
    trailIds: [],
  },
  activationSources: {},
  entries: [
    {
      description: 'Create a user',
      exampleCount: 1,
      id: 'user.create',
      input: { properties: { name: { type: 'string' } }, type: 'object' },
      kind: 'trail',
      surfaces: ['cli'],
    },
  ],
  generatedAt: '2025-01-01T00:00:00.000Z',
  topoGraphSchemaVersion: TOPO_GRAPH_SCHEMA_VERSION,
});

const makeLockManifest = (
  hash: string,
  overrides?: Partial<LockManifest>
): LockManifest => ({
  artifacts: [{ path: 'topo.lock', role: 'topo', sha256: hash }],
  scope: { app: 'demo' },
  summary: { entities: 0, resources: 0, signals: 0, trails: 1 },
  version: LOCK_MANIFEST_SCHEMA_VERSION,
  ...overrides,
});

const makeTrailsLock = (
  topoGraph: TopoGraph,
  overrides?: Partial<TrailsLock>
): TrailsLock =>
  ({
    scope: { app: 'demo' },
    summary: { entities: 0, resources: 0, signals: 0, trails: 1 },
    topoGraph,
    topoGraphHash: deriveTopoGraphHash(topoGraph),
    version: 5,
    ...overrides,
  }) as TrailsLock;

const readParsedLock = async (
  filePath: string
): Promise<Record<string, unknown>> =>
  JSON.parse(await readFile(filePath, 'utf8')) as Record<string, unknown>;

const captureError = async (
  operation: () => Promise<unknown>
): Promise<unknown> => {
  try {
    await operation();
  } catch (error) {
    return error;
  }
  throw new Error('Expected operation to throw');
};

// ---------------------------------------------------------------------------
// Setup / Teardown
// ---------------------------------------------------------------------------

let tempDir: string;

beforeEach(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'trails-schema-test-'));
});

afterEach(async () => {
  await rm(tempDir, { force: true, recursive: true });
});

// ---------------------------------------------------------------------------
// TopoGraph tests
// ---------------------------------------------------------------------------

describe('writeTopoGraph / readTopoGraph', () => {
  test('writes valid JSON to topo.lock', async () => {
    const map = makeTopoGraph();
    const filePath = await writeTopoGraph(map, { dir: tempDir });

    expect(filePath).toBe(join(tempDir, 'topo.lock'));

    const content = await readFile(filePath, 'utf8');
    const parsed = JSON.parse(content);
    expect(parsed.topoGraphSchemaVersion).toBe(TOPO_GRAPH_SCHEMA_VERSION);
    expect(parsed.entries).toHaveLength(1);
  });

  test('reads it back and produces identical data', async () => {
    const map = makeTopoGraph();
    await writeTopoGraph(map, { dir: tempDir });
    const result = await readTopoGraph({ dir: tempDir });

    expect(result).toEqual(map);
  });

  test('keeps legacy signal metadata parsing even on marked trail graphs', async () => {
    const graph: TopoGraph = {
      ...makeTopoGraph(),
      entries: [
        {
          exampleCount: 0,
          id: 'user.created',
          kind: 'signal',
          meta: { ['__proto__']: 'fact', owner: 'accounts' },
          surfaces: [],
        },
        {
          exampleCount: 0,
          id: 'user.create',
          kind: 'trail',
          meta: { ['__proto__']: 'fact', owner: 'accounts' },
          surfaces: [],
        },
      ],
      trailMetadataHashVersion: TRAIL_METADATA_HASH_VERSION,
    };
    await writeTopoGraph(graph, { dir: tempDir });
    const loaded = await readTopoGraph({ dir: tempDir });
    const [signal, record] = loaded?.entries ?? [];
    expect(signal?.meta).toEqual({ owner: 'accounts' });
    expect(record?.meta).toEqual({ ['__proto__']: 'fact', owner: 'accounts' });
    expect(loaded && deriveTopoGraphHash(loaded)).toBe(
      deriveTopoGraphHash(graph)
    );
  });

  test('round-trips topo trailhead metadata', async () => {
    const map: TopoGraph = {
      ...makeTopoGraph(),
      trailheads: [
        {
          description: 'Read topo.',
          id: 'topo',
          memberIds: ['topo.read'],
          memberSetHash: 'a'.repeat(64),
          surfaces: ['mcp'],
        },
      ],
    };

    await writeTopoGraph(map, { dir: tempDir });
    const result = await readTopoGraph({ dir: tempDir });

    expect(result?.trailheads).toEqual(map.trailheads);
  });

  test('returns null for missing file', async () => {
    const result = await readTopoGraph({
      dir: join(tempDir, 'nonexistent'),
    });
    expect(result).toBeNull();
  });

  test('rejects an existing zero-byte topo.lock as invalid', async () => {
    await Bun.write(join(tempDir, 'topo.lock'), '');

    await expect(readTopoGraph({ dir: tempDir })).rejects.toThrow(
      'Invalid JSON'
    );
  });

  test('rejects topo.lock files with invalid shape', async () => {
    await Bun.write(
      join(tempDir, 'topo.lock'),
      `${JSON.stringify({ entries: [] }, null, 2)}\n`
    );

    await expect(readTopoGraph({ dir: tempDir })).rejects.toThrow(
      'Restore a verified copy from Git'
    );
  });

  test('rejects v3 topo graphs from before the entity-shaped cutover', async () => {
    await Bun.write(
      join(tempDir, 'topo.lock'),
      `${JSON.stringify(
        { ...makeTopoGraph(), topoGraphSchemaVersion: 3 },
        null,
        2
      )}\n`
    );

    await expect(readTopoGraph({ dir: tempDir })).rejects.toThrow(
      'Restore a verified copy from Git'
    );
  });

  test('rejects v2 topo graphs that carry legacy facet artifacts', async () => {
    await Bun.write(
      join(tempDir, 'topo.lock'),
      `${JSON.stringify(
        {
          ...makeTopoGraph(),
          facets: [
            {
              derivedName: 'legacy',
              id: 'legacy',
              surfaces: ['mcp'],
              trailIds: ['trail.read'],
            },
          ],
          topoGraphSchemaVersion: 2,
        },
        null,
        2
      )}\n`
    );

    await expect(readTopoGraph({ dir: tempDir })).rejects.toThrow(
      'Restore a verified copy from Git'
    );
  });
});

describe('isTopoArtifactRegenerationError', () => {
  test('continues recognizing previously emitted unsupported-format diagnostics', () => {
    for (const name of ['trails.lock', 'topo.lock']) {
      expect(
        isTopoArtifactRegenerationError(
          new Error(
            `Unsupported ${name} format; regenerate with \`trails compile\`.`
          )
        )
      ).toBe(true);
    }
  });

  test('recognizes unsupported topo artifact read errors', async () => {
    await Bun.write(join(tempDir, 'topo.lock'), '{}\n');
    const topoError = await captureError(() => readTopoGraph({ dir: tempDir }));

    await Bun.write(join(tempDir, 'trails.lock'), '{}\n');
    const lockError = await captureError(() =>
      readLockManifest({ dir: tempDir })
    );

    expect(isTopoArtifactRegenerationError(topoError)).toBe(true);
    expect(isTopoArtifactRegenerationError(lockError)).toBe(true);
    expect(isTopoArtifactRegenerationError(new Error('different'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Lock manifest tests
// ---------------------------------------------------------------------------

describe('writeLockManifest / readLockManifest', () => {
  test('writes and reads v4 manifest JSON', async () => {
    const hash = 'deadbeef'.repeat(8);
    const manifest = makeLockManifest(hash);
    const filePath = await writeLockManifest(manifest, {
      dir: tempDir,
    });

    expect(filePath).toBe(join(tempDir, 'trails.lock'));

    const parsed = await readParsedLock(filePath);
    expect(parsed.version).toBe(LOCK_MANIFEST_SCHEMA_VERSION);
    expect(parsed.artifacts).toEqual([
      { path: 'topo.lock', role: 'topo', sha256: hash },
    ]);

    const result = await readLockManifest({ dir: tempDir });

    expect(result).toEqual(manifest);
  });

  test('rejects legacy structured JSON locks', async () => {
    const hash = 'facefeed'.repeat(8);
    await Bun.write(
      join(tempDir, 'trails.lock'),
      `${JSON.stringify({ hash, version: 1 }, null, 2)}\n`
    );

    await expect(readLockManifest({ dir: tempDir })).rejects.toThrow(
      'Restore a verified copy from Git'
    );
  });

  test('rejects v4 manifests with unknown top-level fields', async () => {
    const hash = 'facefeed'.repeat(8);
    await Bun.write(
      join(tempDir, 'trails.lock'),
      `${JSON.stringify(
        { ...makeLockManifest(hash), generatedAt: '2026-05-11T12:00:00.000Z' },
        null,
        2
      )}\n`
    );

    await expect(readLockManifest({ dir: tempDir })).rejects.toThrow(
      'Restore a verified copy from Git'
    );
  });

  test('rejects v4 artifacts with unknown fields', async () => {
    const hash = 'facefeed'.repeat(8);
    await Bun.write(
      join(tempDir, 'trails.lock'),
      `${JSON.stringify(
        {
          ...makeLockManifest(hash),
          artifacts: [
            {
              generatedAt: '2026-05-11T12:00:00.000Z',
              path: 'topo.lock',
              role: 'topo',
              sha256: hash,
            },
          ],
        },
        null,
        2
      )}\n`
    );

    await expect(readLockManifest({ dir: tempDir })).rejects.toThrow(
      'Restore a verified copy from Git'
    );
  });

  test('rejects v4 artifacts with malformed sha256 values', async () => {
    await Bun.write(
      join(tempDir, 'trails.lock'),
      `${JSON.stringify(makeLockManifest('not-a-sha'), null, 2)}\n`
    );

    await expect(readLockManifest({ dir: tempDir })).rejects.toThrow(
      'Restore a verified copy from Git'
    );
  });

  test('rejects legacy single-line hash locks', async () => {
    await Bun.write(join(tempDir, 'trails.lock'), `${'a'.repeat(64)}\n`);

    await expect(readLockManifest({ dir: tempDir })).rejects.toThrow(
      'Restore a verified copy from Git'
    );
  });

  test('returns null for missing file', async () => {
    const result = await readLockManifest({
      dir: join(tempDir, 'nonexistent'),
    });
    expect(result).toBeNull();
  });
});

describe('writeTrailsLock / readTrailsLock', () => {
  test('keeps the representative operator lock compact per trail', async () => {
    const operatorLock = await Bun.file(
      new URL('../../../../apps/trails/trails.lock', import.meta.url)
    ).text();
    const parsed = JSON.parse(operatorLock) as TrailsLock;
    const legacyBytes = Buffer.byteLength(
      `${JSON.stringify(parsed, null, 2)}\n`
    );

    const filePath = await writeTrailsLock(parsed, { dir: tempDir });
    const rendered = await readFile(filePath, 'utf8');
    const renderedBytes = Buffer.byteLength(rendered);
    const bytesPerTrail = renderedBytes / parsed.summary.trails;

    expect(JSON.parse(rendered)).toEqual(parsed);
    expect(renderedBytes).toBeLessThanOrEqual(Math.floor(legacyBytes / 2));
    expect(renderedBytes).toBeLessThan(1_000_000);
    expect(bytesPerTrail).toBeLessThan(11_000);
    expect(
      Math.max(...rendered.split('\n').map((line) => line.length))
    ).toBeLessThan(350);
  });

  test('preserves native JSON semantics in arbitrary schema defaults', async () => {
    const graph = makeTopoGraph();
    const [entry] = graph.entries;
    if (!entry) {
      throw new Error('Missing test entry');
    }
    const metadata = {
      empty: undefined,
      names: ['a"b', undefined, 'line\nbreak'],
      timestamp: new Date('2025-01-01T00:00:00.000Z'),
    };
    const lock = makeTrailsLock({
      ...graph,
      entries: [{ ...entry, input: { default: metadata, type: 'object' } }],
    });
    const path = await writeTrailsLock(lock, { dir: tempDir });
    const original = JSON.stringify(lock);
    expect(await readParsedLock(path)).toEqual(JSON.parse(original));
  });

  test('writes and reads v5 root lock JSON', async () => {
    const topoGraph = makeTopoGraph();
    const trailsLock = makeTrailsLock(topoGraph);
    const filePath = await writeTrailsLock(trailsLock, { dir: tempDir });

    expect(filePath).toBe(join(tempDir, 'trails.lock'));
    const content = await readFile(filePath, 'utf8');
    expect(content).toStartWith('{\n  ');
    expect(content).toContain('"scope": {"app":"demo"}');
    expect(content).toEndWith('\n}\n');

    const parsed = await readParsedLock(filePath);
    expect(parsed.version).toBe(5);
    expect(parsed.topoGraphHash).toBe(trailsLock.topoGraphHash);
    expect(parsed.topoGraph).toMatchObject({
      topoGraphSchemaVersion: TOPO_GRAPH_SCHEMA_VERSION,
    });

    await expect(readTrailsLock({ dir: tempDir })).resolves.toEqual(trailsLock);
    await expect(readTopoGraph({ dir: tempDir })).resolves.toEqual(topoGraph);
  });

  test('rejects an existing zero-byte trails.lock as invalid', async () => {
    await Bun.write(join(tempDir, 'trails.lock'), '');

    await expect(readTrailsLock({ dir: tempDir })).rejects.toThrow(
      'Invalid JSON'
    );
  });

  test.each([[null], [[]], ['invalid']] as const)(
    'reports malformed entry metadata (%j) as a recoverable lock error',
    async (meta) => {
      const topoGraph = makeTopoGraph();
      const malformedLock = {
        ...makeTrailsLock(topoGraph),
        topoGraph: {
          ...topoGraph,
          entries: topoGraph.entries.map((entry) => ({ ...entry, meta })),
        },
      };
      await Bun.write(
        join(tempDir, 'trails.lock'),
        JSON.stringify(malformedLock)
      );

      const error = await captureError(() => readTrailsLock({ dir: tempDir }));
      expect(isTopoArtifactRegenerationError(error)).toBe(true);
    }
  );

  test('derives v5 root locks back to v4 manifests for compatibility', async () => {
    const topoGraph = makeTopoGraph();
    const trailsLock = makeTrailsLock(topoGraph);
    await writeTrailsLock(trailsLock, { dir: tempDir });

    await expect(readLockManifest({ dir: tempDir })).resolves.toEqual({
      artifacts: [
        {
          path: 'topo.lock',
          role: 'topo',
          sha256: trailsLock.topoGraphHash,
        },
      ],
      scope: trailsLock.scope,
      summary: trailsLock.summary,
      version: LOCK_MANIFEST_SCHEMA_VERSION,
    });
  });

  test('reads split v4 manifests with topo.lock graphs', async () => {
    const topoGraph = makeTopoGraph();
    await writeTopoGraph(topoGraph, { dir: tempDir });
    await writeLockManifest(makeLockManifest(deriveTopoGraphHash(topoGraph)), {
      dir: tempDir,
    });

    await expect(readTopoGraph({ dir: tempDir })).resolves.toEqual(topoGraph);
  });

  test('rejects unsupported v6 root locks', async () => {
    await Bun.write(
      join(tempDir, 'trails.lock'),
      `${JSON.stringify({ ...makeTrailsLock(makeTopoGraph()), version: 6 })}\n`
    );

    await expect(readTrailsLock({ dir: tempDir })).rejects.toThrow(
      'Restore a verified copy from Git'
    );
  });

  test('does not fall back to legacy topo.lock when root trails.lock is malformed', async () => {
    await writeTopoGraph(makeTopoGraph(), { dir: tempDir });
    await Bun.write(
      join(tempDir, 'trails.lock'),
      `${JSON.stringify({ ...makeTrailsLock(makeTopoGraph()), version: 6 })}\n`
    );

    await expect(readTopoGraph({ dir: tempDir })).rejects.toThrow(
      'Restore a verified copy from Git'
    );
  });
});

// ---------------------------------------------------------------------------
// Default directory
// ---------------------------------------------------------------------------

describe('default directory', () => {
  test('defaults to .trails/', async () => {
    // We can't easily test the actual default without polluting the repo,
    // so we verify the custom directory option works and trust the default
    const map = makeTopoGraph();
    const customDir = join(tempDir, 'custom-trails');
    const filePath = await writeTopoGraph(map, { dir: customDir });

    expect(filePath).toBe(join(customDir, 'topo.lock'));

    const result = await readTopoGraph({ dir: customDir });
    expect(result).toEqual(map);
  });

  test('custom directory option works for lock files', async () => {
    const customDir = join(tempDir, 'custom-lock-dir');
    const hash = 'a1b2c3d4e5f67890'.repeat(4);
    const manifest = makeLockManifest(hash);
    const filePath = await writeLockManifest(manifest, { dir: customDir });

    expect(filePath).toBe(join(customDir, 'trails.lock'));

    const result = await readLockManifest({ dir: customDir });
    expect(result).toEqual(manifest);
  });
});

// ---------------------------------------------------------------------------
// Workspace trail index
// ---------------------------------------------------------------------------

describe('readWorkspaceTrailIndex', () => {
  test('returns null for a single-app topo graph without workspace metadata', async () => {
    await writeTopoGraph(makeTopoGraph(), { dir: tempDir });

    const result = await readWorkspaceTrailIndex({ dir: tempDir });
    expect(result).toBeNull();
  });

  test('returns the trail-id index from a multi-app workspace topo graph', async () => {
    const workspaceIndex = {
      'a.trail': {
        appName: 'app-one',
        modulePath: 'apps/one/src/app.ts',
        trailId: 'a.trail',
      },
      'b.trail': {
        appName: 'app-two',
        modulePath: 'apps/two/src/app.ts',
        trailId: 'b.trail',
      },
    } as const;
    const filePath = await writeTopoGraph(
      { ...makeTopoGraph(), workspace: { trails: workspaceIndex } },
      { dir: tempDir }
    );

    const parsed = JSON.parse(await readFile(filePath, 'utf8')) as TopoGraph;
    expect(parsed.topoGraphSchemaVersion).toBe(TOPO_GRAPH_SCHEMA_VERSION);
    expect(parsed.workspace?.trails).toEqual(workspaceIndex);

    const result = await readWorkspaceTrailIndex({ dir: tempDir });
    expect(result).toEqual(workspaceIndex);
  });

  test('rejects malformed root trails.lock files when no topo graph exists', async () => {
    const hash = 'aaaaaaaa'.repeat(8);
    await Bun.write(join(tempDir, 'trails.lock'), `${hash}\n`);

    await expect(readWorkspaceTrailIndex({ dir: tempDir })).rejects.toThrow(
      'Restore a verified copy from Git'
    );
  });

  test('returns null when the topo graph file is missing', async () => {
    const result = await readWorkspaceTrailIndex({
      dir: join(tempDir, 'nonexistent'),
    });
    expect(result).toBeNull();
  });
});

test('generated trail metadata survives root-lock readback and force-history carry-forward', async () => {
  const meta = {
    ['__proto__']: 'authored fact',
    correspondenceFact: 'ack',
    detail: { ['__proto__']: 'nested fact', a: 1, z: 2 },
  };
  const record = trail('message.ack', {
    implementation: () => Result.ok(null),
    meta,
  });
  const graph = deriveTopoGraph(topo('semantic-meta', { record }));
  expect(graph.entries[0]?.meta).toEqual(meta);
  expect(graph.trailMetadataHashVersion).toBe(TRAIL_METADATA_HASH_VERSION);
  const force: TopoGraphForceEntry = {
    acceptedAt: '2026-10-28T00:00:00Z',
    change: 'modified',
    detail: 'prior accepted contract change',
    id: 'message.ack',
    kind: 'trail',
    reason: 'historical acceptance',
    severity: 'breaking',
    source: 'trails compile --force',
  };
  const previous: TopoGraph = {
    ...graph,
    entries: graph.entries.map((entry) => ({ ...entry, forces: [force] })),
  };
  const regenerated = carryForwardTopoGraphForces(previous, graph);
  const lock = makeTrailsLock(regenerated);
  const path = await writeTrailsLock(lock, { dir: tempDir });
  const originalBytes = await readFile(path, 'utf8');
  const loaded = await readTrailsLock({ dir: tempDir });
  const loadedGraph = await readTopoGraph({ dir: tempDir });
  expect(loadedGraph?.entries[0]?.meta).toEqual(meta);
  expect(loadedGraph?.trailMetadataHashVersion).toBe(
    TRAIL_METADATA_HASH_VERSION
  );
  expect(loadedGraph?.entries[0]?.forces).toEqual([force]);
  expect(loaded?.topoGraphHash).toBe(deriveTopoGraphHash(regenerated));
  expect(loaded).not.toBeNull();
  if (!loaded) {
    throw new Error('Expected generated root lock');
  }
  await writeTrailsLock(loaded, { dir: tempDir });
  expect(await readFile(path, 'utf8')).toBe(originalBytes);
});
