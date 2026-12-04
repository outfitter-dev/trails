import { Result, topo, trail } from '@ontrails/core';
import { resolvePermitFromInput } from '@ontrails/permits';
import { createJwtAdapter } from '@ontrails/permits/jwt';
import { z } from 'zod';

import { cloudflareKv } from '../../kv/index.js';
import { createWorkersHandler } from '../../workers/index.js';

// The pinned July 2026 workerd predates fetch_redirect_error. Observe the
// verifier's requested mode and emulate it using manual redirects in this
// fixture so the remaining native Worker verification path stays testable.
const nativeFetch = globalThis.fetch;
globalThis.fetch = Object.assign(
  async (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1]
  ) => {
    if (init?.redirect !== 'error') {
      throw new Error('Issuer fetch must request redirect rejection');
    }
    const response = await nativeFetch(input, { ...init, redirect: 'manual' });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      throw new TypeError('Issuer redirect rejected by smoke fixture');
    }
    return response;
  },
  { preconnect: nativeFetch.preconnect }
);

const resource = 'https://resource.example.com';
const records = cloudflareKv('records', { binding: 'RECORDS' });
let storageReads = 0;
const read = trail('record.read', {
  implementation: async (_input, ctx) => {
    await records.from(ctx).get('fixture');
    storageReads += 1;
    return Result.ok({ storageReads });
  },
  input: z.object({}),
  intent: 'read',
  output: z.object({ storageReads: z.number() }),
  permit: { scopes: ['record:read'] },
  resources: [records],
});
const graph = topo('remote-issuer-smoke', { read, records });

export default {
  async fetch(request: Request, env: { ISSUER: string }) {
    if (new URL(request.url).pathname === '/storage-reads') {
      return Response.json({ storageReads });
    }
    const adapter = createJwtAdapter({
      audience: resource,
      issuer: request.headers.has('x-smoke-redirect')
        ? `${env.ISSUER}/redirect`
        : env.ISSUER,
      scopesClaim: 'scope',
    });
    const worker = createWorkersHandler(graph, {
      oauth: { issuer: env.ISSUER, resource },
      resolvePermit: ({ authorization, bearerToken, requestId }) =>
        resolvePermitFromInput({
          authorization,
          bearerToken,
          graph,
          requestId: requestId ?? 'issuer-smoke',
          resources: { auth: adapter },
          surface: 'http',
        }),
    });
    // Miniflare dispatches through a loopback origin. The public origin is
    // fixture configuration, never a forwarded header.
    const { pathname, search } = new URL(request.url);
    const publicRequest = new Request(resource + pathname + search, request);
    return await worker.fetch(publicRequest, env);
  },
};
