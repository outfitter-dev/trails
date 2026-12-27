/**
 * The `lookout.db` resource on Cloudflare Workers: the same store in a D1
 * database. The ID is the same as in `db.sqlite.ts`, so the trails and
 * `trails.lock` do not change.
 */

import { cloudflareD1 } from '@ontrails/cloudflare/d1';

import { DB_BINDING } from '../host.js';
import { lookoutStoreDefinition } from '../store.js';

export const db = cloudflareD1(lookoutStoreDefinition, {
  binding: DB_BINDING,
  id: 'lookout.db',
});
