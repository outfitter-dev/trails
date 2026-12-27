/**
 * Incident lifecycle — the reactive consumers of probe transition signals.
 *
 * `incident.open` reacts to `probe.failed`, `incident.resolve` reacts to
 * `probe.recovered`. Incidents track transitions, not probes: a check that
 * keeps failing while already down produces no new signal, and even a
 * repeated `probe.failed` payload dedupes against the already-open incident.
 * Both lifecycle trails compose `notify.dispatch`.
 *
 * On Workers two sweeps can overlap, so a check can go down and up while the
 * two handlers run side by side. Each handler therefore ends by comparing its
 * incident with the check, in `followCheck`.
 */

import { NotFoundError, Result, trail } from '@ontrails/core';
import type { ComposeFn, TrailContext, TrailsError } from '@ontrails/core';
import { z } from 'zod';

import {
  probeFailed,
  probeRecovered,
  probeTransitionPayloadSchema,
} from '../signals/probe-signals.js';
import { amend, amendAgain } from '../amend.js';
import { db } from '../resources/db.js';
import { incidentSchema } from '../store.js';
import type { Incident } from '../store.js';

import { dispatchNotification } from './notify.js';

const ADMIN_SCOPES = ['lookout:admin'] as const;

const openIncidentsFor = async (
  ctx: TrailContext,
  checkId: string
): Promise<readonly Incident[]> => {
  const incidents = await db.from(ctx).incidents.list({ checkId });
  return incidents.filter((incident) => incident.status !== 'resolved');
};

const MAX_SETTLE_ROUNDS = 5;

const isResolved = (incident: Incident): boolean =>
  incident.status === 'resolved';

const reopen = (incident: Incident): Partial<Incident> => ({
  resolvedAt: null,
  status: incident.acknowledgedBy === null ? 'open' : 'acknowledged',
});

const resolveAt =
  (at: string) =>
  (incident: Incident): Partial<Incident> => ({
    resolvedAt: incident.resolvedAt ?? at,
    status: 'resolved',
  });

const settleInput = z.object({
  at: z.string().describe('When the check recovered'),
  id: z.string().describe('Incident id'),
  resolved: z.boolean().describe('Resolve the incident, or reopen it'),
});

const settleOutput = z.object({
  changed: z.boolean(),
  incident: incidentSchema,
});

const settle = async (
  input: z.output<typeof settleInput>,
  ctx: TrailContext
): Promise<Result<z.output<typeof settleOutput>, TrailsError>> => {
  const { incidents } = db.from(ctx);
  const current = await incidents.get(input.id);
  if (current !== null && isResolved(current) === input.resolved) {
    return Result.ok({ changed: false, incident: current });
  }
  const amended = await amend(
    incidents,
    { id: input.id, kind: 'Incident' },
    input.resolved ? resolveAt(input.at) : reopen
  );
  return amended.map(({ previous, row }) => ({
    changed: isResolved(previous) !== input.resolved,
    incident: row,
  }));
};

export const settleIncident = trail('incident.settle', {
  description:
    'Resolve or reopen one incident, and say whether that changed it.',
  detours: [amendAgain(settle)],
  examples: [
    {
      description: 'Resolving the seeded demo incident changes it',
      expectedMatch: { changed: true },
      input: {
        at: '2026-07-01T03:20:00.000Z',
        id: 'inc_demo',
        resolved: true,
      },
      name: 'Settle an open incident',
    },
    {
      description: 'Unknown ids return NotFoundError',
      error: 'NotFoundError',
      input: {
        at: '2026-07-01T03:20:00.000Z',
        id: 'inc_missing',
        resolved: true,
      },
      name: 'Settle a missing incident',
    },
  ],
  implementation: settle,
  input: settleInput,
  intent: 'write',
  output: settleOutput,
  resources: [db],
  visibility: 'internal',
});

/**
 * Write the incident as `intended`, then read the check again. When the check
 * moved on in the meantime, follow it. A later change of the check has its own
 * handler, which sees what this one wrote. An incident is not reopened when
 * the new outage already has one of its own.
 *
 * `resolvedHere` is false when the other handler resolved the incident, so
 * only one of them notifies.
 */
const followCheck = async (
  ctx: TrailContext & { readonly compose: ComposeFn },
  opened: Incident,
  intended: 'open' | 'resolved',
  at: string
): Promise<Result<{ incident: Incident; resolvedHere: boolean }, Error>> => {
  const store = db.from(ctx);
  let incident = opened;
  let resolvedHere = false;
  let resolving = intended === 'resolved';
  for (let round = 0; round < MAX_SETTLE_ROUNDS; round += 1) {
    const settled = await ctx.compose(settleIncident, {
      at,
      id: opened.id,
      resolved: resolving,
    });
    if (settled.isErr()) {
      return settled;
    }
    ({ incident } = settled.value);
    if (settled.value.changed) {
      resolvedHere = resolving;
    }
    const check = await store.checks.get(opened.checkId);
    if (check?.state !== (resolving ? 'down' : 'up')) {
      break;
    }
    const others = resolving ? await openIncidentsFor(ctx, opened.checkId) : [];
    if (others.length > 0) {
      break;
    }
    resolving = !resolving;
  }
  return Result.ok({ incident, resolvedHere });
};

// ---------------------------------------------------------------------------
// incident.open — on: probe.failed
// ---------------------------------------------------------------------------

export const openIncident = trail('incident.open', {
  composes: [dispatchNotification, settleIncident],
  description:
    'Open an incident when a check transitions to down; dedupes when one is already open.',
  examples: [
    {
      description: 'A fresh up→down transition opens an incident and notifies',
      expectedMatch: { deduped: false, notified: true },
      input: {
        at: '2026-07-01T03:12:00.000Z',
        checkId: 'chk_steady',
        checkName: 'steady',
        failureReason: 'upstream answered 503',
        probeId: 'prb_1',
        url: 'http://localhost:4090/steady',
      },
      name: 'Open an incident',
    },
    {
      description:
        'A failure signal for a check with an open incident dedupes to a no-op',
      expectedMatch: { deduped: true, notified: false },
      input: {
        at: '2026-07-01T03:13:00.000Z',
        checkId: 'chk_retired',
        checkName: 'retired',
        failureReason: 'upstream answered 503',
        probeId: 'prb_2',
        url: 'http://localhost:4090/flaky',
      },
      name: 'Dedupe against an open incident',
    },
  ],
  implementation: async (input, ctx) => {
    const [existing] = await openIncidentsFor(ctx, input.checkId);
    if (existing) {
      // Transition dedupe: a failure signal for an already-open incident is
      // a no-op, never a second incident.
      return Result.ok({ deduped: true, incident: existing, notified: false });
    }
    const opened = await db.from(ctx).incidents.upsert({
      acknowledgedBy: null,
      checkId: input.checkId,
      openedAt: input.at,
      probeCount: 1,
      resolvedAt: null,
      status: 'open',
    });
    const notify = await ctx.compose(dispatchNotification, {
      incidentId: opened.id,
      kind: 'opened',
      message: `check "${input.checkName}" is down (${input.failureReason ?? 'unknown reason'})`,
    });
    // The check may have recovered while the notification went out. When it is
    // still down, a recovery that follows has its own handler, and writing the
    // incident here could undo what that one wrote.
    const check = await db.from(ctx).checks.get(input.checkId);
    if (check?.state === 'down') {
      return Result.ok({
        deduped: false,
        incident: opened,
        notified: notify.isOk(),
      });
    }
    const settled = await followCheck(
      ctx,
      opened,
      check?.state === 'up' ? 'resolved' : 'open',
      new Date().toISOString()
    );
    if (settled.isErr()) {
      return settled;
    }
    if (settled.value.resolvedHere) {
      await ctx.compose(dispatchNotification, {
        incidentId: opened.id,
        kind: 'resolved',
        message: `check "${input.checkName}" recovered`,
      });
    }
    return Result.ok({
      deduped: false,
      incident: settled.value.incident,
      notified: notify.isOk(),
    });
  },
  input: probeTransitionPayloadSchema,
  intent: 'write',
  on: [probeFailed],
  output: z.object({
    deduped: z.boolean(),
    incident: incidentSchema,
    notified: z.boolean(),
  }),
  resources: [db],
  visibility: 'internal',
});

// ---------------------------------------------------------------------------
// incident.resolve — on: probe.recovered
// ---------------------------------------------------------------------------

export const resolveIncident = trail('incident.resolve', {
  composes: [dispatchNotification, settleIncident],
  description: 'Resolve the open incident when a check transitions back to up.',
  examples: [
    {
      description: 'A down→up transition resolves the open incident',
      expectedMatch: { notified: true, resolved: true },
      input: {
        at: '2026-07-01T03:20:00.000Z',
        checkId: 'chk_retired',
        checkName: 'retired',
        failureReason: null,
        probeId: 'prb_3',
        url: 'http://localhost:4090/steady',
      },
      name: 'Resolve an incident',
    },
    {
      description: 'A recovery with no open incident is a no-op',
      expectedMatch: { notified: false, resolved: false },
      input: {
        at: '2026-07-01T03:21:00.000Z',
        checkId: 'chk_steady',
        checkName: 'steady',
        failureReason: null,
        probeId: 'prb_4',
        url: 'http://localhost:4090/steady',
      },
      name: 'Recovery without an incident',
    },
  ],
  implementation: async (input, ctx) => {
    // Handlers that overlap can leave a check with two. A recovery ends both.
    const [existing, ...duplicates] = await openIncidentsFor(
      ctx,
      input.checkId
    );
    if (!existing) {
      return Result.ok({ incident: null, notified: false, resolved: false });
    }
    for (const duplicate of duplicates) {
      const ended = await ctx.compose(settleIncident, {
        at: input.at,
        id: duplicate.id,
        resolved: true,
      });
      if (ended.isErr()) {
        return ended;
      }
    }
    const settled = await followCheck(ctx, existing, 'resolved', input.at);
    if (settled.isErr()) {
      return settled;
    }
    const { incident, resolvedHere } = settled.value;
    if (!resolvedHere) {
      return Result.ok({ incident, notified: false, resolved: false });
    }
    const notify = await ctx.compose(dispatchNotification, {
      incidentId: incident.id,
      kind: 'resolved',
      message: `check "${input.checkName}" recovered`,
    });
    return Result.ok({ incident, notified: notify.isOk(), resolved: true });
  },
  input: probeTransitionPayloadSchema,
  intent: 'write',
  on: [probeRecovered],
  output: z.object({
    incident: incidentSchema.nullable(),
    notified: z.boolean(),
    resolved: z.boolean(),
  }),
  resources: [db],
  visibility: 'internal',
});

// ---------------------------------------------------------------------------
// incident.list / incident.get / incident.acknowledge
// ---------------------------------------------------------------------------

export const listIncidents = trail('incident.list', {
  description: 'List incidents, newest first.',
  examples: [
    {
      description: 'The demo store seeds one open incident',
      expectedMatch: { total: 1 },
      input: {},
      name: 'List incidents',
    },
  ],
  implementation: async (input, ctx) => {
    const filters =
      input.status === undefined ? undefined : { status: input.status };
    const incidents = await db.from(ctx).incidents.list(filters);
    const sorted = [...incidents].toSorted((a, b) =>
      b.openedAt.localeCompare(a.openedAt)
    );
    return Result.ok({ incidents: sorted, total: sorted.length });
  },
  input: z.object({
    status: z
      .enum(['open', 'acknowledged', 'resolved'])
      .optional()
      .describe('Filter by incident status'),
  }),
  intent: 'read',
  output: z.object({
    incidents: z.array(incidentSchema),
    total: z.number().int(),
  }),
  permit: 'public',
  resources: [db],
});

export const getIncident = trail('incident.get', {
  description: 'Show one incident by id.',
  examples: [
    {
      description: 'Look up the seeded demo incident',
      expectedMatch: { checkId: 'chk_retired', id: 'inc_demo' },
      input: { id: 'inc_demo' },
      name: 'Get an incident',
    },
    {
      description: 'Unknown ids return NotFoundError',
      error: 'NotFoundError',
      input: { id: 'inc_missing' },
      name: 'Get a missing incident',
    },
  ],
  implementation: async (input, ctx) => {
    const incident = await db.from(ctx).incidents.get(input.id);
    if (!incident) {
      return Result.err(new NotFoundError(`Incident "${input.id}" not found`));
    }
    return Result.ok(incident);
  },
  input: z.object({
    id: z.string().describe('Incident id'),
  }),
  intent: 'read',
  output: incidentSchema,
  permit: 'public',
  resources: [db],
});

const acknowledgeInput = z.object({
  by: z.string().optional().describe('Who is acknowledging'),
  id: z.string().describe('Incident id'),
});

const acknowledge = async (
  input: z.output<typeof acknowledgeInput>,
  ctx: TrailContext
): Promise<Result<Incident, TrailsError>> => {
  const acknowledgedBy = input.by ?? ctx.permit?.id ?? 'operator';
  const amended = await amend(
    db.from(ctx).incidents,
    { id: input.id, kind: 'Incident' },
    (current) => ({
      acknowledgedBy,
      status: isResolved(current)
        ? ('resolved' as const)
        : ('acknowledged' as const),
    })
  );
  return amended.map(({ row }) => row);
};

export const acknowledgeIncident = trail('incident.acknowledge', {
  description: 'Acknowledge an incident so on-call knows it is being handled.',
  detours: [amendAgain(acknowledge)],
  examples: [
    {
      description: 'Acknowledge the seeded demo incident',
      expectedMatch: { id: 'inc_demo', status: 'acknowledged' },
      input: { by: 'matt', id: 'inc_demo' },
      name: 'Acknowledge an incident',
    },
  ],
  implementation: acknowledge,
  input: acknowledgeInput,
  intent: 'write',
  output: incidentSchema,
  permit: { scopes: ADMIN_SCOPES },
  resources: [db],
});
