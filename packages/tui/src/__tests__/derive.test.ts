import { describe, expect, test } from 'bun:test';

import { PermitError, Result, topo, trail } from '@ontrails/core';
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

  test('keeps the surface permit authoritative over invocation options', async () => {
    const protectedTrail = trail('protected.read', {
      implementation: (_input, ctx) => Result.ok(ctx.permit?.id),
      input: z.object({}),
      permit: { scopes: ['account:read'] },
    });
    const graph = topo('permit', { protectedTrail });
    const denied = deriveTuiTrailAction(graph, protectedTrail);
    const denial = await denied.invoke({});
    expect(denial.error).toBeInstanceOf(PermitError);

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
    expect(result.error.message).toContain('not available on the tui surface');
  });
});
