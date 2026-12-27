/**
 * The owner of a stash on Workers. `migrations/0002_owner.sql` adds the user,
 * and `STASH_OWNER_TOKEN` is its token.
 */

import type { BasePermit } from '@ontrails/core';

import { STASH_SCOPES } from './trails/token.js';

export const ownerPermit = {
  actors: [],
  id: 'usr_owner',
  scopes: [...STASH_SCOPES],
} satisfies BasePermit;
