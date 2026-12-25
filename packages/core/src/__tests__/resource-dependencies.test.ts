import { describe, expect, test } from 'bun:test';
import { z } from 'zod';

import {
  InternalError,
  Result,
  ValidationError,
  createResources,
  createScheduleRuntime,
  createTrailContext,
  deriveDraftReport,
  drainResources,
  executeTrail,
  getResourceDependencies,
  getTopoDiagnostics,
  resource,
  schedule,
  topo,
  trail,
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

  test('disposes framework-owned uncached dependents on release without disposing caller overrides', async () => {
    const events: string[] = [];

    const creds = resource('uncached-creds', {
      create: () => Result.ok({ token: 'real' }),
      dispose: () => {
        events.push('dispose:creds');
      },
    });

    const client = resource('uncached-client', {
      create: ({ resources }) => {
        events.push(`create:client:${resources.creds.token}`);
        return Result.ok({ token: resources.creds.token });
      },
      dispose: async (instance) => {
        await Promise.resolve();
        events.push(`dispose:client:${instance.token}`);
      },
      resources: { creds },
    });

    const service = resource('uncached-service', {
      create: ({ resources }) => {
        events.push(`create:service:${resources.client.token}`);
        return Result.ok({ client: resources.client });
      },
      dispose: (instance) => {
        events.push(`dispose:service:${instance.client.token}`);
      },
      resources: { client },
    });

    const ctx = createTrailContext({ cwd: '/workspace/dag-uncached-release' });
    const scope = await createResources({ resources: [service] }, ctx, {
      'uncached-creds': { token: 'override' },
    });
    expect(scope.isOk()).toBe(true);
    if (scope.isErr()) {
      return;
    }

    await scope.value.release();
    // Double release is idempotent.
    await scope.value.release();

    expect(events).toEqual([
      'create:client:override',
      'create:service:override',
      'dispose:service:override',
      'dispose:client:override',
    ]);

    // executeTrail also awaits scope cleanup on success.
    events.length = 0;
    const echoTrail = trail('uncached.echo', {
      implementation: (_input, trailCtx) =>
        Result.ok(service.from(trailCtx).client.token),
      input: z.object({}),
      output: z.string(),
      resources: [service],
    });
    const executed = await executeTrail(
      echoTrail,
      {},
      { resources: { 'uncached-creds': { token: 'run-override' } } }
    );
    expect(executed.isOk()).toBe(true);
    if (executed.isOk()) {
      expect(executed.value).toBe('run-override');
    }
    expect(events).toEqual([
      'create:client:run-override',
      'create:service:run-override',
      'dispose:service:run-override',
      'dispose:client:run-override',
    ]);
  });

  test('preserves shared upstream singleton across config variants and separate branches until all dependents drain', async () => {
    let dbVersion = 0;
    const disposed: string[] = [];

    const pool = resource('shared-pool', {
      create: () => {
        dbVersion += 1;
        return Result.ok({ closed: false, id: dbVersion });
      },
      dispose: (instance) => {
        instance.closed = true;
        disposed.push(`pool:${instance.id}`);
      },
    });

    const variantRepo = resource('variant-repo', {
      config: z.object({ prefix: z.string() }),
      create: ({ config, resources }) =>
        Result.ok({ pool: resources.pool, prefix: config.prefix }),
      dispose: (instance) => {
        disposed.push(`repo:${instance.prefix}`);
      },
      resources: { pool },
    });

    const branchB = resource('branch-b', {
      create: ({ resources }) => Result.ok({ pool: resources.pool }),
      dispose: () => {
        disposed.push('branch-b');
      },
      resources: { pool },
    });

    const ctx = createTrailContext({ cwd: '/workspace/dag-retained-upstream' });
    const scopeA = await createResources(
      { resources: [variantRepo] },
      ctx,
      undefined,
      { 'variant-repo': { prefix: 'a' } }
    );
    const scopeB = await createResources(
      { resources: [variantRepo] },
      ctx,
      undefined,
      { 'variant-repo': { prefix: 'b' } }
    );
    const scopeBranchB = await createResources({ resources: [branchB] }, ctx);
    expect(scopeA.isOk() && scopeB.isOk() && scopeBranchB.isOk()).toBe(true);
    if (scopeA.isErr() || scopeB.isErr() || scopeBranchB.isErr()) {
      return;
    }

    const poolA = variantRepo.from(scopeA.value.ctx).pool;
    expect(variantRepo.from(scopeB.value.ctx).pool).toBe(poolA);
    expect(branchB.from(scopeBranchB.value.ctx).pool).toBe(poolA);

    await scopeA.value.release();
    await scopeB.value.release();
    await scopeBranchB.value.release();

    // Drain only variant 'a': repo:a disposes, shared pool stays open for repo:b and branch-b.
    const drainedA = await drainResources([pool, variantRepo], ctx, {
      'variant-repo': { prefix: 'a' },
    });
    expect(drainedA.isOk()).toBe(true);
    expect(disposed).toEqual(['repo:a']);
    expect(poolA.closed).toBe(false);

    // Next 'b' run still gets a live (non-closed) pool.
    const rerunB = await createResources(
      { resources: [variantRepo] },
      ctx,
      undefined,
      { 'variant-repo': { prefix: 'b' } }
    );
    expect(rerunB.isOk()).toBe(true);
    if (rerunB.isOk()) {
      expect(variantRepo.from(rerunB.value.ctx).pool).toBe(poolA);
      expect(variantRepo.from(rerunB.value.ctx).pool.closed).toBe(false);
      await rerunB.value.release();
    }

    // Drain variant 'b': pool still retained by branch-b.
    const drainedB = await drainResources([variantRepo], ctx, {
      'variant-repo': { prefix: 'b' },
    });
    expect(drainedB.isOk()).toBe(true);
    expect(disposed).toEqual(['repo:a', 'repo:b']);
    expect(poolA.closed).toBe(false);

    // Drain branch-b: last dependent gone, so pool now disposes cleanly.
    const drainedBranchB = await drainResources([branchB], ctx);
    expect(drainedBranchB.isOk()).toBe(true);
    expect(disposed).toEqual(['repo:a', 'repo:b', 'branch-b', 'pool:1']);
    expect(poolA.closed).toBe(true);
  });

  test('keeps cache keys bounded across deep linear dependency chains with large env', async () => {
    const env: Record<string, string> = {};
    for (let index = 0; index < 50; index += 1) {
      env[`VAR_${index}`] = 'x'.repeat(100);
    }

    const root = resource('chain-0', {
      config: z.object({ tag: z.string() }),
      create: ({ config }) => Result.ok({ depth: 0, tag: config.tag }),
    });

    let current: AnyResource = root;
    for (let depth = 1; depth <= 25; depth += 1) {
      const upstream = current;
      current = resource(`chain-${depth}`, {
        create: ({ resources }) => {
          const prev = resources.prev as { depth: number; tag: string };
          return Result.ok({ depth, tag: prev.tag });
        },
        resources: { prev: upstream },
      });
    }

    const ctx = createTrailContext({ cwd: '/workspace/dag-deep-chain', env });
    const first = await createResources(
      { resources: [current] },
      ctx,
      undefined,
      {
        'chain-0': { tag: 'one' },
      }
    );
    const second = await createResources(
      { resources: [current] },
      ctx,
      undefined,
      { 'chain-0': { tag: 'two' } }
    );
    expect(first.isOk() && second.isOk()).toBe(true);
    if (first.isOk() && second.isOk()) {
      expect(current.from(first.value.ctx)).toEqual({ depth: 25, tag: 'one' });
      expect(current.from(second.value.ctx)).toEqual({ depth: 25, tag: 'two' });
      await first.value.release();
      await second.value.release();
    }

    const drainedOne = await drainResources([current], ctx, {
      'chain-0': { tag: 'one' },
    });
    const drainedTwo = await drainResources([current], ctx, {
      'chain-0': { tag: 'two' },
    });
    expect(drainedOne.isOk()).toBe(true);
    expect(drainedTwo.isOk()).toBe(true);
  });

  test('scheduler shutdown drains active resources cleanly even when an unused resource has bigint config', async () => {
    const disposed: string[] = [];

    const activePool = resource('sched-pool', {
      create: () => Result.ok({ open: true }),
      dispose: () => {
        disposed.push('sched-pool');
      },
    });

    const unusedBigInt = resource('sched-unused-bigint', {
      config: z.object({ limit: z.bigint() }).default({ limit: 42n }),
      create: ({ config }) => Result.ok({ limit: config.limit }),
    });

    const tick = schedule('schedule.tick', {
      cron: '* * * * *',
      input: {},
      timezone: 'UTC',
    });

    const job = trail('sched.job', {
      implementation: (_input, trailCtx) => {
        activePool.from(trailCtx);
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      on: [tick],
      output: z.object({ ok: z.boolean() }),
      resources: [activePool],
    });

    const graph = topo('sched-bigint-app', { activePool, job, unusedBigInt });
    let triggerHandler: (() => Promise<void>) | undefined;
    const runtime = createScheduleRuntime(graph, {
      cron: (_cron, handler) => {
        triggerHandler = async () => {
          await handler();
        };
        return {
          stop() {
            return this;
          },
          unref() {
            return this;
          },
        };
      },
    });

    await runtime.start();
    expect(triggerHandler).toBeDefined();
    await triggerHandler?.();

    const stopped = await runtime.stop();
    expect(stopped.isOk()).toBe(true);
    expect(disposed).toEqual(['sched-pool']);
  });

  test('rollback preserves a newly created upstream if a concurrent caller cached a dependent on it', async () => {
    let aDisposed = false;
    const b1Started = Promise.withResolvers<undefined>();
    const waitToFailB1 = Promise.withResolvers<undefined>();

    const sharedA = resource('rb-conc-a', {
      create: () => Result.ok({ closed: false }),
      dispose: (instance) => {
        instance.closed = true;
        aDisposed = true;
      },
    });

    const failingB1 = resource('rb-conc-b1', {
      create: async ({ resources }) => {
        expect(resources.a.closed).toBe(false);
        b1Started.resolve();
        await waitToFailB1.promise;
        return Result.err(new InternalError('b1 failed'));
      },
      resources: { a: sharedA },
    });

    const healthyB2 = resource('rb-conc-b2', {
      create: ({ resources }) => Result.ok({ a: resources.a }),
      resources: { a: sharedA },
    });

    const ctx = createTrailContext({ cwd: '/workspace/dag-rollback-conc' });
    const call1Promise = createResources({ resources: [failingB1] }, ctx);
    await b1Started.promise;

    // Concurrent Call 2 reuses cached A, caches B2 (retaining A), and releases its leases.
    const call2 = await createResources({ resources: [healthyB2] }, ctx);
    expect(call2.isOk()).toBe(true);
    if (call2.isErr()) {
      return;
    }
    await call2.value.release();

    // Now Call 1 fails and rolls back — A must remain open because B2 still retains it.
    waitToFailB1.resolve();
    const call1 = await call1Promise;
    expect(call1.isErr()).toBe(true);
    expect(aDisposed).toBe(false);
    expect(healthyB2.from(call2.value.ctx).a.closed).toBe(false);

    // Draining B2 now releases the last dependent and disposes A cleanly.
    const drained = await drainResources([healthyB2], ctx);
    expect(drained.isOk()).toBe(true);
    expect(aDisposed).toBe(true);
  });

  describe('a singleton that depends on a resource its composing trail declares', () => {
    test('is cached for its own config when two configs share an upstream value', async () => {
      const name = 'shared-upstream';
      const value = { kind: 'shared' };
      const created: string[] = [];
      const pool = resource(`${name}.pool`, {
        config: z.object({ region: z.string() }),
        create: () => Result.ok(value),
      });
      const cache = resource(`${name}.cache`, {
        create: () => {
          created.push('cache');
          return Result.ok({ serial: created.length });
        },
        resources: { pool },
      });
      const lookup = trail(`${name}.lookup`, {
        implementation: (_input, ctx) =>
          Result.ok({ serial: cache.from(ctx).serial }),
        input: z.object({}),
        intent: 'read',
        output: z.object({ serial: z.number() }),
        resources: [cache],
        visibility: 'internal',
      });
      const sweep = trail(`${name}.sweep`, {
        composes: [lookup],
        implementation: async (_input, ctx) => await ctx.compose(lookup, {}),
        input: z.object({}),
        intent: 'read',
        output: z.object({ serial: z.number() }),
        resources: [pool],
      });
      const app = topo(name, { cache, lookup, pool, sweep });
      const ctx = createTrailContext({ cwd: `/workspace/${name}` });
      const configFor = (region: string) => ({ [pool.id]: { region } });

      const serials: number[] = [];
      for (const region of ['a', 'b']) {
        const result = await executeTrail(
          sweep,
          {},
          { configValues: configFor(region), ctx, topo: app }
        );
        serials.push(result.unwrap().serial);
      }
      expect(serials).toEqual([1, 2]);

      const drained = await drainResources([cache, pool], ctx, configFor('b'));
      expect(drained.unwrap().evicted).toEqual([cache.id, pool.id]);
    });

    /**
     * `cache` depends on `pool`. `lookup` uses `cache` and is composed three
     * times by `sweep`, which may or may not declare `pool` itself.
     */
    const runSweep = async (
      name: string,
      parentResources: 'none' | 'pool' | 'cache',
      poolOverride?: { readonly kind: string }
    ) => {
      const events: string[] = [];
      let made = 0;
      const pool = resource(`${name}.pool`, {
        create: () => Result.ok({ kind: 'real' }),
      });
      const cache = resource(`${name}.cache`, {
        create: ({ resources }) => {
          made += 1;
          events.push(`create:${made.toString()}:${resources.pool.kind}`);
          return Result.ok({ hits: new Set<string>(), serial: made });
        },
        dispose: (instance) => {
          events.push(`dispose:${instance.serial.toString()}`);
        },
        resources: { pool },
      });
      const lookup = trail(`${name}.lookup`, {
        implementation: (input, ctx) => {
          const instance = cache.from(ctx);
          instance.hits.add(input.key);
          return Result.ok({
            remembered: instance.hits.size,
            serial: instance.serial,
          });
        },
        input: z.object({ key: z.string() }),
        intent: 'read',
        output: z.object({ remembered: z.number(), serial: z.number() }),
        resources: [cache],
        visibility: 'internal',
      });
      const declared: Record<typeof parentResources, AnyResource[]> = {
        cache: [cache],
        none: [],
        pool: [pool],
      };
      const sweep = trail(`${name}.sweep`, {
        composes: [lookup],
        implementation: async (_input, ctx) => {
          const seen: { remembered: number; serial: number }[] = [];
          for (const key of ['a', 'b', 'c']) {
            const result = await ctx.compose(lookup, { key });
            if (result.isErr()) {
              return result;
            }
            seen.push(result.value);
          }
          return Result.ok({ seen });
        },
        input: z.object({}),
        intent: 'read',
        output: z.object({
          seen: z.array(
            z.object({ remembered: z.number(), serial: z.number() })
          ),
        }),
        resources: declared[parentResources],
      });
      const app = topo(name, { cache, lookup, pool, sweep });
      const result = await executeTrail(
        sweep,
        {},
        {
          ctx: {
            cwd: `/workspace/${name}`,
            ...(poolOverride === undefined
              ? {}
              : { extensions: { [pool.id]: poolOverride } }),
          },
          topo: app,
        }
      );
      return { events, seen: result.unwrap().seen };
    };

    const shared = {
      events: ['create:1:real'],
      seen: [
        { remembered: 1, serial: 1 },
        { remembered: 2, serial: 1 },
        { remembered: 3, serial: 1 },
      ],
    };

    test('is created once when the composing trail declares nothing', async () => {
      expect(await runSweep('inherit-none', 'none')).toEqual(shared);
    });

    test('is created once when the composing trail declares the dependency', async () => {
      expect(await runSweep('inherit-pool', 'pool')).toEqual(shared);
    });

    test('is created once when the composing trail declares the singleton itself', async () => {
      expect(await runSweep('inherit-cache', 'cache')).toEqual(shared);
    });

    test('is still built per run when the caller overrides the dependency', async () => {
      const { events, seen } = await runSweep('inherit-override', 'pool', {
        kind: 'override',
      });
      expect(seen.map((entry) => entry.remembered)).toEqual([1, 1, 1]);
      expect(events).toEqual([
        'create:1:override',
        'dispose:1',
        'create:2:override',
        'dispose:2',
        'create:3:override',
        'dispose:3',
      ]);
    });
  });
});
