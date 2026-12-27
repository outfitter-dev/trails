/**
 * What junction runs on under Cloudflare Workers: the same store in a D1
 * database, and a queue between receiving an event and relaying it. The
 * resource ID and the trails are the same as under Bun, so one `trails.lock`
 * describes both.
 */

import { cloudflareD1 } from '@ontrails/cloudflare/d1';

import { DB_BINDING } from './host.js';
import { relayStoreMockSeed } from './resources/relay-store.fixtures.js';
import { relayStoreDefinition } from './store.js';

export const relayStoreResource = cloudflareD1(relayStoreDefinition, {
  binding: DB_BINDING,
  description: 'Relay store for junction endpoints, events and deliveries.',
  id: 'junction.store',
  mockSeed: relayStoreMockSeed,
});

/** `relay.enqueue` sends each event to the queue that runs `relay.dispatch`. */
export const relaysThroughQueue = true;

/** A deployed Worker has no default secret, so a missing one is an error. */
export const developmentJwtSecret: string | undefined = undefined;
