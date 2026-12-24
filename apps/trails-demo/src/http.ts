/**
 * HTTP entry point for trails-demo.
 *
 * Reads are public. Trails that declare a permit need the bearer token this
 * entry prints at startup, or the one set in `DEMO_TOKEN`.
 *
 * Usage:
 *   bun run src/http.ts
 */

import { surface } from '@ontrails/hono';
import {
  createStaticBearerAdapter,
  resolvePermitFromInput,
} from '@ontrails/permits';

import { graph } from './app.js';

const token = Bun.env['DEMO_TOKEN'] ?? crypto.randomUUID();
const auth = createStaticBearerAdapter({
  permit: { id: 'demo-operator', scopes: ['entity:write'] },
  token,
});

if (Bun.env['DEMO_TOKEN'] === undefined) {
  process.stderr.write(`Bearer token for protected trails: ${token}\n`);
}

await surface(graph, {
  hostname: '127.0.0.1',
  port: 3000,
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
