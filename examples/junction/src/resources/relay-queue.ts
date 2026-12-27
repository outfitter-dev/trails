/**
 * The queue between receiving an event and relaying it, used on Workers.
 *
 * The producer and the source share one name, so the deploy binds the queue
 * that `relay.dispatch` consumes. Under Bun nothing sends to it.
 */

import { queue } from '@ontrails/core';
import { queueProducer } from '@ontrails/queue';

import { eventReceivedPayloadSchema } from '../signals.js';

const RELAY_QUEUE = 'junction-relay';

export const relayQueueResource = queueProducer<{
  endpointId: string;
  eventId: string;
}>(RELAY_QUEUE, {
  description: 'Queue of received events that wait to be relayed.',
});

export const relayQueue = queue('queue.relay', {
  parse: eventReceivedPayloadSchema,
  queue: RELAY_QUEUE,
});
