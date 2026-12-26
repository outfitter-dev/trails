/**
 * The `db` resource on Cloudflare Workers: the same store in a D1 database.
 *
 * A Worker has no file system and no `bun:sqlite`, so the Worker bundle loads
 * this file where Bun loads `db.sqlite.ts`. The ID is the same, so the trails,
 * their signals and `trails.lock` do not change.
 */

import { cloudflareD1 } from '@ontrails/cloudflare/d1';

import { DB_BINDING } from '../host.js';
import { packlistStore } from '../store.js';

export const db = cloudflareD1(packlistStore, {
  binding: DB_BINDING,
  id: 'db',
});
