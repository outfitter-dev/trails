/**
 * Relay dispatch: the reactive core of junction.
 *
 * `webhook.receive` and `event.replay` fire `event.received`. Under Bun that
 * runs `relay.dispatch` directly. On Workers it runs `relay.enqueue`, which
 * sends the event to a queue, and the queue runs `relay.dispatch`, so the
 * sender gets its answer before any target is called. An event that could not
 * be queued or dispatched stays `received`, and `event.replay` sends it again.
 *
 * `relay.dispatch` matches the event against enabled routes and their
 * payload filters, and composes `delivery.send` once per matching route.
 * The event ends `relayed` when at least one route matched and `dead` when
 * none did. Delivery failures stay on the delivery rows; a failed target
 * does not fail the dispatch. A store that fails during a delivery does: the
 * event stays `received`, and the queue repeats the dispatch if the failure
 * was a brief one.
 */

import {
  InternalError,
  isTrailsError,
  NotFoundError,
  Result,
  RetryExhaustedError,
  trail,
} from '@ontrails/core';
import { z } from 'zod';

import { relaysThroughQueue } from '#platform';

import { relayQueue, relayQueueResource } from '../resources/relay-queue.js';
import { relayStoreResource } from '../resources/relay-store.js';
import { eventReceived, eventReceivedPayloadSchema } from '../signals.js';
import type { Route } from '../store.js';
import { requireVerifiedEvent } from '../verify.js';

const readPayloadPath = (
  payload: Readonly<Record<string, unknown>>,
  path: string
): unknown => {
  let current: unknown = payload;
  for (const segment of path.split('.')) {
    if (typeof current !== 'object' || current === null) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
};

const routeMatches = (
  route: Route,
  payload: Readonly<Record<string, unknown>>
): boolean => {
  if (route.filterPath === null) {
    return true;
  }
  const value = readPayloadPath(payload, route.filterPath);
  return String(value) === route.filterEquals;
};

/**
 * Whether a delivery broke before its outcome was recorded. The target's own
 * failures are returned by `delivery.send`; an error that something threw, such
 * as the store, arrives as an `InternalError`. A `RetryExhaustedError` is one
 * too, but it reports a target that could not be reached.
 */
const isUnrecordedFailure = (error: Error): boolean =>
  error instanceof InternalError && !(error instanceof RetryExhaustedError);

export const dispatch = trail('relay.dispatch', {
  composes: ['delivery.send'],
  description:
    'Match one received event against enabled routes and compose delivery.send per match',
  examples: [
    {
      description:
        'Dispatch the seeded push event across its single enabled GitHub route',
      expected: { dispatched: 1, eventId: 'evt_seed_push', matched: 1 },
      input: { endpointId: 'ep_github_demo', eventId: 'evt_seed_push' },
      name: 'Dispatch a matched event',
    },
    {
      description: 'Returns NotFoundError for an unknown event id',
      error: 'NotFoundError',
      input: { endpointId: 'ep_github_demo', eventId: 'evt_missing' },
      name: 'Dispatch unknown event',
    },
    {
      description:
        'Returns ValidationError for an event that failed signature verification',
      error: 'ValidationError',
      input: { endpointId: 'ep_stripe_demo', eventId: 'evt_seed_invalid' },
      name: 'Reject invalid-signature event dispatch',
    },
  ],
  implementation: async (input, ctx) => {
    const store = relayStoreResource.from(ctx);
    const event = await store.event.get(input.eventId);
    if (!event) {
      return Result.err(
        new NotFoundError(`Event "${input.eventId}" not found`)
      );
    }
    const verified = requireVerifiedEvent(event, 'dispatch');
    if (verified.isErr()) {
      return verified;
    }

    const routes = await store.route.list({ endpointId: event.endpointId });
    const matching: Route[] = [];
    for (const route of routes) {
      if (!route.enabled || !routeMatches(route, event.payload)) {
        continue;
      }
      const target = await store.target.get(route.targetId);
      if (target?.enabled) {
        matching.push(route);
      }
    }

    let dispatched = 0;
    let unrecorded: Error | undefined;
    for (const route of matching) {
      const sent = await ctx.compose?.('delivery.send', {
        eventId: event.id,
        payload: event.payload,
        targetId: route.targetId,
      });
      if (sent?.isOk()) {
        dispatched += 1;
      } else if (sent?.isErr() && isUnrecordedFailure(sent.error)) {
        unrecorded ??= sent.error;
      }
    }
    if (unrecorded) {
      return Result.err(unrecorded);
    }

    await store.event.update(event.id, {
      status: matching.length > 0 ? 'relayed' : 'dead',
    });

    return Result.ok({
      dispatched,
      eventId: event.id,
      matched: matching.length,
    });
  },
  input: eventReceivedPayloadSchema,
  intent: 'write',
  on: [{ source: eventReceived, where: () => !relaysThroughQueue }, relayQueue],
  output: z.object({
    dispatched: z
      .number()
      .int()
      .describe('Deliveries that were sent successfully'),
    eventId: z.string().describe('Event that was dispatched'),
    matched: z.number().int().describe('Enabled routes that matched'),
  }),
  permit: 'public',
  resources: [relayStoreResource],
  visibility: 'internal',
});

/** Queue an event, and return a refusal instead of throwing it. */
const sendToQueue = async (
  queue: ReturnType<typeof relayQueueResource.from>,
  event: z.output<typeof eventReceivedPayloadSchema>
): Promise<Result<void, Error>> => {
  try {
    await queue.send(event);
    return Result.ok();
  } catch (error) {
    if (isTrailsError(error)) {
      return Result.err(error);
    }
    throw error;
  }
};

export const enqueue = trail('relay.enqueue', {
  description: 'Send one received event to the queue that runs relay.dispatch',
  examples: [
    {
      description: 'Queue the seeded push event',
      expected: { eventId: 'evt_seed_push', queued: true },
      input: { endpointId: 'ep_github_demo', eventId: 'evt_seed_push' },
      name: 'Queue an event',
    },
  ],
  implementation: async (input, ctx) => {
    const sent = await sendToQueue(relayQueueResource.from(ctx), input);
    return sent.isErr()
      ? sent
      : Result.ok({ eventId: input.eventId, queued: true });
  },
  input: eventReceivedPayloadSchema,
  intent: 'write',
  on: [{ source: eventReceived, where: () => relaysThroughQueue }],
  output: z.object({
    eventId: z.string().describe('Event that was queued'),
    queued: z.boolean().describe('Whether the queue accepted the event'),
  }),
  permit: 'public',
  resources: [relayQueueResource],
  visibility: 'internal',
});
