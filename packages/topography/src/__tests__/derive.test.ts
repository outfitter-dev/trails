import { describe, test, expect } from 'bun:test';

import {
  AUTH_LOGIN_META_KEY,
  ConflictError,
  DETOUR_MAX_ATTEMPTS_CAP,
  ValidationError,
  entity,
  signal,
  resource,
  Result,
  schedule,
  surfaceOverlay,
  topo,
  trail,
  webhook,
} from '@ontrails/core';
import type { Layer, Topo, TopoDiagnostic } from '@ontrails/core';
import { z } from 'zod';

import { deriveTopoGraph } from '../derive.js';
import {
  deriveTopoGraphScopesSupported,
  deriveTrailChallengeScopes,
} from '../permit.js';
import { TOPO_GRAPH_SCHEMA_VERSION, topoGraphSchema } from '../types.js';
import { resolveTopoGraphVersionReference } from '../versioning.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const topoFrom = (...modules: Record<string, unknown>[]): Topo =>
  topo('test-app', ...modules);

const noop = () => Result.ok(null as unknown);
const dbResource = resource('db.main', {
  create: () => Result.ok({ source: 'factory' }),
  description: 'Primary database',
  health: () => Result.ok({ ok: true }),
});

const passThroughLayer = (name: string, input?: Layer['input']): Layer => ({
  ...(input === undefined ? {} : { input }),
  name,
  wrap: (_trail, implementation) => implementation,
});
const userEntity = entity(
  'user',
  {
    id: z.string().uuid(),
    name: z.string(),
  },
  { identity: 'id' }
);
const gistEntity = entity(
  'gist',
  {
    id: z.string().uuid(),
    ownerId: userEntity.id(),
    title: z.string(),
  },
  { identity: 'id' }
);

const getFirstEntry = (map: ReturnType<typeof deriveTopoGraph>) => {
  const [entry] = map.entries;
  expect(entry).toBeDefined();
  if (!entry) {
    throw new Error('Expected topo graph entry');
  }
  return entry;
};

const expectSchemaProperties = (
  schema: unknown,
  properties: Record<string, unknown>
) => {
  expect(schema).toEqual(
    expect.objectContaining({
      properties: expect.objectContaining(properties),
      type: 'object',
    })
  );
};

const expectTopoGraphTopoDiagnostic = (tp: Topo, rule: string) => {
  try {
    deriveTopoGraph(tp);
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    const issues = (error as ValidationError).context?.['issues'] as
      | readonly TopoDiagnostic[]
      | undefined;
    expect(issues).toContainEqual(expect.objectContaining({ rule }));
    return;
  }

  throw new Error(`Expected deriveTopoGraph to reject with ${rule}`);
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('deriveTopoGraph', () => {
  test('preserves tui allowedSurfaces through schema roundtrip', () => {
    const dashboard = trail('dashboard.read', {
      allowedSurfaces: ['tui'],
      implementation: noop,
      input: z.object({}),
    });
    const graph = deriveTopoGraph(topoFrom({ dashboard }));
    const roundtripped = topoGraphSchema.parse(structuredClone(graph));

    expect(roundtripped.entries[0]?.allowedSurfaces).toEqual(['tui']);
  });

  describe('entries', () => {
    test('produces entries for all trails in the topo', () => {
      const a = trail('a.create', {
        implementation: noop,
        input: z.object({ name: z.string() }),
      });
      const b = trail('b.list', {
        implementation: noop,
        input: z.object({}),
      });
      const tp = topoFrom({ a, b });
      const map = deriveTopoGraph(tp);

      expect(map.entries).toHaveLength(2);
      expect(map.entries.map((e) => e.id)).toEqual(['a.create', 'b.list']);
    });

    test('entries are sorted alphabetically by id', () => {
      const z2 = trail('z.trail', {
        implementation: noop,
        input: z.object({}),
      });
      const a2 = trail('a.trail', {
        implementation: noop,
        input: z.object({}),
      });
      const m2 = trail('m.trail', {
        implementation: noop,
        input: z.object({}),
      });
      const tp = topoFrom({ a2, m2, z2 });
      const map = deriveTopoGraph(tp);

      expect(map.entries.map((e) => e.id)).toEqual([
        'a.trail',
        'm.trail',
        'z.trail',
      ]);
    });

    test('trail with input/output schemas produces valid JSON Schema entries', () => {
      const t = trail('entity.create', {
        implementation: noop,
        input: z.object({ age: z.number(), name: z.string() }),
        output: z.object({ id: z.string(), name: z.string() }),
        resources: [dbResource],
      });
      const map = deriveTopoGraph(topoFrom({ dbResource, t }));
      const entry = map.entries.find(
        (candidate) => candidate.id === 'entity.create'
      );

      expect(entry).toBeDefined();
      expect(entry.input).toBeDefined();
      expect(entry.output).toBeDefined();
      expect(entry.cli?.path).toEqual(['entity', 'create']);
      expectSchemaProperties(entry.input, {
        age: { type: 'number' },
        name: { type: 'string' },
      });
      expectSchemaProperties(entry.output, {
        id: { type: 'string' },
        name: { type: 'string' },
      });
      expect(entry.resources).toEqual(['db.main']);
    });

    test('trail-owned CLI derivation metadata is serialized with route facts', () => {
      const t = trail('wayfind.search', {
        cli: {
          aliases: ['find', ['wf', 'search']],
        },
        implementation: noop,
        input: z.object({ query: z.string() }),
        output: z.array(z.string()),
      });
      const entry = getFirstEntry(deriveTopoGraph(topoFrom({ t })));

      expect(entry.cli).toEqual({
        path: ['wayfind', 'search'],
        routes: [
          {
            kind: 'canonical',
            path: ['wayfind', 'search'],
            source: 'derived',
            target: 'wayfind.search',
          },
          {
            kind: 'alias',
            path: ['wayfind', 'find'],
            source: 'trail',
            target: 'wayfind.search',
          },
          {
            kind: 'alias',
            path: ['wf', 'search'],
            source: 'trail',
            target: 'wayfind.search',
          },
        ],
      });
    });

    test('surface overlay cli bindings are serialized as surface-owned alias routes', () => {
      const t = trail('wayfind.search', {
        cli: {
          aliases: ['find'],
        },
        implementation: noop,
        input: z.object({ query: z.string() }),
        output: z.array(z.string()),
      });
      const entry = getFirstEntry(
        deriveTopoGraph(topoFrom({ t }), {
          overlays: [
            surfaceOverlay({ cli: { 'wf.search': 'wayfind.search' } }),
          ],
        })
      );

      expect(entry.cli?.routes).toEqual([
        {
          kind: 'canonical',
          path: ['wayfind', 'search'],
          source: 'derived',
          target: 'wayfind.search',
        },
        {
          kind: 'alias',
          path: ['wayfind', 'find'],
          source: 'trail',
          target: 'wayfind.search',
        },
        {
          kind: 'alias',
          path: ['wf', 'search'],
          source: 'surface',
          target: 'wayfind.search',
        },
      ]);
    });

    test('surface overlay cli group bindings serialize member routes with group-prefixed paths', () => {
      const search = trail('wayfind.search', {
        implementation: noop,
        input: z.object({ query: z.string() }),
        output: z.array(z.string()),
      });
      const impact = trail('wayfind.impact', {
        implementation: noop,
        input: z.object({ id: z.string() }),
        output: z.array(z.string()),
      });
      const graph = deriveTopoGraph(topoFrom({ impact, search }), {
        overlays: [surfaceOverlay({ cli: { wf: ['wayfind.*'] } })],
      });
      const searchEntry = graph.entries.find(
        (entry) => entry.id === 'wayfind.search'
      );

      expect(searchEntry?.cli?.routes).toEqual([
        {
          kind: 'canonical',
          path: ['wayfind', 'search'],
          source: 'derived',
          target: 'wayfind.search',
        },
        {
          kind: 'alias',
          path: ['wf', 'wayfind', 'search'],
          source: 'surface',
          target: 'wayfind.search',
        },
      ]);
    });

    test('records derived auth CLI shortcuts by default and omits them when opted out or absent meta', () => {
      const login = trail('auth.login', {
        allowedSurfaces: ['cli'],
        implementation: noop,
        input: z.object({}),
        meta: { [AUTH_LOGIN_META_KEY]: { clientId: 'native' } },
        output: z.object({ ok: z.boolean() }),
      });
      const logout = trail('auth.logout', {
        allowedSurfaces: ['cli'],
        implementation: noop,
        input: z.object({}),
        meta: { [AUTH_LOGIN_META_KEY]: { clientId: 'native' } },
        output: z.object({ ok: z.boolean() }),
      });
      const app = topoFrom({ login, logout });

      const defaultGraph = deriveTopoGraph(app);
      expect(
        defaultGraph.entries.find((e) => e.id === 'auth.login')?.cli?.routes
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
      expect(
        defaultGraph.entries.find((e) => e.id === 'auth.logout')?.cli?.routes
      ).toContainEqual({
        kind: 'alias',
        path: ['logout'],
        source: 'derived',
        target: 'auth.logout',
      });

      const optedOutViaOverlay = deriveTopoGraph(app, {
        overlays: [surfaceOverlay({ cliShortcuts: false })],
      });
      expect(
        optedOutViaOverlay.entries.find((e) => e.id === 'auth.login')?.cli
          ?.routes
      ).toEqual([
        {
          kind: 'canonical',
          path: ['auth', 'login'],
          source: 'derived',
          target: 'auth.login',
        },
      ]);

      const optedOutViaOption = deriveTopoGraph(app, {
        cliShortcuts: false,
      });
      expect(
        optedOutViaOption.entries.find((e) => e.id === 'auth.logout')?.cli
          ?.routes
      ).toEqual([
        {
          kind: 'canonical',
          path: ['auth', 'logout'],
          source: 'derived',
          target: 'auth.logout',
        },
      ]);

      const manual = trail('auth.login', {
        allowedSurfaces: ['cli'],
        implementation: noop,
        input: z.object({}),
        output: z.object({ ok: z.boolean() }),
      });
      expect(
        deriveTopoGraph(topoFrom({ manual })).entries.find(
          (e) => e.id === 'auth.login'
        )?.cli?.routes
      ).toEqual([
        {
          kind: 'canonical',
          path: ['auth', 'login'],
          source: 'derived',
          target: 'auth.login',
        },
      ]);
    });

    test('rejects surface overlay cli bindings that resolve to no trails', () => {
      const t = trail('wayfind.search', {
        implementation: noop,
        input: z.object({ query: z.string() }),
        output: z.array(z.string()),
      });

      expect(() =>
        deriveTopoGraph(topoFrom({ t }), {
          overlays: [surfaceOverlay({ cli: { 'wf.search': 'wayfind.serch' } })],
        })
      ).toThrow(ValidationError);
    });

    test('embeds serializable library derivation facts in the topo graph', () => {
      const created = signal('widget.created', {
        payload: z.object({ id: z.string() }),
      });
      const read = trail('widget.read', {
        description: 'Read a widget.',
        implementation: noop,
        input: z.object({ id: z.string() }),
        intent: 'read',
        output: z.object({ id: z.string(), name: z.string() }),
        resources: [dbResource],
        version: 2,
      });
      const internal = trail('widget.internal', {
        implementation: noop,
        input: z.object({}),
        output: z.object({ ok: z.boolean() }),
        visibility: 'internal',
      });
      const activated = trail('widget.onCreated', {
        implementation: noop,
        input: z.object({}),
        on: [created],
        output: z.object({ ok: z.boolean() }),
      });

      const map = deriveTopoGraph(
        topoFrom({ activated, created, dbResource, internal, read })
      );

      const readExport = map.library?.exports.find(
        (entry) => entry.trailId === 'widget.read'
      );
      expect(map.library?.app).toBe('test-app');
      expect(map.library?.collisions).toEqual([]);
      expect(readExport).toBeDefined();
      expect(readExport).toMatchObject({
        description: 'Read a widget.',
        exportName: 'widgetRead',
        intent: 'read',
        nameSource: 'derived',
        resources: ['db.main'],
        trailId: 'widget.read',
        version: 2,
      });
      expect(readExport?.input).toMatchObject({
        properties: { id: { type: 'string' } },
        type: 'object',
      });
      expect(readExport?.output).toMatchObject({
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
        },
        type: 'object',
      });
      expect(map.library?.excluded).toEqual([
        { reason: 'internal', trailId: 'widget.internal' },
        { reason: 'activation', trailId: 'widget.onCreated' },
      ]);
    });

    test('trail entries include topo and trail layer attachments', () => {
      const topoLayer = passThroughLayer(
        'topo.auth',
        z.object({ token: z.string() })
      );
      const trailLayer = passThroughLayer(
        'trail.retry',
        z.object({ attempts: z.number().int() })
      );
      const t = trail('entity.layered', {
        implementation: noop,
        input: z.object({}),
        layers: [trailLayer],
      });
      const map = deriveTopoGraph(
        topo('layered-app', { t }, { layers: [topoLayer] })
      );
      const entry = map.entries.find(
        (candidate) => candidate.id === 'entity.layered'
      );

      expect(entry?.layers).toEqual([
        expect.objectContaining({
          input: expect.objectContaining({
            properties: expect.objectContaining({
              token: { type: 'string' },
            }),
            type: 'object',
          }),
          name: 'topo.auth',
          scope: 'topo',
        }),
        expect.objectContaining({
          input: expect.objectContaining({
            properties: expect.objectContaining({
              attempts: { type: 'number' },
            }),
            type: 'object',
          }),
          name: 'trail.retry',
          scope: 'trail',
        }),
      ]);
    });

    test('trail entries include declared entities when present', () => {
      const t = trail('gist.create', {
        entities: [gistEntity, userEntity],
        implementation: noop,
        input: z.object({}),
      });
      const entry = deriveTopoGraph(topoFrom({ t })).entries.find(
        (candidate) => candidate.id === 'gist.create'
      );

      expect(entry?.entities).toEqual(['gist', 'user']);
    });

    test('trail without output schema has output undefined', () => {
      const t = trail('fire.forget', {
        implementation: noop,
        input: z.object({ msg: z.string() }),
      });
      const tp = topoFrom({ t });
      const map = deriveTopoGraph(tp);

      expect(map.entries[0]?.output).toBeUndefined();
    });

    test('versioned trail entries derive historical contracts and support', () => {
      const audit = trail('audit.log', {
        implementation: noop,
        input: z.object({ id: z.string() }),
        output: z.object({ ok: z.boolean() }),
      });
      const versioned = trail('invite.create', {
        implementation: noop,
        input: z.object({ email: z.string(), notify: z.boolean() }),
        output: z.object({ inviteId: z.string(), status: z.string() }),
        version: 3,
        versions: {
          1: {
            composes: [audit],
            detours: [
              {
                maxAttempts: 100,
                on: ConflictError,
                /* oxlint-disable-next-line require-await -- test stub, no real async work */
                recover: async () => Result.ok({ legacyId: 'i_1' }),
              },
            ],
            implementation: noop,
            input: z.object({ email: z.string() }),
            output: z.object({ legacyId: z.string() }),
            resources: [dbResource],
            status: {
              reason: 'No supported callers remain.',
              state: 'archived',
            },
          },
          2: {
            examples: [
              {
                expected: { inviteId: 'i_2' },
                input: { email: 'ada@example.test' },
                name: 'Deprecated invite',
              },
            ],
            input: z.object({ email: z.string() }),
            output: z.object({ inviteId: z.string() }),
            status: { state: 'deprecated', successor: 3 },
            transpose: {
              input: ({ input }) => ({ ...input, notify: true }),
              output: ({ output }) => ({ inviteId: output.inviteId }),
            },
          },
        },
      });

      const entry = deriveTopoGraph(
        topoFrom({ audit, dbResource, versioned })
      ).entries.find((candidate) => candidate.id === 'invite.create');

      expect(entry).toMatchObject({
        supports: [2, 3],
        version: 3,
      });
      expect(entry?.versions?.['1']).toMatchObject({
        composes: ['audit.log'],
        detours: [
          { maxAttempts: DETOUR_MAX_ATTEMPTS_CAP, on: 'ConflictError' },
        ],
        kind: 'fork',
        resources: ['db.main'],
        status: { reason: 'No supported callers remain.', state: 'archived' },
      });
      expect(entry?.versions?.['2']).toMatchObject({
        exampleCount: 1,
        examples: [
          expect.objectContaining({
            name: 'Deprecated invite',
            provenance: { source: 'trail.versions.examples' },
          }),
        ],
        kind: 'revision',
        status: { state: 'deprecated', successor: 3 },
      });
      expect(entry?.versions?.['1']?.input).toMatchObject({ type: 'object' });
      expect(entry?.versions?.['1']?.output).toMatchObject({ type: 'object' });
      expect(entry?.versions?.['2']?.input).toMatchObject({ type: 'object' });
      expect(entry?.versions?.['2']?.output).toMatchObject({ type: 'object' });
    });

    test('version markers ignore mutable examples and status', () => {
      const makeVersioned = (statusReason: string, exampleName: string) =>
        trail('marker.stable', {
          examples: [{ expected: { ok: true }, input: {}, name: exampleName }],
          implementation: () => Result.ok({ ok: true }),
          input: z.object({}),
          output: z.object({ ok: z.boolean() }),
          version: 2,
          versions: {
            1: {
              input: z.object({ legacy: z.string() }),
              output: z.object({ ok: z.boolean() }),
              status: { note: statusReason, state: 'deprecated' },
              transpose: {
                input: () => ({}),
                output: ({ output }) => output,
              },
            },
          },
        });

      const left = getFirstEntry(
        deriveTopoGraph(topoFrom({ versioned: makeVersioned('old', 'one') }))
      );
      const right = getFirstEntry(
        deriveTopoGraph(topoFrom({ versioned: makeVersioned('new', 'two') }))
      );

      expect(left.marker).toBe(right.marker);
      expect(left.versions?.['1']?.marker).toBe(right.versions?.['1']?.marker);
    });

    test('version markers change when resolved contract content changes', () => {
      const makeVersioned = (required: boolean) =>
        trail('marker.contract', {
          implementation: () => Result.ok({ ok: true }),
          input: required
            ? z.object({ id: z.string(), required: z.boolean() })
            : z.object({ id: z.string() }),
          output: z.object({ ok: z.boolean() }),
          version: 2,
          versions: {
            1: {
              input: z.object({ legacy: z.string() }),
              output: required
                ? z.object({ ok: z.boolean(), required: z.boolean() })
                : z.object({ ok: z.boolean() }),
              status: { note: 'Use the current version.', state: 'deprecated' },
              transpose: {
                input: () =>
                  required
                    ? { id: 'legacy', required: true }
                    : { id: 'legacy' },
                output: ({ output }) => output,
              },
            },
          },
        });

      const left = getFirstEntry(
        deriveTopoGraph(topoFrom({ versioned: makeVersioned(false) }))
      );
      const right = getFirstEntry(
        deriveTopoGraph(topoFrom({ versioned: makeVersioned(true) }))
      );

      expect(left.marker).not.toBe(right.marker);
      expect(left.versions?.['1']?.marker).not.toBe(
        right.versions?.['1']?.marker
      );
    });

    test('resolves version references by unambiguous marker prefix', () => {
      const versioned = trail('marker.resolve', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({ id: z.string() }),
        output: z.object({ ok: z.boolean() }),
        version: 2,
        versions: {
          1: {
            input: z.object({ legacy: z.string() }),
            output: z.object({ ok: z.boolean() }),
            transpose: {
              input: ({ input }) => ({ id: input.legacy }),
              output: ({ output }) => output,
            },
          },
        },
      });
      const entry = getFirstEntry(deriveTopoGraph(topoFrom({ versioned })));
      const marker = entry.versions?.['1']?.marker;
      expect(marker).toBeDefined();

      expect(
        resolveTopoGraphVersionReference(entry, `@${marker?.slice(0, 4)}`)
      ).toMatchObject({
        marker,
        version: 1,
      });
      expect(resolveTopoGraphVersionReference(entry, 2)).toMatchObject({
        current: true,
        marker: entry.marker,
        version: 2,
      });
    });

    test('resolves all-digit marker prefixes when they are not live version numbers', () => {
      const entry = {
        marker: 'abcd000000000000',
        version: 2,
        versions: {
          1: { marker: '1234000000000000' },
        },
      } as unknown as Parameters<typeof resolveTopoGraphVersionReference>[0];

      expect(resolveTopoGraphVersionReference(entry, '1234')).toMatchObject({
        marker: '1234000000000000',
        prefix: '1234',
        version: 1,
      });
      expect(resolveTopoGraphVersionReference(entry, '2')).toMatchObject({
        current: true,
        marker: 'abcd000000000000',
        prefix: '2',
        version: 2,
      });
      expect(() => resolveTopoGraphVersionReference(entry, '5')).toThrow(
        'Trail version 5 is not in the TopoGraph'
      );
    });

    test('resolves numeric versions when graph markers are absent', () => {
      const entry = {
        version: 2,
        versions: {
          1: {},
        },
      } as unknown as Parameters<typeof resolveTopoGraphVersionReference>[0];

      expect(resolveTopoGraphVersionReference(entry, 1)).toEqual({
        current: false,
        prefix: '1',
        version: 1,
      });
      expect(resolveTopoGraphVersionReference(entry, '2')).toEqual({
        current: true,
        prefix: '2',
        version: 2,
      });
      expect(() => resolveTopoGraphVersionReference(entry, '1234')).toThrow(
        'No trail version marker matches prefix 1234'
      );
    });

    test('rejects duplicate version markers within a trail', () => {
      const versioned = trail('marker.collision', {
        implementation: () => Result.ok({ ok: true }),
        input: z.object({ id: z.string() }),
        output: z.object({ ok: z.boolean() }),
        version: 3,
        versions: {
          1: {
            input: z.object({ id: z.string() }),
            output: z.object({ ok: z.boolean() }),
          },
          2: {
            input: z.object({ id: z.string() }),
            output: z.object({ ok: z.boolean() }),
          },
        },
      });

      expect(() => deriveTopoGraph(topoFrom({ versioned }))).toThrow(
        ValidationError
      );
    });

    test('rejects unsupported marker schema derivations', () => {
      const versioned = trail('marker.unsupported', {
        implementation: (input) => Result.ok({ value: input.value }),
        input: z.object({ value: z.any() }),
        output: z.object({ value: z.string() }),
        version: 2,
        versions: {
          1: {
            input: z.object({ value: z.string() }),
            output: z.object({ value: z.string() }),
            transpose: {
              input: ({ input }) => input,
              output: ({ output }) => output,
            },
          },
        },
      });

      expect(() => deriveTopoGraph(topoFrom({ versioned }))).toThrow(
        ValidationError
      );
    });

    test('rejects unsupported marker validation checks with schema paths', () => {
      const versioned = trail('marker.validation-check', {
        implementation: (input) => Result.ok({ value: input.value }),
        input: z.object({ value: z.string().min(3) }),
        output: z.object({ value: z.string() }),
        version: 2,
        versions: {
          1: {
            input: z.object({ value: z.string() }),
            output: z.object({ value: z.string() }),
            transpose: {
              input: ({ input }) => input,
              output: ({ output }) => output,
            },
          },
        },
      });

      expect(() => deriveTopoGraph(topoFrom({ versioned }))).toThrow(
        'input.value'
      );
    });

    test('trail entries include composes array when non-empty', () => {
      const base = trail('user.get', {
        implementation: noop,
        input: z.object({ id: z.string() }),
      });
      const r = trail('user.update', {
        composes: ['user.get'],
        implementation: noop,
        input: z.object({ id: z.string(), name: z.string() }),
      });
      const tp = topoFrom({ base, r });
      const map = deriveTopoGraph(tp);
      const composesEntry = map.entries.find((e) => e.id === 'user.update');
      expect(composesEntry).toBeDefined();

      expect(composesEntry?.kind).toBe('trail');
      expect(composesEntry?.cli?.path).toEqual(['user', 'update']);
      expect(composesEntry?.composes).toEqual(['user.get']);
    });

    test("signal entries are included with kind 'signal'", () => {
      const e = signal('user.created', {
        description: 'A user was created',
        examples: [{ userId: 'u-1' }],
        from: ['user.create'],
        payload: z.object({ userId: z.string() }),
      });
      const createUser = trail('user.create', {
        implementation: noop,
        input: z.object({}),
      });
      const entry = deriveTopoGraph(topoFrom({ createUser, e })).entries.find(
        (candidate) => candidate.id === 'user.created'
      );

      expect(entry).toBeDefined();
      expect(entry.kind).toBe('signal');
      expect(entry.id).toBe('user.created');
      expect(entry.description).toBe('A user was created');
      expect(entry.input).toBeDefined();
      expect(entry.exampleCount).toBe(1);
      expect(entry.from).toEqual(['user.create']);
      expect(entry.examples).toEqual([
        {
          kind: 'payload',
          payload: { userId: 'u-1' },
          provenance: { source: 'signal.examples' },
        },
      ]);
    });

    test('signal entries expose graph namespace metadata and edges', () => {
      const created = signal('user.created', {
        description: 'A user was created',
        examples: [{ userId: 'u-1' }],
        from: ['user.create'],
        meta: { owner: 'identity' },
        payload: z.object({ userId: z.string() }),
      });
      const producer = trail('user.create', {
        fires: [created],
        implementation: noop,
        input: z.object({}),
      });
      const consumer = trail('user.index', {
        implementation: noop,
        input: z.object({}),
        on: [created],
      });
      const entry = deriveTopoGraph(
        topoFrom({ consumer, created, producer })
      ).entries.find((candidate) => candidate.id === 'user.created');

      expect(entry).toMatchObject({
        consumers: ['user.index'],
        diagnostics: expect.objectContaining({
          codes: expect.arrayContaining(['signal.invalid']),
          strictMode: true,
        }),
        from: ['user.create'],
        governance: {
          consumers: 'trail.on',
          payload: 'signal.payload',
          producers: 'trail.fires',
        },
        meta: { owner: 'identity' },
        producers: ['user.create'],
      });
      expect(entry?.payload).toEqual(entry?.input);
    });

    test('activation sources expose a source catalog and activation graph', () => {
      const created = signal('user.created', {
        from: ['user.create'],
        payload: z.object({ userId: z.string() }),
      });
      const nightly = schedule('schedule.user.reindex', {
        cron: '0 2 * * *',
        input: { id: 'nightly' },
        meta: { owner: 'identity' },
        timezone: 'UTC',
      });
      const producer = trail('user.create', {
        fires: [created],
        implementation: noop,
        input: z.object({}),
      });
      const consumer = trail('user.index', {
        implementation: noop,
        input: z.object({}),
        on: [
          {
            source: created,
            where: (payload) => payload.userId.startsWith('u_'),
          },
        ],
      });
      const scheduled = trail('user.scheduled-index', {
        implementation: noop,
        input: z.object({ id: z.string() }),
        on: [nightly],
      });

      const map = deriveTopoGraph(
        topoFrom({ consumer, created, producer, scheduled })
      );
      const consumerEntry = map.entries.find(
        (candidate) => candidate.id === 'user.index'
      );

      expect(map.activationSources).toMatchObject({
        'schedule:schedule.user.reindex': {
          cron: '0 2 * * *',
          id: 'schedule.user.reindex',
          input: { id: 'nightly' },
          key: 'schedule:schedule.user.reindex',
          kind: 'schedule',
          meta: { owner: 'identity' },
          timezone: 'UTC',
        },
        'signal:user.created': {
          id: 'user.created',
          key: 'signal:user.created',
          kind: 'signal',
        },
      });
      expect(map.activationGraph).toMatchObject({
        edgeCount: 2,
        sourceCount: 2,
        sourceKeys: ['schedule:schedule.user.reindex', 'signal:user.created'],
        trailIds: ['user.index', 'user.scheduled-index'],
      });
      expect(map.activationGraph.edges).toEqual([
        {
          hasWhere: false,
          sourceId: 'schedule.user.reindex',
          sourceKey: 'schedule:schedule.user.reindex',
          sourceKind: 'schedule',
          trailId: 'user.scheduled-index',
        },
        {
          hasWhere: true,
          sourceId: 'user.created',
          sourceKey: 'signal:user.created',
          sourceKind: 'signal',
          trailId: 'user.index',
          where: { predicate: true },
        },
      ]);
      expect(consumerEntry?.activationSources).toEqual([
        {
          source: {
            id: 'user.created',
            key: 'signal:user.created',
            kind: 'signal',
          },
          where: { predicate: true },
        },
      ]);
    });

    test('activation source derivation records source payload and parse schemas', () => {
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
        implementation: noop,
        input: z.object({ userId: z.string() }),
        on: [webhookSource],
      });

      const map = deriveTopoGraph(topoFrom({ receiver }));
      const source = map.activationSources['webhook:webhook.user.upsert'];

      expect(source).toMatchObject({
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
      });
    });

    test('resource entries are included with description and healthcheck metadata', () => {
      const map = deriveTopoGraph(topoFrom({ dbResource }));
      const entry = getFirstEntry(map);

      expect(entry.kind).toBe('resource');
      expect(entry.id).toBe('db.main');
      expect(entry.description).toBe('Primary database');
      expect(entry.healthcheck).toBe(true);
      expect(entry.surfaces).toEqual([]);
    });

    test('entity entries are included with schema and references', () => {
      const entry = deriveTopoGraph(
        topoFrom({ gistEntity, userEntity })
      ).entries.find((candidate) => candidate.id === 'gist');

      expect(entry).toBeDefined();
      expect(entry?.kind).toBe('entity');
      expect(entry?.identity).toBe('id');
      expect(entry?.references).toEqual([
        {
          entity: 'user',
          field: 'ownerId',
          identity: 'id',
        },
      ]);
      expectSchemaProperties(entry?.schema, {
        id: { type: 'string' },
        ownerId: { type: 'string' },
        title: { type: 'string' },
      });
    });
  });

  describe('meta', () => {
    test('safety markers are included when set', () => {
      const t = trail('safe.trail', {
        dryRun: true,
        idempotent: true,
        implementation: noop,
        input: z.object({}),
        intent: 'read',
      });
      const entry = getFirstEntry(deriveTopoGraph(topoFrom({ t })));

      expect(entry.intent).toBe('read');
      expect(entry.idempotent).toBe(true);
      expect(entry.dryRunCapable).toBe(true);
    });

    test('dry-run support is derived from resources and recorded with them', () => {
      const staged = resource('staged', {
        create: () => Result.ok(1),
        dryRun: (live) => Result.ok({ instance: live }),
      });
      const reference = resource('reference', {
        access: 'readonly',
        create: () => Result.ok(1),
      });
      const outbox = resource('outbox', { create: () => Result.ok(1) });
      const base = { implementation: noop, input: z.object({}) };
      const graph = deriveTopoGraph(
        topoFrom({
          list: trail('list', {
            ...base,
            intent: 'read',
            resources: [outbox],
          }),
          outbox,
          reference,
          save: trail('save', { ...base, resources: [staged, reference] }),
          send: trail('send', { ...base, resources: [staged, outbox] }),
          staged,
        })
      );
      const facts = Object.fromEntries(
        graph.entries.map(({ access, dryRunCapable, id }) => [
          id,
          { access, dryRunCapable },
        ])
      );

      expect(facts).toEqual({
        list: { access: undefined, dryRunCapable: undefined },
        outbox: { access: undefined, dryRunCapable: undefined },
        reference: { access: 'readonly', dryRunCapable: undefined },
        save: { access: undefined, dryRunCapable: true },
        send: { access: undefined, dryRunCapable: undefined },
        staged: { access: undefined, dryRunCapable: true },
      });
    });

    test('trail permit requirements are included when declared and deduplicated as per-trail challenge facts', () => {
      const scoped = trail('secure.write', {
        implementation: noop,
        input: z.object({}),
        permit: { scopes: ['write:entity', 'read:entity', 'write:entity'] },
      });
      const publicTrail = trail('status.read', {
        implementation: noop,
        input: z.object({}),
        permit: 'public',
      });
      const undeclared = trail('internal.ping', {
        implementation: noop,
        input: z.object({}),
      });
      const graph = deriveTopoGraph(
        topoFrom({ publicTrail, scoped, undeclared })
      );
      const { entries } = graph;

      expect(
        entries.find((entry) => entry.id === 'secure.write')?.permit
      ).toEqual({ scopes: ['read:entity', 'write:entity'] });
      expect(entries.find((entry) => entry.id === 'status.read')?.permit).toBe(
        'public'
      );
      expect(
        entries.find((entry) => entry.id === 'internal.ping')?.permit
      ).toBeUndefined();
      expect('scopes_supported' in graph).toBe(false);
      expect('scopesSupported' in graph).toBe(false);
      expect(graph.overlays).toBeUndefined();

      expect(
        deriveTrailChallengeScopes(
          entries.find((entry) => entry.id === 'secure.write')?.permit
        )
      ).toEqual(['read:entity', 'write:entity']);
      expect(deriveTrailChallengeScopes('public')).toEqual([]);
      expect(deriveTrailChallengeScopes({ scopes: [] })).toEqual([]);
      expect(deriveTrailChallengeScopes()).toEqual([]);

      const multiSurfaceGraph = {
        ...graph,
        entries: graph.entries.map((entry) => {
          if (entry.id === 'secure.write') {
            return { ...entry, surfaces: ['mcp'] };
          }
          if (entry.id === 'status.read') {
            return { ...entry, surfaces: ['cli', 'mcp'] };
          }
          return { ...entry, surfaces: ['cli'] };
        }),
        trailheads: [
          {
            description: 'HTTP exposure',
            id: 'admin',
            memberIds: ['secure.write'],
            surfaces: ['http'],
          },
        ],
      };
      expect(deriveTopoGraphScopesSupported(multiSurfaceGraph)).toEqual([
        'read:entity',
        'write:entity',
      ]);
      expect(
        deriveTopoGraphScopesSupported(multiSurfaceGraph, { surface: 'mcp' })
      ).toEqual(['read:entity', 'write:entity']);
      expect(
        deriveTopoGraphScopesSupported(multiSurfaceGraph, { surface: 'http' })
      ).toEqual(['read:entity', 'write:entity']);
      expect(
        deriveTopoGraphScopesSupported(multiSurfaceGraph, { surface: 'cli' })
      ).toEqual([]);
    });

    test('exampleCount reflects the number of examples', () => {
      const t = trail('with.examples', {
        examples: [
          { expected: { y: 2 }, input: { x: 1 }, name: 'basic' },
          { expected: { y: 0 }, input: { x: 0 }, name: 'zero' },
          { expected: { y: -2 }, input: { x: -1 }, name: 'negative' },
        ],
        implementation: noop,
        input: z.object({ x: z.number() }),
        output: z.object({ y: z.number() }),
      });
      const tp = topoFrom({ t });
      const map = deriveTopoGraph(tp);

      expect(map.entries[0]?.exampleCount).toBe(3);
    });

    test('trail entries preserve structured examples with provenance', () => {
      const profileUpdated = signal('profile.updated', {
        payload: z.object({ id: z.string() }),
      });
      const t = trail('with.examples', {
        examples: [
          {
            description: 'Happy path',
            expected: { y: 2 },
            input: { x: 1 },
            name: 'basic',
            signals: [
              {
                payloadMatch: { id: 'u1' },
                signal: profileUpdated,
              },
            ],
          },
          {
            error: 'ValidationError',
            input: { x: -1 },
            name: 'negative',
          },
        ],
        implementation: noop,
        input: z.object({ x: z.number() }),
        output: z.object({ y: z.number() }),
      });
      const entry = getFirstEntry(deriveTopoGraph(topoFrom({ t })));

      expect(entry.examples).toEqual([
        {
          description: 'Happy path',
          expected: { y: 2 },
          input: { x: 1 },
          kind: 'success',
          name: 'basic',
          provenance: { source: 'trail.examples' },
          signals: [
            {
              payloadMatch: { id: 'u1' },
              signalId: 'profile.updated',
            },
          ],
        },
        {
          error: 'ValidationError',
          input: { x: -1 },
          kind: 'error',
          name: 'negative',
          provenance: { source: 'trail.examples' },
        },
      ]);
    });

    test('omits structured examples that cannot be JSON serialized', () => {
      const t = trail('with.dynamic.examples', {
        examples: [
          {
            input: { value: 1n },
            name: 'bigint input',
          },
        ],
        implementation: noop,
        input: z.any(),
      });
      const map = deriveTopoGraph(topoFrom({ t }));
      const entry = getFirstEntry(map);

      expect(entry.exampleCount).toBe(1);
      expect(entry.examples).toBeUndefined();
      expect(() => JSON.stringify(map)).not.toThrow();
    });

    test('field overrides expose derivation-local provenance', () => {
      const t = trail('with.field.overrides', {
        fields: {
          name: { hint: 'Shown in prompts' },
          status: {
            label: 'State',
            options: [
              { hint: 'Ready for use', label: 'Active', value: 'active' },
            ],
          },
        },
        implementation: noop,
        input: z.object({
          name: z.string(),
          status: z.enum(['active', 'inactive']),
        }),
      });
      const entry = getFirstEntry(deriveTopoGraph(topoFrom({ t })));

      expect(entry.fieldOverrides).toEqual([
        {
          field: 'name',
          overrides: ['hint'],
          provenance: { source: 'trail.fields' },
        },
        {
          field: 'status',
          overrides: ['label', 'options'],
          provenance: { source: 'trail.fields' },
        },
      ]);
    });

    test('detours are included with error class names', () => {
      const t = trail('with.detours', {
        detours: [
          {
            maxAttempts: 100,
            on: ConflictError,
            /* oxlint-disable-next-line require-await -- test stub, no real async work */
            recover: async () => Result.ok(),
          },
        ],
        implementation: noop,
        input: z.object({}),
      });
      const entry = getFirstEntry(deriveTopoGraph(topoFrom({ t })));

      expect(entry.detours).toEqual([
        { maxAttempts: DETOUR_MAX_ATTEMPTS_CAP, on: 'ConflictError' },
      ]);
    });

    test('detours preserve in-range maxAttempts values', () => {
      const t = trail('with.in-range.detour', {
        detours: [
          {
            maxAttempts: 2,
            on: ConflictError,
            /* oxlint-disable-next-line require-await -- test stub, no real async work */
            recover: async () => Result.ok(),
          },
        ],
        implementation: noop,
        input: z.object({}),
      });
      const entry = getFirstEntry(deriveTopoGraph(topoFrom({ t })));

      expect(entry.detours).toEqual([{ maxAttempts: 2, on: 'ConflictError' }]);
    });

    test('description is included when present', () => {
      const t = trail('described', {
        description: 'A described trail',
        implementation: noop,
        input: z.object({}),
      });
      const tp = topoFrom({ t });
      const map = deriveTopoGraph(tp);

      expect(map.entries[0]?.description).toBe('A described trail');
    });
  });

  describe('trailheads', () => {
    test('derives sorted trailhead entries from mcp overlay list bindings', () => {
      const describeTopo = trail('topo.describe', {
        implementation: noop,
        input: z.object({ root: z.string() }),
      });
      const listTopo = trail('topo.list', {
        implementation: noop,
        input: z.object({ root: z.string() }),
      });
      const resetDev = trail('dev.reset', {
        implementation: noop,
        input: z.object({}),
      });

      const map = deriveTopoGraph(
        topoFrom({ describeTopo, listTopo, resetDev }),
        {
          overlays: [surfaceOverlay({ mcp: { topo: ['topo.*'] } })],
        }
      );

      expect(map.trailheads).toEqual([
        {
          description: 'Grouped MCP entry over: topo.describe, topo.list.',
          id: 'topo',
          memberIds: ['topo.describe', 'topo.list'],
          memberSetHash: expect.stringMatching(/^[0-9a-f]{64}$/),
          surfaces: ['mcp'],
        },
      ]);
    });

    test('sorts trailhead members and ids for deterministic output', () => {
      const read = trail('topo.read', {
        implementation: noop,
        input: z.object({}),
      });
      const write = trail('topo.write', {
        implementation: noop,
        input: z.object({}),
      });

      const map = deriveTopoGraph(topoFrom({ read, write }), {
        overlays: [
          surfaceOverlay({
            mcp: {
              topo: ['topo.write', 'topo.read'],
            },
          }),
        ],
      });

      expect(map.trailheads?.[0]?.memberIds).toEqual([
        'topo.read',
        'topo.write',
      ]);
      expect(map.trailheads?.[0]?.surfaces).toEqual(['mcp']);
    });

    test('scalar mcp bindings derive no trailhead entries', () => {
      const read = trail('topo.read', {
        implementation: noop,
        input: z.object({}),
      });

      const map = deriveTopoGraph(topoFrom({ read }), {
        overlays: [surfaceOverlay({ mcp: { topo_read: 'topo.read' } })],
      });

      expect(map.trailheads).toBeUndefined();
    });
  });

  describe('stability', () => {
    test('determinism: same topo produces identical output', () => {
      const t = trail('stable', {
        description: 'Stable trail',
        implementation: noop,
        input: z.object({ a: z.string(), b: z.number() }),
        intent: 'read',
        output: z.object({ c: z.boolean() }),
      });
      const tp = topoFrom({ t });

      const map1 = deriveTopoGraph(tp);
      const map2 = deriveTopoGraph(tp);

      expect(map1.entries).toEqual(map2.entries);
      expect(map1.topoGraphSchemaVersion).toBe(map2.topoGraphSchemaVersion);
    });

    test('schema version is set to the current TopoGraph schema version', () => {
      const t = trail('v.check', {
        implementation: noop,
        input: z.object({}),
      });
      const tp = topoFrom({ t });
      const map = deriveTopoGraph(tp);

      expect(map.topoGraphSchemaVersion).toBe(TOPO_GRAPH_SCHEMA_VERSION);
    });

    test('generatedAt is an ISO timestamp', () => {
      const t = trail('ts.check', {
        implementation: noop,
        input: z.object({}),
      });
      const tp = topoFrom({ t });
      const map = deriveTopoGraph(tp);

      expect(map.generatedAt).toBeDefined();
      expect(
        map.generatedAt === undefined
          ? undefined
          : new Date(map.generatedAt).toISOString()
      ).toBe(map.generatedAt);
    });
  });

  describe('established graph enforcement', () => {
    test('rejects draft-contaminated topologies', () => {
      const exportTrail = trail('entity.export', {
        composes: ['_draft.entity.prepare'],
        implementation: noop,
        input: z.object({}),
      });

      expect(() => deriveTopoGraph(topoFrom({ exportTrail }))).toThrowError(
        /draft/i
      );
    });

    test('rejects producer references to missing signals', () => {
      const producer = trail('entity.produce', {
        fires: ['entity.missing'],
        implementation: noop,
        input: z.object({}),
      });

      expectTopoGraphTopoDiagnostic(
        topoFrom({ producer }),
        'signal-fire-exists'
      );
    });

    test('rejects consumer references to missing signals', () => {
      const consumer = trail('entity.consume', {
        implementation: noop,
        input: z.object({}),
        on: ['entity.missing'],
      });

      expectTopoGraphTopoDiagnostic(topoFrom({ consumer }), 'signal-on-exists');
    });
  });
});

test('projects authored trail meta as canonical durable facts', () => {
  const authored = {
    at: new Date('2026-10-28T00:00:00Z'),
    correspondenceFact: 'ack',
    z: { earlier: 1, later: 2 },
  };
  const record = trail('message.ack', {
    implementation: () => Result.ok(null),
    meta: authored,
  });
  const graph = deriveTopoGraph(topoFrom({ record }));
  const entry = getFirstEntry(graph);
  expect(entry.meta).toEqual({
    at: '2026-10-28T00:00:00.000Z',
    correspondenceFact: 'ack',
    z: { earlier: 1, later: 2 },
  });
  expect(Object.keys(entry.meta ?? {})).toEqual([
    'at',
    'correspondenceFact',
    'z',
  ]);
  expect(Object.keys(entry.meta?.['z'] as object)).toEqual([
    'earlier',
    'later',
  ]);
  expect(record.meta).toEqual(authored);
});

test('records sorted resource-to-resource dependencies in TopoGraph and trails.lock roundtrip', () => {
  const db = resource('db.main', {
    create: () => Result.ok({ kind: 'db' }),
  });
  const cache = resource('cache.main', {
    create: () => Result.ok({ kind: 'cache' }),
  });
  const inbox = resource('inbox.store', {
    create: ({ resources }) => Result.ok({ resources }),
    resources: { db, primaryCache: cache, secondaryCache: cache },
  });

  const graph = deriveTopoGraph(topoFrom({ cache, db, inbox }));
  const dbEntry = graph.entries.find(
    (entry) => entry.kind === 'resource' && entry.id === 'db.main'
  );
  const inboxEntry = graph.entries.find(
    (entry) => entry.kind === 'resource' && entry.id === 'inbox.store'
  );

  expect(dbEntry?.resources).toBeUndefined();
  expect(inboxEntry?.resources).toEqual(['cache.main', 'db.main']);
  expect(topoGraphSchema.parse(graph).entries).toEqual(graph.entries);
});
