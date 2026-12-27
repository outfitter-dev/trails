/**
 * What stash runs on under Cloudflare Workers: the same store in a D1
 * database, with the contents of the files in an R2 bucket. The resource IDs
 * and the trails are the same as under Bun, so one `trails.lock` describes
 * both.
 *
 * Nothing is seeded here. The demo tokens work only on your machine.
 */

import { cloudflareD1 } from '@ontrails/cloudflare/d1';

import { DB_BINDING } from './host.js';
import { stashStoreDefinition } from './store.js';

export const db = cloudflareD1(stashStoreDefinition, {
  binding: DB_BINDING,
  id: 'stash.db',
});

/** File contents go to the bucket, and the row keeps their keys. */
export const keepsFilesInRows = false;
