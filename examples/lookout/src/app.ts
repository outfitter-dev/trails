/**
 * lookout — uptime monitor & status page.
 *
 * Wires the check, probe, incident, notification, and status trails plus the
 * store and probe HTTP client into one queryable topo.
 */

import { createCloudflareOverlay } from '@ontrails/cloudflare';
import { topo } from '@ontrails/core';
import { createDeployOverlay } from '@ontrails/deploy';
import {
  tracingQuery,
  tracingResource,
  tracingStatus,
} from '@ontrails/observability/dev';

import { observeConfig } from '#observe';

import { DB_BINDING } from './host.js';
import { db } from './resources/db.js';
import * as probeHttp from './resources/probe-http.js';
import * as probeSignals from './signals/probe-signals.js';
import * as check from './trails/check.js';
import * as incident from './trails/incident.js';
import * as notify from './trails/notify.js';
import * as probe from './trails/probe.js';
import * as status from './trails/status.js';
import * as sweep from './trails/sweep.js';

export const graph = topo(
  {
    description:
      'Uptime monitor & status page — the fire-lookout tower for your services.',
    name: 'lookout',
    version: '0.1.0',
  },
  { db },
  { probeHttp: probeHttp.probeHttp },
  {
    probeFailed: probeSignals.probeFailed,
    probeRecovered: probeSignals.probeRecovered,
  },
  check,
  probe,
  sweep,
  incident,
  notify,
  status,
  { tracingQuery, tracingResource, tracingStatus },
  topo.options({ observe: observeConfig })
);

/**
 * What `trails deploy` needs, recorded in `trails.lock`: the D1 binding behind
 * the `lookout.db` resource.
 */
export const trailsOverlays = [
  createDeployOverlay({}),
  createCloudflareOverlay({}, { bindings: { [db.id]: DB_BINDING } }),
];
