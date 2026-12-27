/**
 * packlist application — wires the store, resource, and trails into a topo.
 *
 * This module stays side-effect-free: surfaces open in the dedicated entry
 * points (`bin/packlist.ts`, `src/http.ts`, `src/mcp.ts`).
 */

import { createCloudflareOverlay } from '@ontrails/cloudflare';
import { surfaceOverlay, topo } from '@ontrails/core';
import { createDeployOverlay } from '@ontrails/deploy';

import { DB_BINDING } from './host.js';
import * as dbResource from './resources/db.js';
import * as signals from './signals.js';
import * as gear from './trails/gear.js';
import * as pack from './trails/pack.js';
import * as reconcileTrails from './trails/reconcile.js';
import * as seed from './trails/seed.js';
import * as trip from './trails/trip.js';
import * as weight from './trails/weight.js';

export const graph = topo(
  {
    description:
      'Gear & trip checklist manager — the Trails "normal app" showcase',
    name: 'packlist',
    version: '0.1.0',
  },
  dbResource,
  signals,
  gear,
  pack,
  trip,
  weight,
  seed,
  reconcileTrails
);

/**
 * App-authored surface bindings: each scalar `cli` binding is a transparent
 * synonym command (`packlist gear ls` ≡ `packlist gear list`). `trails
 * compile` embeds them in `trails.lock` under `overlays.surfaces`, and the
 * CLI surface renders the same bindings at runtime.
 *
 * The two deploy overlays record what `trails deploy` needs, including the D1
 * binding behind the `db` resource.
 */
export const trailsOverlays = [
  createDeployOverlay({}),
  createCloudflareOverlay({}, { bindings: { db: DB_BINDING } }),
  surfaceOverlay({
    cli: {
      'gear.add': 'gear.create',
      'gear.get': 'gear.read',
      'gear.ls': 'gear.list',
      'pack.get': 'pack.read',
      'pack.ls': 'pack.list',
      'trip.get': 'trip.read',
      'trip.ls': 'trip.list',
    },
  }),
];
