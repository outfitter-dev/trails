/**
 * What junction runs on under Bun: a SQLite file, and `event.received`
 * delivered inside the process. Workers load `platform.workerd.ts` in its
 * place.
 *
 * `JUNCTION_DB` names the SQLite file, `.junction.sqlite` by default, so
 * relayed events survive restarts. The mock opens `:memory:` with the
 * fixtures.
 */

import { connectDrizzle } from '@ontrails/drizzle';

import { relayStoreMockSeed } from './resources/relay-store.fixtures.js';
import { relayStoreDefinition } from './store.js';

export const relayStoreResource = connectDrizzle(relayStoreDefinition, {
  description: 'Relay store for junction endpoints, events and deliveries.',
  id: 'junction.store',
  mockSeed: relayStoreMockSeed,
  url: process.env['JUNCTION_DB'] ?? '.junction.sqlite',
});

/** `relay.dispatch` runs as soon as an event is received. */
export const relaysThroughQueue = false;

/** Signs tokens when `JUNCTION_JWT_SECRET` is not set. Local use only. */
export const developmentJwtSecret: string | undefined = 'junction-dev-secret';
