/**
 * packlist HTTP surface — routes, verbs, and error statuses derive from the
 * same trail contracts the CLI uses. Serves the same SQLite file, so data
 * written from the CLI is readable here immediately.
 *
 * Reads are public. Writes need the bearer token this entry prints at startup,
 * or the one set in `PACKLIST_TOKEN`: a network surface takes identity only
 * from a verified credential.
 */

import { createTrailContext } from '@ontrails/core';
import { surface } from '@ontrails/hono';
import {
  createStaticBearerAdapter,
  resolvePermitFromInput,
} from '@ontrails/permits';

import { graph } from './app.js';
import { createStderrLogger } from './logger.js';
import { operatorPermit } from './permit.js';

const token = Bun.env['PACKLIST_TOKEN'] ?? crypto.randomUUID();
const auth = createStaticBearerAdapter({ permit: operatorPermit, token });

if (Bun.env['PACKLIST_TOKEN'] === undefined) {
  process.stderr.write(`Bearer token for writes: ${token}\n`);
}

await surface(graph, {
  createContext: () => createTrailContext({ logger: createStderrLogger() }),
  hostname: '127.0.0.1',
  port: Number(Bun.env['PACKLIST_PORT'] ?? 3210),
  resolvePermit: ({ authorization, bearerToken, requestId }) =>
    resolvePermitFromInput({
      authorization,
      bearerToken,
      graph,
      requestId: requestId ?? crypto.randomUUID(),
      resources: { auth },
      surface: 'http',
    }),
});
