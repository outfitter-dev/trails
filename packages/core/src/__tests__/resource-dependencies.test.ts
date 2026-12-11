import { describe, expect, test } from 'bun:test';
import { z } from 'zod';

import {
  InternalError,
  Result,
  ValidationError,
  createResources,
  createTrailContext,
  deriveDraftReport,
  drainResources,
  getResourceDependencies,
  getTopoDiagnostics,
  resource,
  topo,
  validateTopo,
} from '../index.js';
import type { AnyResource } from '../index.js';

describe('resource dependencies', () => {
  test('constructs multi-hop DAG (A -> B -> C) in topological order and passes typed upstream instances', async () => {
    const events: string[] = [];

    const dbResource = resource('db', {
      create: () => {
        events.push('create:db');
        return Result.ok({ kind: 'db' as const, url: 'sqlite://memory' });
      },
      dispose: () => {
        events.push('dispose:db');
      },
    });

    const identityStore = resource('identity-store', {
      create: ({ resources }) => {
        events.push('create:identity-store');
        return Result.ok({
          db: resources.db,
          kind: 'identity-store' as const,
        });
      },
      dispose: () => {
        events.push('dispose:identity-store');
      },
      resources: { db: dbResource },
    });

    const inboxStore = resource('inbox-store', {
      create: ({ resources }) => {
        events.push('create:inbox-store');
        return Result.ok({
          identity: resources.identity,
          kind: 'inbox-store' as const,
        });
      },
      dispose: () => {
        events.push('dispose:inbox-store');
      },
      resources: { identity: identityStore },
    });

    const ctx = createTrailContext({ cwd: '/workspace/dag-multi-hop' });
    const scope = await createResources({ resources: [inboxStore] }, ctx);
    expect(scope.isOk()).toBe(true);
    if (scope.isErr()) {
      return;
    }

    const resolvedInbox = inboxStore.from(scope.value.ctx);
    expect(resolvedInbox.kind).toBe('inbox-store');
    expect(resolvedInbox.identity.kind).toBe('identity-store');
    expect(resolvedInbox.identity.db.url).toBe('sqlite://memory');
    expect(events).toEqual([
      'create:db',
      'create:identity-store',
      'create:inbox-store',
    ]);

    scope.value.release();

    const drained = await drainResources(
      [dbResource, identityStore, inboxStore],
      ctx
    );
    expect(drained.isOk()).toBe(true);
    if (drained.isOk()) {
      expect(drained.value.disposed).toEqual([
        'inbox-store',
        'identity-store',
        'db',
      ]);
      expect(drained.value.evicted).toEqual([
        'inbox-store',
        'identity-store',
        'db',
      ]);
    }
    expect(events).toEqual([
      'create:db',
      'create:identity-store',
      'create:inbox-store',
      'dispose:inbox-store',
      'dispose:identity-store',
      'dispose:db',
    ]);
  });

  test('instantiates shared diamond dependency once and reuses the same singleton instance', async () => {
    let baseCreations = 0;
    const disposeOrder: string[] = [];

    const base = resource('base', {
      create: () => {
        baseCreations += 1;
        return Result.ok({ instanceId: baseCreations });
      },
      dispose: () => {
        disposeOrder.push('base');
      },
    });

    const left = resource('left', {
      create: ({ resources }) => Result.ok({ base: resources.base, side: 'L' }),
      dispose: () => {
        disposeOrder.push('left');
      },
      resources: { base },
    });

    const right = resource('right', {
      create: ({ resources }) => Result.ok({ base: resources.base, side: 'R' }),
      dispose: () => {
        disposeOrder.push('right');
      },
      resources: { base },
    });

    const top = resource('top', {
      create: ({ resources }) =>
        Result.ok({ left: resources.left, right: resources.right }),
      dispose: () => {
        disposeOrder.push('top');
      },
      resources: { left, right },
    });

    const ctx = createTrailContext({ cwd: '/workspace/dag-diamond' });
    const [first, second] = await Promise.all([
      createResources({ resources: [top] }, ctx),
      createResources({ resources: [top, base] }, ctx),
    ]);
    expect(first.isOk()).toBe(true);
    expect(second.isOk()).toBe(true);
    if (first.isErr() || second.isErr()) {
      return;
    }

    const firstTop = top.from(first.value.ctx);
    const secondTop = top.from(second.value.ctx);
    const secondBase = base.from(second.value.ctx);

    expect(baseCreations).toBe(1);
    expect(firstTop.left.base).toBe(firstTop.right.base);
    expect(firstTop).toBe(secondTop);
    expect(firstTop.left.base).toBe(secondBase);

    first.value.release();
    second.value.release();

    // Passing only the leaf still drains transitive dependencies in reverse order.
    const drained = await drainResources([top], ctx);
    expect(drained.isOk()).toBe(true);
    expect(disposeOrder[0]).toBe('top');
    expect(disposeOrder.at(-1)).toBe('base');
    expect(new Set(disposeOrder)).toEqual(
      new Set(['top', 'left', 'right', 'base'])
    );
  });

  test('supports repeated aliases to the same upstream resource', async () => {
    let creations = 0;
    const shared = resource('shared', {
      create: () => {
        creations += 1;
        return Result.ok({ token: 'shared-singleton' });
      },
    });

    const consumer = resource('consumer', {
      create: ({ resources }) =>
        Result.ok({
          primary: resources.primary,
          secondary: resources.secondary,
        }),
      resources: { primary: shared, secondary: shared },
    });

    expect(getResourceDependencies(consumer)).toEqual([shared]);

    const ctx = createTrailContext({ cwd: '/workspace/dag-alias' });
    const scope = await createResources({ resources: [consumer] }, ctx);
    expect(scope.isOk()).toBe(true);
    if (scope.isErr()) {
      return;
    }

    const value = consumer.from(scope.value.ctx);
    expect(creations).toBe(1);
    expect(value.primary).toBe(value.secondary);
    scope.value.release();
    await drainResources([consumer], ctx);
  });

  test('separates singleton cache entries when upstream resource config changes and drains by config', async () => {
    const disposed: string[] = [];

    const db = resource('cfg-db', {
      config: z.object({ name: z.string() }),
      create: ({ config }) => Result.ok({ dbName: config.name }),
      dispose: (instance) => {
        disposed.push(`db:${instance.dbName}`);
      },
    });

    const repo = resource('cfg-repo', {
      config: z
        .object({ prefix: z.string().default('v1') })
        .default({ prefix: 'v1' }),
      create: ({ config, resources }) =>
        Result.ok({ label: `${config.prefix}:${resources.db.dbName}` }),
      dispose: (instance) => {
        disposed.push(`repo:${instance.label}`);
      },
      resources: { db },
    });

    const ctx = createTrailContext({ cwd: '/workspace/dag-config' });
    const scopeA = await createResources(
      { resources: [repo] },
      ctx,
      undefined,
      {
        'cfg-db': { name: 'alpha' },
      }
    );
    const scopeB = await createResources(
      { resources: [repo] },
      ctx,
      undefined,
      {
        'cfg-db': { name: 'beta' },
      }
    );
    expect(scopeA.isOk()).toBe(true);
    expect(scopeB.isOk()).toBe(true);
    if (scopeA.isErr() || scopeB.isErr()) {
      return;
    }

    expect(repo.from(scopeA.value.ctx).label).toBe('v1:alpha');
    expect(repo.from(scopeB.value.ctx).label).toBe('v1:beta');

    scopeA.value.release();
    scopeB.value.release();

    const drainedA = await drainResources([repo], ctx, {
      'cfg-db': { name: 'alpha' },
    });
    expect(drainedA.isOk()).toBe(true);
    expect(disposed).toEqual(['repo:v1:alpha', 'db:alpha']);

    const drainedB = await drainResources([repo], ctx, {
      'cfg-db': { name: 'beta' },
    });
    expect(drainedB.isOk()).toBe(true);
    expect(disposed).toEqual([
      'repo:v1:alpha',
      'db:alpha',
      'repo:v1:beta',
      'db:beta',
    ]);
  });

  test('handles leaf and upstream overrides without polluting global singleton cache', async () => {
    let realBaseCreations = 0;

    const base = resource('override-base', {
      create: () => {
        realBaseCreations += 1;
        return Result.ok({ source: 'real' as const });
      },
    });

    const derived = resource('override-derived', {
      create: ({ resources }) => Result.ok({ wrapped: resources.base.source }),
      resources: { base },
    });

    const ctx = createTrailContext({ cwd: '/workspace/dag-overrides' });

    // Overriding the leaf skips upstream creation completely.
    const leafOverride = await createResources({ resources: [derived] }, ctx, {
      'override-derived': { wrapped: 'leaf-mock' },
    });
    expect(leafOverride.isOk()).toBe(true);
    expect(realBaseCreations).toBe(0);
    if (leafOverride.isOk()) {
      expect(derived.from(leafOverride.value.ctx)).toEqual({
        wrapped: 'leaf-mock',
      });
      leafOverride.value.release();
    }

    // Overriding the upstream dependency injects the mock without caching derived globally.
    const upstreamOverride = await createResources(
      { resources: [derived] },
      ctx,
      { 'override-base': { source: 'mock' } }
    );
    expect(upstreamOverride.isOk()).toBe(true);
    expect(realBaseCreations).toBe(0);
    if (upstreamOverride.isOk()) {
      expect(derived.from(upstreamOverride.value.ctx)).toEqual({
        wrapped: 'mock',
      });
      upstreamOverride.value.release();
    }

    // Subsequent real call still constructs real base + real derived.
    const realRun = await createResources({ resources: [derived] }, ctx);
    expect(realRun.isOk()).toBe(true);
    expect(realBaseCreations).toBe(1);
    if (realRun.isOk()) {
      expect(derived.from(realRun.value.ctx)).toEqual({ wrapped: 'real' });
      realRun.value.release();
    }
    await drainResources([derived], ctx);
  });

  test('rolls back already-created upstream resources in reverse order when a dependent fails', async () => {
    const events: string[] = [];

    const a = resource('rb-a', {
      create: () => {
        events.push('create:a');
        return Result.ok({ name: 'a' });
      },
      dispose: () => {
        events.push('dispose:a');
      },
    });

    const b = resource('rb-b', {
      create: () => {
        events.push('create:b');
        return Result.ok({ name: 'b' });
      },
      dispose: () => {
        events.push('dispose:b');
      },
      resources: { a },
    });

    const c = resource('rb-c', {
      create: () => {
        events.push('create:c');
        return Result.err(new InternalError('boom'));
      },
      resources: { b },
    });

    const ctx = createTrailContext({ cwd: '/workspace/dag-rollback' });
    const result = await createResources({ resources: [c] }, ctx);
    expect(result.isErr()).toBe(true);
    expect(events).toEqual([
      'create:a',
      'create:b',
      'create:c',
      'dispose:b',
      'dispose:a',
    ]);
  });

  test('rejects self-dependency and multi-node cycles in createResources and drainResources', async () => {
    let created = 0;

    // 2-node ID cycle: a -> b -> aStub (same ID 'cycle-a')
    const aStub = resource('cycle-a', {
      create: () => {
        created += 1;
        return Result.ok('a-stub');
      },
    });
    const b = resource('cycle-b', {
      create: () => {
        created += 1;
        return Result.ok('b');
      },
      resources: { a: aStub },
    });
    const a = resource('cycle-a', {
      create: () => {
        created += 1;
        return Result.ok('a');
      },
      resources: { b },
    });

    const ctx = createTrailContext({ cwd: '/workspace/dag-cycle' });
    const createdResult = await createResources({ resources: [a] }, ctx);
    expect(createdResult.isErr()).toBe(true);
    if (createdResult.isErr()) {
      expect(createdResult.error).toBeInstanceOf(ValidationError);
      expect(createdResult.error.message).toContain(
        'cycle-a -> cycle-b -> cycle-a'
      );
    }
    expect(created).toBe(0);

    const drainedResult = await drainResources([a], ctx);
    expect(drainedResult.isErr()).toBe(true);
    if (drainedResult.isErr()) {
      expect(drainedResult.error).toBeInstanceOf(ValidationError);
      expect(drainedResult.error.message).toContain('cycle');
    }

    // Direct self-cycle via object reference
    const selfRef: Record<string, unknown> = {
      create: () => Result.ok('self'),
      id: 'cycle-self',
      kind: 'resource',
    };
    selfRef['resources'] = { self: selfRef };
    const selfResult = await createResources(
      { resources: [selfRef as unknown as AnyResource] },
      ctx
    );
    expect(selfResult.isErr()).toBe(true);
    if (selfResult.isErr()) {
      expect(selfResult.error).toBeInstanceOf(ValidationError);
      expect(selfResult.error.message).toContain('cycle-self -> cycle-self');
    }
  });

  test('continues draining upstream resources in reverse order when dependent dispose fails', async () => {
    const events: string[] = [];

    const a = resource('drain-err-a', {
      create: () => Result.ok('a'),
      dispose: () => {
        events.push('dispose:a');
      },
    });

    const b = resource('drain-err-b', {
      create: () => Result.ok('b'),
      dispose: () => {
        events.push('dispose:b');
        throw new Error('b dispose failed');
      },
      resources: { a },
    });

    const c = resource('drain-err-c', {
      create: () => Result.ok('c'),
      dispose: () => {
        events.push('dispose:c');
      },
      resources: { b },
    });

    const ctx = createTrailContext({ cwd: '/workspace/dag-drain-error' });
    const scope = await createResources({ resources: [c] }, ctx);
    expect(scope.isOk()).toBe(true);
    if (scope.isErr()) {
      return;
    }

    // Active leases prevent premature drain of any node in the graph.
    const whileActive = await drainResources([a, b, c], ctx);
    expect(whileActive.isErr()).toBe(true);
    expect(events).toEqual([]);

    scope.value.release();

    // Pass reversed input [a, b, c] — drain must still run c -> b -> a.
    const drained = await drainResources([a, b, c], ctx);
    expect(drained.isErr()).toBe(true);
    expect(events).toEqual(['dispose:c', 'dispose:b', 'dispose:a']);
    if (drained.isErr()) {
      expect(drained.error).toBeInstanceOf(InternalError);
      expect(drained.error.context).toMatchObject({
        disposed: ['drain-err-c', 'drain-err-a'],
        evicted: ['drain-err-c', 'drain-err-b', 'drain-err-a'],
      });
    }
  });

  test('validateTopo checks missing upstream resources, cycles, and draft contamination', () => {
    const missing = resource('identity', {
      create: () => Result.ok('id'),
    });
    const inbox = resource('inbox', {
      create: ({ resources }) => Result.ok(resources.identity),
      resources: { identity: missing },
    });

    const missingGraph = topo('missing-res-dep', { inbox });
    const missingResult = validateTopo(missingGraph);
    expect(missingResult.isErr()).toBe(true);
    if (missingResult.isErr()) {
      const diagnostics = getTopoDiagnostics(missingResult.error);
      expect(diagnostics).toContainEqual(
        expect.objectContaining({
          code: 'topo.missing-reference',
          reference: {
            fromId: 'inbox',
            fromKind: 'resource',
            missingId: 'identity',
            referenceKind: 'resource',
          },
          rule: 'resource-exists',
          trailId: 'inbox',
        })
      );
    }

    const cycleAStub = resource('res-a', { create: () => Result.ok('a') });
    const cycleB = resource('res-b', {
      create: () => Result.ok('b'),
      resources: { a: cycleAStub },
    });
    const cycleA = resource('res-a', {
      create: () => Result.ok('a'),
      resources: { b: cycleB },
    });
    const cycleGraph = topo('cycle-res-dep', { cycleA, cycleB });
    const cycleResult = validateTopo(cycleGraph);
    expect(cycleResult.isErr()).toBe(true);
    if (cycleResult.isErr()) {
      const diagnostics = getTopoDiagnostics(cycleResult.error);
      expect(diagnostics).toContainEqual(
        expect.objectContaining({
          rule: 'resource-cycle',
        })
      );
    }

    const draftIdentity = resource('_draft.identity', {
      create: () => Result.ok('draft-id'),
    });
    const establishedInbox = resource('inbox', {
      create: ({ resources }) => Result.ok(resources.identity),
      resources: { identity: draftIdentity },
    });
    const draftGraph = topo('draft-res-dep', {
      draftIdentity,
      establishedInbox,
    });
    const draftReport = deriveDraftReport(draftGraph);
    expect(draftReport.contaminatedIds.has('inbox')).toBe(true);
    expect(draftReport.findings).toContainEqual(
      expect.objectContaining({
        dependsOn: '_draft.identity',
        id: 'inbox',
        kind: 'resource',
        rule: 'draft-contamination',
        via: 'resource',
      })
    );
  });
});
