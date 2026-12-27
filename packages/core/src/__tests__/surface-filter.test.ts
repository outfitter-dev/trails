import { describe, expect, test } from 'bun:test';

import { z } from 'zod';

import { Result } from '../result.js';
import {
  filterSurfaceTrails,
  matchesTrailPattern,
  matchesTrailSelection,
  shouldIncludeWebhookTrail,
} from '../surface-filter.js';
import { signal } from '../signal.js';
import { trail } from '../trail.js';
import { webhook } from '../webhook.js';

const orderPlaced = signal('order.placed', {
  payload: z.object({ orderId: z.string() }),
});

test('declared surface availability survives broad and explicit includes', () => {
  const local = trail('account.login', {
    allowedSurfaces: ['cli'],
    implementation: () => Result.ok({ ok: true }),
    input: z.object({}),
  });
  expect(filterSurfaceTrails([local], { surface: 'cli' })).toEqual([local]);
  for (const surface of ['http', 'mcp', 'jsonRpc'] as const) {
    expect(filterSurfaceTrails([local], { include: ['**'], surface })).toEqual(
      []
    );
    expect(
      filterSurfaceTrails([local], { include: [local.id], surface })
    ).toEqual([]);
  }
  expect(filterSurfaceTrails([local])).toEqual([local]);
  expect(filterSurfaceTrails([local], { surface: 'library' })).toEqual([]);
});

test('tui is a typed availability boundary without widening other surfaces', () => {
  const interactive = trail('account.dashboard', {
    allowedSurfaces: ['tui'],
    implementation: () => Result.ok({ ok: true }),
    input: z.object({}),
  });

  expect(filterSurfaceTrails([interactive], { surface: 'tui' })).toEqual([
    interactive,
  ]);
  expect(filterSurfaceTrails([interactive], { surface: 'cli' })).toEqual([]);
});

test('surface restrictions validate and normalize without mutating authored arrays', () => {
  const surfaces: ('http' | 'cli')[] = ['http', 'cli', 'cli'];
  const spec = { implementation: () => Result.ok(null), input: z.object({}) };
  const local = trail('account.local', { ...spec, allowedSurfaces: surfaces });
  expect(local.allowedSurfaces).toEqual(['cli', 'http']);
  expect(Object.isFrozen(local.allowedSurfaces)).toBe(true);
  expect(surfaces).toEqual(['http', 'cli', 'cli']);
  expect(() =>
    trail('invalid', { ...spec, allowedSurfaces: ['unknown' as 'cli'] })
  ).toThrow('unknown surface');
  expect(() =>
    trail('invalid', {
      ...spec,
      allowedSurfaces: 'cli' as unknown as readonly ['cli'],
    })
  ).toThrow('unknown surface');
  expect(
    filterSurfaceTrails([
      trail('unrestricted', { ...spec, allowedSurfaces: [] }),
    ])
  ).toHaveLength(1);
});

const publicTrail = trail('entity.show', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
  intent: 'read',
});

const nestedTrail = trail('entity.admin.audit', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
  intent: 'destroy',
});

const internalTrail = trail('entity.secret.rotate', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
  visibility: 'internal',
});

const legacyInternalTrail = trail('entity.legacy.rotate', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
  meta: { internal: true },
});

const bareEntityTrail = trail('entity', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
});

const otherTrail = trail('other', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
});

const consumerTrail = trail('notify.email', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
  on: [orderPlaced],
});

const webhookConsumerTrail = trail('payment.receive', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({ paymentId: z.string() }),
  on: [
    webhook('webhook.payment.received', {
      parse: z.object({ paymentId: z.string() }),
      path: '/webhooks/payment',
    }),
  ],
});

describe('matchesTrailPattern', () => {
  test('exact trail IDs match directly', () => {
    expect(matchesTrailPattern('entity.show', 'entity.show')).toBe(true);
  });

  test('* matches a single dotted segment', () => {
    expect(matchesTrailPattern('entity.show', 'entity.*')).toBe(true);
    expect(matchesTrailPattern('entity.admin.show', 'entity.*')).toBe(false);
  });

  test('? matches one character inside a dotted segment', () => {
    expect(matchesTrailPattern('entity.show', 'entity.????')).toBe(true);
    expect(matchesTrailPattern('entity.admin', 'entity.????')).toBe(false);
    expect(matchesTrailPattern('entity.admin.show', 'entity.????')).toBe(false);
  });

  test('** matches any remaining dotted depth', () => {
    expect(matchesTrailPattern('entity.admin.show', 'entity.**')).toBe(true);
    expect(matchesTrailPattern('entity.show', 'entity.**')).toBe(true);
  });

  test('** terminal segment matches entity and all descendants', () => {
    // Zero-remaining-segments case: bare parent matches entity.**.
    expect(matchesTrailPattern('entity', 'entity.**')).toBe(true);
    // One-remaining-segment case for completeness.
    expect(matchesTrailPattern('entity.read', 'entity.**')).toBe(true);
    // Sibling namespace must not match entity.**.
    expect(matchesTrailPattern('other', 'entity.**')).toBe(false);
  });
});

describe('filterSurfaceTrails', () => {
  describe('visibility defaults', () => {
    test('includes public trails by default', () => {
      expect(filterSurfaceTrails([publicTrail])).toEqual([publicTrail]);
    });

    test('excludes internal trails by default', () => {
      expect(filterSurfaceTrails([internalTrail])).toEqual([]);
    });

    test('does not expose internal trails for wildcard includes', () => {
      expect(
        filterSurfaceTrails([internalTrail], { include: ['entity.**'] })
      ).toEqual([]);
    });

    test('allows exact include to expose an internal trail', () => {
      expect(
        filterSurfaceTrails([internalTrail], {
          include: ['entity.secret.rotate'],
        })
      ).toEqual([internalTrail]);
    });

    test('legacy meta.internal is treated as internal visibility', () => {
      // Default filter: legacy internal trails must not leak out.
      expect(filterSurfaceTrails([legacyInternalTrail])).toEqual([]);

      // Wildcard include must also refuse to expose the legacy internal trail.
      expect(
        filterSurfaceTrails([legacyInternalTrail], { include: ['entity.**'] })
      ).toEqual([]);

      // Explicit exact-id include is the documented escape hatch.
      expect(
        filterSurfaceTrails([legacyInternalTrail], {
          include: ['entity.legacy.rotate'],
        })
      ).toEqual([legacyInternalTrail]);
    });
  });

  describe('include and exclude patterns', () => {
    test('exclude patterns remove matches before include narrowing', () => {
      expect(
        filterSurfaceTrails([publicTrail], {
          exclude: ['entity.*'],
          include: ['entity.show'],
        })
      ).toEqual([]);
    });

    test('include patterns narrow the visible trail set', () => {
      expect(
        filterSurfaceTrails([publicTrail, nestedTrail], {
          include: ['entity.**'],
        })
      ).toEqual([publicTrail, nestedTrail]);
      expect(
        filterSurfaceTrails([publicTrail, nestedTrail], {
          include: ['entity.*'],
        })
      ).toEqual([publicTrail]);
    });

    test('entity.** include matches bare entity and descendants', () => {
      // Regression guard for the ** terminal-segment zero-depth case.
      expect(
        filterSurfaceTrails([bareEntityTrail, publicTrail, otherTrail], {
          include: ['entity.**'],
        })
      ).toEqual([bareEntityTrail, publicTrail]);
    });
  });

  describe('intent filtering', () => {
    test('intent filtering narrows visible trails by behavior class', () => {
      expect(
        filterSurfaceTrails([publicTrail, nestedTrail], {
          intent: ['read'],
        })
      ).toEqual([publicTrail]);

      expect(
        filterSurfaceTrails([publicTrail, nestedTrail], {
          intent: ['destroy'],
        })
      ).toEqual([nestedTrail]);
    });

    test('intent filtering composes with glob include patterns using AND logic', () => {
      expect(
        filterSurfaceTrails([publicTrail, nestedTrail], {
          include: ['entity.**'],
          intent: ['read'],
        })
      ).toEqual([publicTrail]);
    });

    test('empty intent filters behave like no filter', () => {
      expect(
        filterSurfaceTrails([publicTrail, nestedTrail], {
          intent: [],
        })
      ).toEqual([publicTrail, nestedTrail]);
    });
  });

  describe('consumer trails', () => {
    test('consumer trails are never exposed on surfaces', () => {
      expect(
        filterSurfaceTrails([consumerTrail], {
          include: ['notify.email'],
        })
      ).toEqual([]);
    });

    test('webhook-activated trails are not exposed as direct surface routes', () => {
      expect(
        filterSurfaceTrails([webhookConsumerTrail], {
          include: ['payment.receive'],
        })
      ).toEqual([]);
    });
  });
});

describe('activated trails', () => {
  const hook = (id: string, extra: object = {}) =>
    trail(id, {
      implementation: () => Result.ok({}),
      input: z.object({}),
      on: [webhook(`webhook.${id}`, { parse: z.object({}), path: `/${id}` })],
      ...extra,
    });
  const internal = hook('orders.sync', { visibility: 'internal' });

  test('serve a webhook only on hosts that may show its trail', () => {
    expect(shouldIncludeWebhookTrail(hook('orders.paid'))).toBe(true);
    expect(
      shouldIncludeWebhookTrail(
        hook('orders.local', { allowedSurfaces: ['cli'] })
      )
    ).toBe(false);
    const plain = trail('orders.list', {
      implementation: () => Result.ok({}),
      input: z.object({}),
    });
    expect(shouldIncludeWebhookTrail(plain)).toBe(false);
  });

  test('serve an internal webhook only when include names it', () => {
    expect(shouldIncludeWebhookTrail(internal)).toBe(false);
    expect(shouldIncludeWebhookTrail(internal, { include: ['orders.*'] })).toBe(
      false
    );
    expect(
      shouldIncludeWebhookTrail(internal, { include: ['orders.sync'] })
    ).toBe(true);
  });

  test('select by exclude, include and intent alone', () => {
    expect(matchesTrailSelection(internal, {})).toBe(true);
    expect(matchesTrailSelection(internal, { include: [] })).toBe(true);
    expect(matchesTrailSelection(internal, { include: ['users.*'] })).toBe(
      false
    );
    expect(matchesTrailSelection(internal, { intent: ['read'] })).toBe(false);
    expect(
      matchesTrailSelection(internal, {
        exclude: ['orders.*'],
        include: ['orders.sync'],
      })
    ).toBe(false);
  });
});
