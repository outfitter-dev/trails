/* oxlint-disable require-await -- layer wrappers satisfy async interfaces without awaiting */
import { describe, expect, test } from 'bun:test';

import { z } from 'zod';

import { PermitError } from '../errors';
import { executeTrail } from '../execute';
import type { Layer } from '../layer';
import { Result } from '../result';
import { signal } from '../signal';
import { topo } from '../topo';
import { trail } from '../trail';
import type { BasePermit, TrailContext } from '../types';

// A layer that hands the rest of the run a narrower context: fewer scopes, a
// tenant, and a deadline that has already passed.
const widePermit: BasePermit = {
  actors: [],
  id: 'permit-wide',
  scopes: ['account:read', 'account:admin'],
};

const narrowingLayer: Layer = {
  name: 'narrow',
  wrap(_trail, impl) {
    return async (input, ctx) => {
      const expired = new AbortController();
      expired.abort();
      return await impl(input, {
        ...ctx,
        abortSignal: expired.signal,
        extensions: { ...ctx.extensions, tenant: 'acme' },
        permit:
          ctx.permit === undefined
            ? undefined
            : { ...ctx.permit, scopes: ['account:read'] },
      });
    };
  },
};

const tenantLayer = (name: string, tenant: string): Layer => ({
  name,
  wrap: (_trail, impl) => async (input, ctx) =>
    await impl(input, {
      ...ctx,
      extensions: { ...ctx.extensions, tenant },
    }),
});

interface Seen {
  readonly aborted: boolean;
  readonly scopes: readonly string[] | undefined;
  readonly tenant: unknown;
}

const observe = (ctx: TrailContext): Seen => ({
  aborted: ctx.abortSignal.aborted,
  scopes: ctx.permit?.scopes,
  tenant: ctx.extensions?.['tenant'],
});

const seenSchema = z.object({
  aborted: z.boolean(),
  scopes: z.array(z.string()).optional(),
  tenant: z.unknown(),
});

const narrowed: Seen = {
  aborted: true,
  scopes: ['account:read'],
  tenant: 'acme',
};

const inspect = trail('layerctx.inspect', {
  implementation: (_input, ctx) => Result.ok(observe(ctx)),
  input: z.object({}),
  intent: 'read',
  output: seenSchema,
  visibility: 'internal',
});

let adminRuns = 0;
const admin = trail('layerctx.admin', {
  implementation: () => {
    adminRuns += 1;
    return Result.ok({ ok: true });
  },
  input: z.object({}),
  output: z.object({ ok: z.boolean() }),
  permit: { scopes: ['account:admin'] },
  visibility: 'internal',
});

/** How the caller hands over its permit: both must behave the same. */
const permitSources = [
  ['the permit option', { permit: widePermit }],
  ['ctx.permit', { ctx: { permit: widePermit } }],
] as const;

describe('a layer that changes the context', () => {
  describe.each(permitSources)('with %s', (_name, permitOptions) => {
    test('ctx.compose runs the child with the changed context', async () => {
      adminRuns = 0;
      const parent = trail('layerctx.parent', {
        composes: [inspect, admin],
        implementation: async (_input, ctx) => {
          const own = observe(ctx);
          const child = await ctx.compose(inspect, {});
          const refused = await ctx.compose(admin, {});
          return Result.ok({
            child: child.isOk() ? child.value : undefined,
            own,
            refused: refused.isErr() ? refused.error : undefined,
          });
        },
        input: z.object({}),
        layers: [narrowingLayer],
        output: z.object({
          child: seenSchema.optional(),
          own: seenSchema,
          refused: z.instanceof(Error).optional(),
        }),
      });
      const app = topo('layerctx-compose', { admin, inspect, parent });

      const result = await executeTrail(
        parent,
        {},
        { ...permitOptions, topo: app }
      );

      const value = result.unwrap();
      expect(value.own).toEqual(narrowed);
      expect(value.child).toEqual(narrowed);
      expect(value.refused).toBeInstanceOf(PermitError);
      expect(value.refused?.message).toBe('Missing scopes: account:admin');
      expect(adminRuns).toBe(0);
    });

    test('a batch compose runs every branch with the changed context', async () => {
      adminRuns = 0;
      const parent = trail('layerctx.batch-parent', {
        composes: [inspect, admin],
        implementation: async (_input, ctx) => {
          const [child, refused] = await ctx.compose([
            [inspect, {}],
            [admin, {}],
          ]);
          return Result.ok({
            child: child?.isOk() ? child.value : undefined,
            refused: refused?.isErr() ? refused.error : undefined,
          });
        },
        input: z.object({}),
        layers: [narrowingLayer],
        output: z.object({
          child: z.unknown(),
          refused: z.instanceof(Error).optional(),
        }),
      });
      const app = topo('layerctx-batch', { admin, inspect, parent });

      const result = await executeTrail(
        parent,
        {},
        { ...permitOptions, topo: app }
      );

      const value = result.unwrap();
      expect(value.child).toEqual(narrowed);
      expect(value.refused).toBeInstanceOf(PermitError);
      expect(adminRuns).toBe(0);
    });

    test('ctx.fire runs consumers with the changed context', async () => {
      const changed = signal('layerctx.changed', {
        payload: z.object({ id: z.string() }),
      });
      const seen: Seen[] = [];
      let adminConsumerRuns = 0;
      const watcher = trail('layerctx.watcher', {
        implementation: (_input, ctx) => {
          seen.push(observe(ctx));
          return Result.ok({ ok: true });
        },
        input: z.object({ id: z.string() }),
        on: [changed],
      });
      const adminWatcher = trail('layerctx.admin-watcher', {
        implementation: () => {
          adminConsumerRuns += 1;
          return Result.ok({ ok: true });
        },
        input: z.object({ id: z.string() }),
        on: [changed],
        permit: { scopes: ['account:admin'] },
      });
      const producer = trail('layerctx.producer', {
        fires: [changed],
        implementation: async (_input, ctx) => {
          await ctx.fire?.(changed, { id: 'one' });
          return Result.ok({ ok: true });
        },
        input: z.object({}),
        layers: [narrowingLayer],
        output: z.object({ ok: z.boolean() }),
      });
      const app = topo('layerctx-fire', {
        adminWatcher,
        changed,
        producer,
        watcher,
      });

      const result = await executeTrail(
        producer,
        {},
        { ...permitOptions, topo: app }
      );

      expect(result.isOk()).toBe(true);
      expect(seen).toEqual([narrowed]);
      expect(adminConsumerRuns).toBe(0);
    });
  });

  test('the innermost layer decides what a composed trail receives', async () => {
    const parent = trail('layerctx.nested-parent', {
      composes: [inspect],
      implementation: async (_input, ctx) => await ctx.compose(inspect, {}),
      input: z.object({}),
      layers: [tenantLayer('outer', 'outer'), tenantLayer('inner', 'inner')],
      output: seenSchema,
    });
    const app = topo('layerctx-nested', { inspect, parent });

    const result = await executeTrail(parent, {}, { topo: app });

    expect(result.unwrap().tenant).toBe('inner');
  });

  test('a compose function the caller supplied is left in place', async () => {
    const calls: string[] = [];
    const parent = trail('layerctx.supplied-parent', {
      composes: [inspect],
      implementation: async (_input, ctx) => await ctx.compose(inspect, {}),
      input: z.object({}),
      layers: [narrowingLayer],
      output: z.object({ stubbed: z.boolean() }),
    });

    const result = await executeTrail(
      parent,
      {},
      {
        ctx: {
          compose: (async (target: { id: string }) => {
            calls.push(target.id);
            return Result.ok({ stubbed: true });
          }) as TrailContext['compose'],
        },
      }
    );

    expect(result.unwrap()).toEqual({ stubbed: true });
    expect(calls).toEqual(['layerctx.inspect']);
  });
});

const stuck = async (): Promise<'stuck'> => {
  await Bun.sleep(1000);
  return 'stuck';
};

describe("a composed trail and its parent's signal consumers", () => {
  const buildApp = (batch: boolean) => {
    const order: string[] = [];
    const composedReturned = Promise.withResolvers<undefined>();
    const changed = signal('composewait.changed', {
      payload: z.object({}),
    });
    const slowConsumer = trail('composewait.slow-consumer', {
      implementation: async () => {
        await composedReturned.promise;
        order.push('consumer');
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      on: [changed],
      output: z.object({ ok: z.boolean() }),
    });
    const child = trail('composewait.child', {
      implementation: () => {
        order.push('child');
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
      visibility: 'internal',
    });
    const parent = trail('composewait.parent', {
      composes: [child],
      fires: [changed],
      implementation: async (_input, ctx) => {
        // Fire without waiting, then compose. The consumer finishes only
        // after the composed trail has returned.
        const fired = ctx.fire?.(changed, {});
        await (batch ? ctx.compose([[child, {}]]) : ctx.compose(child, {}));
        order.push('composed');
        composedReturned.resolve();
        await fired;
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
    });
    const app = topo('composewait', { changed, child, parent, slowConsumer });
    return { app, order, parent };
  };

  test.each([
    ['ctx.compose()', false],
    ['a compose batch', true],
  ])('%s returns without waiting for them', async (_name, batch) => {
    const { app, order, parent } = buildApp(batch);

    const result = await Promise.race([
      executeTrail(parent, {}, { topo: app }),
      stuck(),
    ]);

    expect(result).not.toBe('stuck');
    expect(order).toEqual(['child', 'composed', 'consumer']);
  });
});

describe('a layered trail and the signal consumers it fired', () => {
  test.each([
    ['the trail has a layer', [tenantLayer('tenant', 'acme')]],
    [
      'the trail has two layers',
      [tenantLayer('outer', 'acme'), tenantLayer('inner', 'acme')],
    ],
    ['the trail has no layer', []],
  ])('the run ends after them when %s', async (_name, layers) => {
    const order: string[] = [];
    const changed = signal('layerwait.changed', { payload: z.object({}) });
    const slowConsumer = trail('layerwait.slow-consumer', {
      implementation: async () => {
        await Bun.sleep(20);
        order.push('consumer');
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      on: [changed],
      output: z.object({ ok: z.boolean() }),
    });
    const producer = trail('layerwait.producer', {
      fires: [changed],
      implementation: async (_input, ctx) => {
        // Firing starts the consumer; the run itself has to wait for it.
        await ctx.fire?.(changed, {});
        order.push('producer');
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      layers,
      output: z.object({ ok: z.boolean() }),
    });
    const app = topo('layerwait', { changed, producer, slowConsumer });

    const result = await executeTrail(producer, {}, { topo: app });
    order.push('returned');

    expect(result.isOk()).toBe(true);
    expect(order).toEqual(['producer', 'consumer', 'returned']);
  });
});
