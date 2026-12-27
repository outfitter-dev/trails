/**
 * junction on Cloudflare Workers: the same routes as `server.ts`, the store
 * in D1, and a queue in front of `relay.dispatch`.
 *
 * The management API needs a JWT signed with the `JUNCTION_JWT_SECRET`
 * secret, and the Worker does not start until that is set. With the
 * `nodejs_compat` flag, Workers puts secrets in `process.env`, so
 * `permits.ts` reads it the way it does locally.
 */

import { createCloudflareQueueBinding } from '@ontrails/cloudflare/queues';
import { createWorkersHandler } from '@ontrails/cloudflare/workers';
import type { WorkersEnv } from '@ontrails/cloudflare/workers';

import { graph } from './app.js';
import { RELAY_QUEUE_BINDING } from './host.js';
import { deriveJunctionOpenApiSpec, INGRESS_TRAILS } from './openapi.js';
import { authConfigValues, resolveHttpPermit } from './permits.js';
import { relayQueueResource } from './resources/relay-queue.js';

const shared = {
  configValues: authConfigValues(),
  resources: (env: WorkersEnv) => ({
    [relayQueueResource.id]: createCloudflareQueueBinding(
      env[RELAY_QUEUE_BINDING]
    ),
  }),
};

const management = createWorkersHandler(graph, {
  ...shared,
  basePath: '/api',
  exclude: [...INGRESS_TRAILS],
  resolvePermit: resolveHttpPermit,
});

const ingress = createWorkersHandler(graph, {
  ...shared,
  include: [...INGRESS_TRAILS],
});

const fetch: typeof management.fetch = async (request, env, context) => {
  const { pathname } = new URL(request.url);
  if (pathname === '/api/openapi.json' && request.method === 'GET') {
    return Response.json(deriveJunctionOpenApiSpec());
  }
  const handler = pathname.startsWith('/api/') ? management : ingress;
  return await handler.fetch(request, env, context);
};

// Only the queue half of the management handler: it holds `relay.dispatch`.
export default { fetch, queue: management.queue };
