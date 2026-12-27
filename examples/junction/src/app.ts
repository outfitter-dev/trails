/**
 * junction — self-hosted webhook relay.
 *
 * Assembles the relay graph: endpoint/event/target/route/delivery trails,
 * the `event.received` signal seam, the relay store and queue, and the
 * outbound HTTP client. This module stays side-effect-free — surfaces open
 * in `bin/junction.ts` (CLI), `bin/serve.ts` (HTTP), `src/mcp.ts` (MCP), and
 * `src/worker.ts` (Cloudflare Workers).
 */

import { createCloudflareOverlay } from '@ontrails/cloudflare';
import { topo } from '@ontrails/core';
import { createDeployOverlay } from '@ontrails/deploy';
import { authResource } from '@ontrails/permits';

import { DB_BINDING, RELAY_QUEUE_BINDING } from './host.js';
import { outboundHttpResource } from './resources/outbound-http.js';
import { relayQueueResource } from './resources/relay-queue.js';
import { relayStoreResource } from './resources/relay-store.js';
import * as signals from './signals.js';
import * as deliveryTrails from './trails/delivery.js';
import * as endpointTrails from './trails/endpoint.js';
import * as eventTrails from './trails/event.js';
import * as relayTrails from './trails/relay.js';
import * as routeTrails from './trails/route.js';
import * as statusTrails from './trails/status.js';
import * as targetTrails from './trails/target.js';
import * as webhookTrails from './trails/webhook.js';

export const graph = topo(
  {
    description:
      'Self-hosted webhook relay: receive, verify, store, re-deliver.',
    name: 'junction',
    version: '0.1.0',
  },
  {
    authResource,
    outboundHttpResource,
    relayQueueResource,
    relayStoreResource,
  },
  signals,
  deliveryTrails,
  endpointTrails,
  eventTrails,
  relayTrails,
  routeTrails,
  statusTrails,
  targetTrails,
  webhookTrails
);

// The `auth` config takes several shapes, so its secrets cannot be read from
// its schema.
const secrets = { [authResource.id]: ['JUNCTION_JWT_SECRET'] };

/**
 * What `trails deploy` needs, recorded in `trails.lock`: the bindings behind
 * the store and the queue, and the secret that signs tokens.
 */
export const trailsOverlays = [
  createDeployOverlay({}, { secrets }),
  createCloudflareOverlay(
    {},
    {
      bindings: {
        [relayQueueResource.id]: RELAY_QUEUE_BINDING,
        [relayStoreResource.id]: DB_BINDING,
      },
      secrets,
    }
  ),
];
