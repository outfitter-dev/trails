/**
 * SQLite-backed lookout store. Real runs persist to `lookout.sqlite` in the
 * working directory (override with `LOOKOUT_DB`, including `:memory:` for
 * single-process demo runs); tests and examples use the in-memory mock with
 * the demo check fixtures. Workers load `db.d1.ts` in its place.
 */

import { connectDrizzle } from '@ontrails/drizzle';

import { lookoutStoreDefinition } from '../store.js';

const databaseUrl = Bun.env['LOOKOUT_DB'] ?? 'lookout.sqlite';

export const db = connectDrizzle(lookoutStoreDefinition, {
  description:
    'SQLite store for lookout checks, probes, incidents, and notifications.',
  id: 'lookout.db',
  url: databaseUrl,
});
