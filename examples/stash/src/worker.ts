/**
 * stash on Cloudflare Workers: the same routes as `http.ts` and the same tools
 * as `mcp.ts`, with the store in D1 and file contents in R2.
 *
 * Public snippets can be read without a token. The `STASH_OWNER_TOKEN` secret
 * is the owner's token, and the owner can create more with `token.create`.
 * Without that secret the Worker is read-only, and no token works.
 */

import { connectD1 } from '@ontrails/cloudflare/d1';
import type { CloudflareD1Database } from '@ontrails/cloudflare/d1';
import { createCloudflareBlobBinding } from '@ontrails/cloudflare/r2';
import { createWorkersHandler } from '@ontrails/cloudflare/workers';
import type { WorkersEnv } from '@ontrails/cloudflare/workers';
import { AuthError, InternalError, Result } from '@ontrails/core';
import type { ResourceOverrideMap } from '@ontrails/core';
import { createFetchHandler } from '@ontrails/mcp/fetch';
import {
  createStaticBearerAdapter,
  resolvePermitFromInput,
} from '@ontrails/permits';
import type { AuthAdapter } from '@ontrails/permits';

import { graph } from './app.js';
import { DB_BINDING, FILES_BINDING } from './host.js';
import { stashMcpOptions } from './mcp-options.js';
import { ownerPermit } from './owner.js';
import { auth, createStashAuthAdapter } from './resources/auth.js';
import { db } from './resources/db.js';
import { files } from './resources/files.js';
import { stashStoreDefinition } from './store.js';

// MCP answers only on the hostnames listed here. Add your Worker's own.
const allowedHosts = ['localhost', '127.0.0.1', 'stash.example.com'];

const isDatabase = (value: unknown): value is CloudflareD1Database =>
  typeof value === 'object' && value !== null && 'prepare' in value;

/** Knows no token at all, so everyone is an anonymous reader. */
const readOnly: AuthAdapter = {
  authenticate: () => Promise.resolve(Result.ok(null)),
};

/**
 * Accept the owner's token, then any token in the store. Without the secret
 * the tokens in the store stop working too, or one of them could still write.
 */
const createWorkerAuth = (env: WorkersEnv): AuthAdapter => {
  const token = env['STASH_OWNER_TOKEN'];
  if (typeof token !== 'string' || token === '') {
    return readOnly;
  }
  const database = env[DB_BINDING];
  if (!isDatabase(database)) {
    throw new InternalError(`"${DB_BINDING}" is not a D1 database`);
  }
  const tokens = createStashAuthAdapter(
    connectD1(stashStoreDefinition, database, { tablePrefix: db.id })
  );
  const owner = createStaticBearerAdapter({ permit: ownerPermit, token });
  return {
    authenticate: async (input) => {
      const permit = await owner.authenticate(input);
      return permit.isOk() ? permit : await tokens.authenticate(input);
    },
  };
};

interface Credentials {
  readonly authorization?: string | undefined;
  readonly bearerToken?: string | undefined;
  readonly requestId?: string | undefined;
}

/** No token means an anonymous reader. A token that is not valid is refused. */
const resolvePermit = async (
  { authorization, bearerToken, requestId }: Credentials,
  surface: 'http' | 'mcp',
  resources: ResourceOverrideMap
) => {
  const permit = await resolvePermitFromInput({
    authorization,
    bearerToken,
    graph,
    requestId: requestId ?? crypto.randomUUID(),
    resources,
    surface,
  });
  const presented = authorization !== undefined || bearerToken !== undefined;
  return presented && permit.isOk() && permit.value === null
    ? Result.err(new AuthError('Unknown or revoked token'))
    : permit;
};

export default createWorkersHandler(graph, {
  host: { mcp: { path: '/mcp' } },
  mcp: (context) =>
    createFetchHandler(graph, {
      ...context,
      ...stashMcpOptions,
      allowedHosts,
      resolvePermit: (input) => resolvePermit(input, 'mcp', context.resources),
    }).fetch,
  resolvePermit: ({ env, ...input }) =>
    resolvePermit(input, 'http', { [auth.id]: createWorkerAuth(env) }),
  resources: (env) => ({
    [auth.id]: createWorkerAuth(env),
    [files.id]: createCloudflareBlobBinding(env[FILES_BINDING], {
      maxBufferedBytes: 1_048_576,
    }),
  }),
});
