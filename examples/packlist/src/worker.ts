/**
 * packlist on Cloudflare Workers: the same routes as `http.ts`, with the store
 * in D1.
 *
 * Reads are public. Writes need the `PACKLIST_TOKEN` secret as a bearer token.
 * Without that secret the Worker stays read-only.
 */

import { createWorkersHandler } from '@ontrails/cloudflare/workers';
import { createTrailContext, Result } from '@ontrails/core';
import {
  createStaticBearerAdapter,
  resolvePermitFromInput,
} from '@ontrails/permits';

import { graph } from './app.js';
import { createStderrLogger } from './logger.js';
import { operatorPermit } from './permit.js';

export default createWorkersHandler(graph, {
  createContext: () => createTrailContext({ logger: createStderrLogger() }),
  resolvePermit: ({ authorization, bearerToken, env, requestId }) => {
    const token = env['PACKLIST_TOKEN'];
    if (typeof token !== 'string' || token === '') {
      return Result.ok(null);
    }
    return resolvePermitFromInput({
      authorization,
      bearerToken,
      graph,
      requestId: requestId ?? crypto.randomUUID(),
      resources: {
        auth: createStaticBearerAdapter({ permit: operatorPermit, token }),
      },
      surface: 'http',
    });
  },
});
