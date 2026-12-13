import { describe, expect, test } from 'bun:test';

import {
  getTraceSink,
  PermitError,
  registerTraceSink,
  Result,
  surfaceOverlay,
  SURFACE_KEY,
  SURFACE_LAYER_NAMES_KEY,
  topo,
  trail,
} from '@ontrails/core';
import type { TraceRecord } from '@ontrails/core';
import { z } from 'zod';

import { deriveTuiSurface, deriveTuiTrailAction } from '../derive.js';

const publicRead = trail('account.read', {
  description: 'Read the account',
  implementation: (input) => Result.ok({ id: input.id }),
  input: z.object({ id: z.string() }),
  intent: 'read',
  output: z.object({ id: z.string() }),
});

describe('deriveTuiSurface', () => {
  test('tags traces and records session layers under the TUI surface', async () => {
    const traceSink = getTraceSink();
    const records: TraceRecord[] = [];
    const identify = trail('session.identify', {
      implementation: (_input, ctx) => Result.ok(ctx.extensions),
      input: z.object({}),
      intent: 'read',
    });
    const graph = topo('session', { identify });
    const action = deriveTuiTrailAction(graph, identify, {
      context: { extensions: { [SURFACE_KEY]: 'cli', caller: 'test' } },
      layers: [
        { name: 'record', wrap: (_trail, implementation) => implementation },
      ],
    });
    registerTraceSink({
      write: (record) => {
        records.push(record);
      },
    });
    try {
      const result = await action.invoke({});
      expect(result.unwrap()).toMatchObject({
        [SURFACE_KEY]: 'tui',
        [SURFACE_LAYER_NAMES_KEY]: { tui: ['record'] },
        caller: 'test',
      });
      expect(
        records.some(
          (record) => record.surface === 'tui' && record.trailId === identify.id
        )
      ).toBe(true);
    } finally {
      registerTraceSink(traceSink);
    }
  });

  test('honors allowed surfaces, visibility, and exact internal includes', () => {
    const cliOnly = trail('account.cli', {
      allowedSurfaces: ['cli'],
      implementation: () => Result.ok(null),
      input: z.object({}),
    });
    const tuiOnly = trail('account.tui', {
      allowedSurfaces: ['tui'],
      implementation: () => Result.ok(null),
      input: z.object({}),
    });
    const internal = trail('account.internal', {
      implementation: () => Result.ok(null),
      input: z.object({}),
      visibility: 'internal',
    });
    const graph = topo('visibility', { cliOnly, internal, tuiOnly });

    const normal = deriveTuiSurface(graph).unwrap();
    expect(normal.actions.map(({ id }) => id)).toEqual(['account.tui']);
    const included = deriveTuiSurface(graph, {
      include: ['account.internal'],
    }).unwrap();
    expect(included.actions.map(({ id }) => id)).toEqual(['account.internal']);
  });

  test('derives palette labels and validates Zod input at invocation', async () => {
    const surface = deriveTuiSurface(topo('palette', { publicRead })).unwrap();
    expect(surface.palette[0]).toMatchObject({
      description: 'Read the account',
      id: 'account.read',
      label: 'Account › Read',
    });
    const invalid = await surface.actions[0]?.invoke({ id: 42 });
    expect(invalid?.isErr()).toBe(true);
  });

  test('renders app-authored palette metadata without hiding the action', () => {
    const hidden = trail('account.hidden', {
      implementation: () => Result.ok(null),
      input: z.object({}),
    });
    const surface = deriveTuiSurface(topo('palette', { hidden, publicRead }), {
      overlays: [
        surfaceOverlay({
          tui: {
            'account.hidden': { hidden: true, label: 'Hidden account' },
            'account.read': {
              label: 'Open account',
              section: 'Accounts',
              shortcut: 'a',
              tab: 'account',
              view: 'detail',
            },
          },
        }),
      ],
    }).unwrap();

    expect(surface.actions.map(({ id }) => id)).toEqual([
      'account.hidden',
      'account.read',
    ]);
    expect(surface.palette).toEqual([
      expect.objectContaining({
        id: 'account.read',
        label: 'Open account',
        section: 'Accounts',
        shortcut: 'a',
        tab: 'account',
        view: 'detail',
      }),
    ]);
  });

  test('rejects tui metadata for unknown or disallowed trails', () => {
    const cliOnly = trail('account.cli', {
      allowedSurfaces: ['cli'],
      implementation: () => Result.ok(null),
      input: z.object({}),
    });
    const graph = topo('palette', { cliOnly, publicRead });

    for (const trailId of ['account.missing', 'account.cli']) {
      const result = deriveTuiSurface(graph, {
        overlays: [
          surfaceOverlay({ tui: { [trailId]: { label: 'Invalid' } } }),
        ],
      });
      expect(result.isErr()).toBe(true);
      expect(result.isErr() && result.error.message).toContain(trailId);
    }
  });

  test('keeps the surface permit authoritative over invocation options', async () => {
    const protectedTrail = trail('protected.read', {
      implementation: (_input, ctx) => Result.ok(ctx.permit?.id),
      input: z.object({}),
      permit: { scopes: ['account:read'] },
    });
    const graph = topo('permit', { protectedTrail });
    const denied = deriveTuiTrailAction(graph, protectedTrail);
    const denial = await denied.invoke({});
    expect(denial.isErr() && denial.error).toBeInstanceOf(PermitError);

    const allowed = deriveTuiTrailAction(graph, protectedTrail, {
      permit: { actors: [], id: 'operator', scopes: ['account:read'] },
    });
    expect(await allowed.invoke({})).toEqual(Result.ok('operator'));
  });

  test('typed direct actions cannot bypass allowedSurfaces', async () => {
    const cliOnly = trail('cli.read', {
      allowedSurfaces: ['cli'],
      implementation: () => Result.ok('hidden'),
      input: z.object({}),
    });
    const action = deriveTuiTrailAction(topo('direct', { cliOnly }), cliOnly);

    const result = await action.invoke({});
    expect(result.isErr()).toBe(true);
    expect(result.isErr() && result.error.message).toContain(
      'not available on the tui surface'
    );
  });
});
